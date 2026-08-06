import pLimit from 'p-limit'
import LRU from 'lru-cache'
import { publicClientFor } from '@/lib/bot/executor'
import { AAVE_MARKETS, RESERVE_BY_SYMBOL } from './constants'
import { reserve } from './math'
import type { BotConfig, Position } from './types'

const PRICE_TTL_MS = 30_000

// Simple LRU cache for price snapshots keyed by chainId
const priceCache = new LRU<number, { at: number; prices: Record<string, number> }>({ max: 50 })

function now() {
  return Date.now()
}

async function fetchPriceSnapshot(chainId: number) {
  const cached = priceCache.get(chainId)
  if (cached && now() - cached.at < PRICE_TTL_MS) return cached.prices

  // Use local RESERVES pricing as the primary authoritative source here.
  // In a production setup you would query Chainlink or the pool oracle.
  const prices: Record<string, number> = {}
  for (const k of Object.keys(RESERVE_BY_SYMBOL)) {
    prices[k] = RESERVE_BY_SYMBOL[k].priceUsd
  }

  priceCache.set(chainId, { at: now(), prices })
  return prices
}

/**
 * Fetch positions from a subgraph. The query targets common Aave v3 subgraph
 * schemas. If the schema differs the call will throw and the caller should
 * fallback to other strategies. Uses dynamic import for graphql-request so
 * builds without that dependency succeed; if graphql-request is unavailable
 * the function will return an empty array and allow fallback paths.
 */
export async function fetchFromSubgraph(
  url: string,
  chainId: number,
  threshold = 1.15,
  first = 500,
): Promise<Position[]> {
  // Dynamic import so missing dependency doesn't break the Next.js build.
  let GraphQLClient: any
  let gql: any
  try {
    const mod = await import('graphql-request')
    GraphQLClient = mod.GraphQLClient
    gql = mod.gql
  } catch (err) {
    // graphql-request not installed at runtime — skip subgraph path.
    // eslint-disable-next-line no-console
    console.warn('graphql-request not available; skipping subgraph fetch')
    return []
  }

  const client = new GraphQLClient(url)

  const query = gql`
    query($hf: String!, $first: Int!) {
      users(where: { healthFactor_lt: $hf }, first: $first, orderBy: healthFactor, orderDirection: asc) {
        id
        healthFactor
        totalCollateralBase
        totalDebtBase
        reserves {
          reserve {
            symbol
            decimals
          }
          currentATokenBalance
          currentVariableDebt
          currentStableDebt
        }
      }
    }
  `

  const res = await client.request(query, { hf: threshold.toString(), first })
  if (!res || !res.users) return []

  const prices = await fetchPriceSnapshot(chainId)

  const positions: Position[] = res.users.map((u: any, idx: number) => {
    const collateral = [] as any[]
    const debt = [] as any[]

    if (Array.isArray(u.reserves)) {
      for (const r of u.reserves) {
        const symbol = r?.reserve?.symbol
        const decimals = Number(r?.reserve?.decimals ?? 18)
        // parse balances which are expected to be strings in base units
        const a = BigInt(r?.currentATokenBalance ?? '0')
        const v = BigInt(r?.currentVariableDebt ?? '0')
        const s = BigInt(r?.currentStableDebt ?? '0')

        if (a > 0n) {
          const amount = Number(a) / 10 ** decimals
          collateral.push({ symbol, amount })
        }
        const totalDebt = v + s
        if (totalDebt > 0n) {
          const amount = Number(totalDebt) / 10 ** decimals
          debt.push({ symbol, amount })
        }
      }
    }

    // As a last resort when the subgraph doesn't provide per-reserve numbers
    // synthesize single legs from the aggregated base totals using USDC prices.
    if (collateral.length === 0 && u.totalCollateralBase) {
      const usd = Number(u.totalCollateralBase) / 1e18
      const usdc = RESERVE_BY_SYMBOL['USDC']
      const amount = usd / usdc.priceUsd
      collateral.push({ symbol: 'USDC', amount })
    }
    if (debt.length === 0 && u.totalDebtBase) {
      const usd = Number(u.totalDebtBase) / 1e18
      const usdc = RESERVE_BY_SYMBOL['USDC']
      const amount = usd / usdc.priceUsd
      debt.push({ symbol: 'USDC', amount })
    }

    return {
      id: `sub-${u.id}-${idx}`,
      user: u.id,
      collateral,
      debt,
      updatedAt: Date.now(),
    } as Position
  })

  return positions
}

/**
 * Fallback method: use a small configurable watchlist of addresses and read
 * their aggregated account data on chain. This is intentionally bounded and
 * concurrent to remain performant.
 */
export async function fetchFromWatchlist(
  chainId: number,
  addrs: string[],
  config: BotConfig,
): Promise<Position[]> {
  if (!addrs || addrs.length === 0) return []
  const client = publicClientFor(chainId)
  if (!client) return []

  const limit = pLimit(12) // concurrency cap
  const market = AAVE_MARKETS[chainId]
  if (!market) return []

  const tasks = addrs.slice(0, 500).map((a) =>
    limit(async () => {
      try {
        const data = await client.readContract({
          address: market.pool,
          abi: [
            {
              type: 'function',
              name: 'getUserAccountData',
              stateMutability: 'view',
              inputs: [{ name: 'user', type: 'address' }],
              outputs: [
                { name: 'totalCollateralBase', type: 'uint256' },
                { name: 'totalDebtBase', type: 'uint256' },
                { name: 'availableBorrowsBase', type: 'uint256' },
                { name: 'currentLiquidationThreshold', type: 'uint256' },
                { name: 'ltv', type: 'uint256' },
                { name: 'healthFactor', type: 'uint256' },
              ],
            },
          ],
          functionName: 'getUserAccountData',
          args: [a],
        })

        const totalCollateralBase = Number(data[0]) / 1e18
        const totalDebtBase = Number(data[1]) / 1e18
        const hfRaw = data[5]
        let hf = Infinity
        if (hfRaw && hfRaw !== BigInt(0)) {
          try {
            hf = Number(hfRaw) / 1e18
          } catch {
            hf = Infinity
          }
        }

        // Only surface accounts under the watch threshold
        if (hf >= config.watchThreshold * 1.05) return null

        // Synthesize single-leg positions using USD totals and USDC as proxy.
        const usdc = RESERVE_BY_SYMBOL['USDC']
        const collateralAmount = totalCollateralBase / usdc.priceUsd
        const debtAmount = totalDebtBase / usdc.priceUsd

        return {
          id: `onchain-${a}`,
          user: a,
          collateral: [{ symbol: 'USDC', amount: collateralAmount }],
          debt: [{ symbol: 'USDC', amount: debtAmount }],
          updatedAt: Date.now(),
        } as Position
      } catch (err) {
        return null
      }
    }),
  )

  const res = await Promise.all(tasks)
  return res.filter(Boolean) as Position[]
}

/**
 * Public entry point. Tries subgraph first, then watchlist (env) then returns []
 * to let callers fall back to seeded demo data. Returns an array of Positions.
 */
export async function fetchPositions(
  chainId: number,
  config: BotConfig,
): Promise<Position[]> {
  // 1) try subgraph
  const byChain = process.env[`SUBGRAPH_URL_${chainId}`]
  const defaultUrl = process.env.SUBGRAPH_URL
  const url = byChain ?? defaultUrl ?? null

  if (url) {
    try {
      const pts = await fetchFromSubgraph(url, chainId, config.watchThreshold * 1.02, 1000)
      if (pts && pts.length > 0) return pts
    } catch (err) {
      // swallow and continue to fallback
      // eslint-disable-next-line no-console
      console.warn('Subgraph fetch failed, falling back:', (err as Error).message)
    }
  }

  // 2) watchlist from env
  const raw = process.env.WATCH_ADDRESSES ?? ''
  const addrs = raw.split(',').map((s) => s.trim()).filter(Boolean)
  if (addrs.length > 0) {
    try {
      const pts = await fetchFromWatchlist(chainId, addrs, config)
      if (pts && pts.length > 0) return pts
    } catch (err) {
      // swallow
      // eslint-disable-next-line no-console
      console.warn('Watchlist fetch failed:', (err as Error).message)
    }
  }

  // 3) no real data available
  return []
}
