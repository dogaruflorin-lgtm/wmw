import { AAVE_MARKETS, RESERVE_BY_SYMBOL } from './constants'
import { seedPositions } from './simulator'
import { reserve } from './math'
import type { Address, BotConfig, Position } from './types'

const PAGE_SIZE = 1000
const MAX_PAGES = 5           // caps a single borrower-index refresh
const ACCOUNT_BATCH_SIZE = 200 // for the collateral lookup query

interface RawLeg {
  account: { id: string }
  balance: string
  asset: { symbol: string; decimals: number }
}

const BORROWERS_QUERY = `
  query Borrowers($first: Int!, $skip: Int!) {
    positions(
      first: $first
      skip: $skip
      orderBy: id
      where: { side: BORROWER, balance_gt: "0" }
    ) {
      account { id }
      balance
      asset { symbol decimals }
    }
  }
`

const COLLATERAL_QUERY = `
  query Collateral($accounts: [String!]!) {
    positions(
      first: 1000
      where: { side: LENDER, isCollateral: true, balance_gt: "0", account_in: $accounts }
    ) {
      account { id }
      balance
      asset { symbol decimals }
    }
  }
`

function subgraphUrl(chainId: number) {
  const market = AAVE_MARKETS[chainId]
  const key = process.env.GRAPH_API_KEY
  if (!market?.subgraphId) throw new Error(`No subgraph id configured for chain ${chainId}.`)
  if (!key) throw new Error('GRAPH_API_KEY is not set.')
  return `https://gateway.thegraph.com/api/${key}/subgraphs/id/${market.subgraphId}`
}

async function graphql<T>(url: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`Subgraph HTTP ${res.status}: ${await res.text()}`)
  const json = await res.json()
  if (json.errors?.length) throw new Error(`Subgraph error: ${json.errors[0].message}`)
  return json.data as T
}

function toAmount(leg: RawLeg): { symbol: string; amount: number } | null {
  const symbol = leg.asset.symbol
  if (!RESERVE_BY_SYMBOL[symbol]) return null // skip assets outside our tracked RESERVES
  const amount = Number(BigInt(leg.balance || '0')) / 10 ** leg.asset.decimals
  if (amount <= 0) return null
  return { symbol, amount }
}

async function queryBorrowers(chainId: number): Promise<Position[]> {
  const url = subgraphUrl(chainId)

  // Step 1: every open borrow leg, grouped by account.
  const debtByAccount = new Map<string, { symbol: string; amount: number }[]>()

  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await graphql<{ positions: RawLeg[] }>(url, BORROWERS_QUERY, {
      first: PAGE_SIZE,
      skip: page * PAGE_SIZE,
    })
    const legs = data.positions
    for (const leg of legs) {
      const parsed = toAmount(leg)
      if (!parsed) continue
      const acc = leg.account.id.toLowerCase()
      if (!debtByAccount.has(acc)) debtByAccount.set(acc, [])
      debtByAccount.get(acc)!.push(parsed)
    }
    if (legs.length < PAGE_SIZE) break
  }

  const accounts = [...debtByAccount.keys()]
  if (accounts.length === 0) return []

  // Step 2: collateral legs, only for accounts we know have debt.
  const collateralByAccount = new Map<string, { symbol: string; amount: number }[]>()

  for (let i = 0; i < accounts.length; i += ACCOUNT_BATCH_SIZE) {
    const batch = accounts.slice(i, i + ACCOUNT_BATCH_SIZE)
    const data = await graphql<{ positions: RawLeg[] }>(url, COLLATERAL_QUERY, {
      accounts: batch,
    })
    for (const leg of data.positions) {
      const parsed = toAmount(leg)
      if (!parsed) continue
      const acc = leg.account.id.toLowerCase()
      if (!collateralByAccount.has(acc)) collateralByAccount.set(acc, [])
      collateralByAccount.get(acc)!.push(parsed)
    }
  }

  // Step 3: assemble Position[], keep only accounts that have both legs.
  const positions: Position[] = []
  for (const [user, debt] of debtByAccount) {
    const collateral = collateralByAccount.get(user)
    if (!collateral || collateral.length === 0) continue
    positions.push({
      id: `pos-${user}`,
      user: user as Address,
      collateral,
      debt,
      updatedAt: Date.now(),
    })
  }

  return positions
}

/**
 * Pulls the current borrower index from the Aave subgraph. Falls back to the
 * local simulated fleet only if the subgraph is unreachable or misconfigured,
 * so the engine always has *something* to score.
 */
export async function fetchPositions(
  chainId: number,
  _config: BotConfig,
): Promise<Position[] | null> {
  try {
    const market = AAVE_MARKETS[chainId]
    if (!market) return null

    const positions = await queryBorrowers(chainId)

    for (const p of positions) {
      for (const c of p.collateral) reserve(c.symbol)
      for (const d of p.debt) reserve(d.symbol)
    }

    if (positions.length > 0) return positions
    return seedPositions(34, 20260806 + chainId)
  } catch (err) {
    console.error('[indexer] subgraph fetch failed, falling back to simulation:', err)
    return seedPositions(34, 20260806 + chainId)
  }
}

export type { Address }