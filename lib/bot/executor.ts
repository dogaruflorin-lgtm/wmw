import { createPublicClient, createWalletClient, http, type Chain } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum, base, mainnet } from 'viem/chains'

import {
  AAVE_MARKETS,
  ERC20_ABI,
  POOL_ABI,
} from '@/lib/aave/constants'
import { reserve, toBaseUnits } from '@/lib/aave/math'
import type { Address, Opportunity, BotConfig } from '@/lib/aave/types'

const CHAINS: Record<number, Chain> = {
  1: mainnet,
  8453: base,
  42161: arbitrum,
}

function rpcUrl(chainId: number) {
  return (
    process.env.RPC_URL ??
    process.env[`RPC_URL_${chainId}`] ??
    process.env.ALCHEMY_RPC_URL ??
    null
  )
}

function rawKey() {
  const k = process.env.LIQUIDATOR_PRIVATE_KEY
  if (!k) return null
  const trimmed = k.trim()
  return (trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`) as Address
}

export function walletInfo(chainId: number) {
  const key = rawKey()
  const rpc = rpcUrl(chainId)
  let address: Address | null = null
  let note = ''

  if (key) {
    try {
      address = privateKeyToAccount(key as `0x${string}`).address
    } catch {
      note = 'LIQUIDATOR_PRIVATE_KEY is set but is not a valid 32-byte key.'
    }
  }

  if (!note) {
    if (!key && !rpc) note = 'No RPC_URL and no LIQUIDATOR_PRIVATE_KEY — local simulation only.'
    else if (!rpc) note = 'Key loaded, but RPC_URL is missing. Cannot reach the chain.'
    else if (!key) note = 'RPC connected read-only. Add LIQUIDATOR_PRIVATE_KEY to arm.'
    else note = 'Signer ready. Arming will broadcast real liquidationCall transactions.'
  }

  return {
    configured: Boolean(address),
    rpcConfigured: Boolean(rpc),
    address,
    note,
  }
}

export function publicClientFor(chainId: number) {
  const rpc = rpcUrl(chainId)
  const chain = CHAINS[chainId]
  if (!rpc || !chain) return null
  return createPublicClient({ chain, transport: http(rpc) })
}

function walletClientFor(chainId: number) {
  const rpc = rpcUrl(chainId)
  const chain = CHAINS[chainId]
  const key = rawKey()
  if (!rpc || !chain || !key) return null
  return createWalletClient({
    account: privateKeyToAccount(key as `0x${string}`),
    chain,
    transport: http(rpc),
  })
}

export interface ExecuteResult {
  status: 'simulated' | 'submitted' | 'confirmed' | 'reverted' | 'blocked'
  txHash: string | null
  gasUsed: number | null
  note: string
}

/**
 * Read the account's live health factor straight from the Pool.
 */
export async function readOnChainHealthFactor(
  chainId: number,
  user: Address,
): Promise<number | null> {
  const client = publicClientFor(chainId)
  const market = AAVE_MARKETS[chainId]
  if (!client || !market) return null
  try {
    const data = await client.readContract({
      address: market.pool,
      abi: POOL_ABI,
      functionName: 'getUserAccountData',
      args: [user],
    })
    const hf = data[5]
    if (hf > BigInt('0xffffffffffffffffffffffffffffffff')) return Infinity
    return Number(hf) / 1e18
  } catch {
    return null
  }
}

/**
 * Shadow mode: never signs. If an RPC is available it does an eth_call
 * simulation against the real Pool so you can see whether the tx would revert.
 */
export async function simulateLiquidation(
  chainId: number,
  opportunity: Opportunity,
  config?: BotConfig,
): Promise<ExecuteResult> {
  const client = publicClientFor(chainId)
  const market = AAVE_MARKETS[chainId]
  const info = walletInfo(chainId)

  if (!client || !market || !info.address) {
    return {
      status: 'simulated',
      txHash: null,
      gasUsed: null,
      note: 'Local simulation (no RPC/signer). Profit figures come from the modelled market.',
    }
  }

  const debtReserve = reserve(opportunity.debtSymbol)
  const amount = toBaseUnits(opportunity.debtToCover, debtReserve.decimals)

  // Prefer simulating flashLoan path if configured and receiver present
  if (config?.useFlashLoan && process.env.FLASH_LIQUIDATOR_CONTRACT) {
    try {
      await client.simulateContract({
        account: info.address,
        address: market.pool,
        abi: POOL_ABI,
        functionName: 'flashLoanSimple',
args: [
          process.env.FLASH_LIQUIDATOR_CONTRACT as Address,
          opportunity.debtAddress,
          amount,
          '0x', // params encoded as needed by the receiver contract
          0,
        ],
      })
      return {
        status: 'simulated',
        txHash: null,
        gasUsed: null,
        note: 'eth_call simulation succeeded for flashLoanSimple + receiver (dry run).',
      }
    } catch (err) {
      return {
        status: 'reverted',
        txHash: null,
        gasUsed: null,
        note: `Simulation reverted (flashLoan path): ${(err as Error).message.split('\n')[0]}`,
      }
    }
  }

  // fallback: simulate direct liquidationCall (no flashloan)
  try {
    await client.simulateContract({
      account: info.address,
      address: market.pool,
      abi: POOL_ABI,
      functionName: 'liquidationCall',
      args: [
        opportunity.collateralAddress,
        opportunity.debtAddress,
        opportunity.user,
        amount,
        false,
      ],
    })
    return {
      status: 'simulated',
      txHash: null,
      gasUsed: null,
      note: 'eth_call simulation succeeded against the live Pool.',
    }
  } catch (err) {
    return {
      status: 'reverted',
      txHash: null,
      gasUsed: null,
      note: `Simulation reverted: ${(err as Error).message.split('\n')[0]}`,
    }
  }
}

/**
 * Armed mode. Approves the debt asset if needed, re-checks the on-chain health
 * factor, then broadcasts either flashLoanSimple -> receiver or liquidationCall.
 */
export async function executeLiquidation(
  chainId: number,
  opportunity: Opportunity,
  config: BotConfig,
): Promise<ExecuteResult> {
  const wallet = walletClientFor(chainId)
  const client = publicClientFor(chainId)
  const market = AAVE_MARKETS[chainId]

  if (!wallet || !client || !market) {
    return {
      status: 'blocked',
      txHash: null,
      gasUsed: null,
      note: 'Cannot broadcast: RPC_URL and LIQUIDATOR_PRIVATE_KEY must both be set.',
    }
  }

  const account = wallet.account
  const debtReserve = reserve(opportunity.debtSymbol)
  const amount = toBaseUnits(opportunity.debtToCover, debtReserve.decimals)

  // Re-verify against chain state; prices move between scan and broadcast.
  const liveHf = await readOnChainHealthFactor(chainId, opportunity.user)
  if (liveHf !== null && liveHf >= 1) {
    return {
      status: 'blocked',
      txHash: null,
      gasUsed: null,
      note: `Aborted: on-chain HF is ${liveHf.toFixed(4)}, position is no longer liquidatable.`,
    }
  }

  try {
    const balance = await client.readContract({
      address: opportunity.debtAddress,
      abi: ERC20_ABI,
      functionName: 'balanceOf',
      args: [account.address],
    })

    // If signer lacks debt token and flash loans are enabled, use flashLoanSimple
    if (BigInt(balance) < BigInt(amount)) {
      if (!config.useFlashLoan) {
        return {
          status: 'blocked',
          txHash: null,
          gasUsed: null,
          note: `Aborted: signer holds ${balance} base units of ${opportunity.debtSymbol}, needs ${amount}. Fund the wallet or enable flash loans.`,
        }
      }

      const receiver = process.env.FLASH_LIQUIDATOR_CONTRACT
      if (!receiver) {
        return {
          status: 'blocked',
          txHash: null,
          gasUsed: null,
          note: 'FLASH_LIQUIDATOR_CONTRACT is not set.',
        }
      }

      // params encoding: the receiver must understand the params layout (user, collateral, debt, amount)
      const params = '0x' // TODO: abi.encode(user, collateralAddress, debtAddress, amount)

      const hash = await wallet.writeContract({
        address: market.pool,
        abi: POOL_ABI,
        functionName: 'flashLoanSimple',
        args: [receiver, opportunity.debtAddress, amount, params, 0],
      })
      const receipt = await client.waitForTransactionReceipt({ hash })
      return {
        status: receipt.status === 'success' ? 'confirmed' : 'reverted',
        txHash: hash,
        gasUsed: Number(receipt.gasUsed),
        note:
          receipt.status === 'success'
            ? `FlashLoan liquidation tx mined in block ${receipt.blockNumber}.`
            : 'Transaction mined but reverted.',
      }
    }

    // Signer has tokens: ensure allowance then call liquidationCall
    const allowance = await client.readContract({
      address: opportunity.debtAddress,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [account.address, market.pool],
    })
    if (BigInt(allowance) < BigInt(amount)) {
      const approveHash = await wallet.writeContract({
        address: opportunity.debtAddress,
        abi: ERC20_ABI,
        functionName: 'approve',
        args: [market.pool, amount],
      })
      await client.waitForTransactionReceipt({ hash: approveHash })
    }

    const hash = await wallet.writeContract({
      address: market.pool,
      abi: POOL_ABI,
      functionName: 'liquidationCall',
      args: [
        opportunity.collateralAddress,
        opportunity.debtAddress,
        opportunity.user,
        amount,
        false,
      ],
    })

    const receipt = await client.waitForTransactionReceipt({ hash })
    return {
      status: receipt.status === 'success' ? 'confirmed' : 'reverted',
      txHash: hash,
      gasUsed: Number(receipt.gasUsed),
      note:
        receipt.status === 'success'
          ? `Liquidated in block ${receipt.blockNumber}.`
          : 'Transaction mined but reverted.',
    }
  } catch (err) {
    return {
      status: 'reverted',
      txHash: null,
      gasUsed: null,
      note: (err as Error).message.split('\n')[0],
    }
  }
}