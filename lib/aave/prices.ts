import { AAVE_MARKETS, ORACLE_ABI, RESERVES } from './constants'
import { publicClientFor } from '@/lib/bot/executor'

/** Mutates RESERVES in place with live 8-decimal USD prices from the Aave oracle. */
export async function fetchReservePrices(chainId: number): Promise<void> {
  const client = publicClientFor(chainId)
  const market = AAVE_MARKETS[chainId]
  if (!client) throw new Error('No RPC configured (set RPC_URL).')
  if (!market) throw new Error(`No Aave market configured for chain ${chainId}.`)

  const assets = RESERVES.map((r) => r.address)
  const prices = await client.readContract({
    address: market.oracle,
    abi: ORACLE_ABI,
    functionName: 'getAssetsPrices',
    args: [assets],
  })

  RESERVES.forEach((r, i) => {
    const raw = prices[i]
    if (raw !== undefined && raw > 0) {
      r.priceUsd = Number(raw) / 1e8
    }
  })
}