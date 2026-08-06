import { AAVE_MARKETS, DEFAULT_CHAIN_ID, RESERVES } from '@/lib/aave/constants'
import {
  assessPosition,
  findOpportunities,
  passesFilters,
  reserve,
} from '@/lib/aave/math'
import {
  accrueInterest,
  borrowerReactions,
  seedPositions,
  stepPrices,
  priceSnapshot,
} from '@/lib/aave/simulator'
import type {
  BotConfig,
  BotSnapshot,
  Execution,
  LogEntry,
  LogLevel,
  Opportunity,
  Position,
  PositionRisk,
} from '@/lib/aave/types'

import {
  executeLiquidation,
  simulateLiquidation,
  walletInfo,
} from './executor'

const DEFAULT_CONFIG: BotConfig = {
  mode: 'shadow',
  minProfitUsd: 25,
  minRoi: 0.004,
  gasPriceGwei: 12,
  gasLimit: 640_000,
  useFlashLoan: true,
  watchThreshold: 1.15,
  intervalMs: 3000,
  chainId: DEFAULT_CHAIN_ID,
}

interface BotState {
  config: BotConfig
  positions: Position[]
  risks: PositionRisk[]
  opportunities: Opportunity[]
  executions: Execution[]
  log: LogEntry[]
  ticks: number
  filteredOut: number
  lastTickAt: number | null
  lastTickMs: number | null
  running: boolean
  seq: number
  lastIndexRefreshTick: number
}

/**
 * Held on globalThis so the bot survives Next.js dev hot reloads.
 */
const globalRef = globalThis as unknown as { __liqBot?: BotState }

function freshState(): BotState {
  const positions = seedPositions()
  const risks = positions.map(assessPosition)
  return {
    config: { ...DEFAULT_CONFIG },
    positions,
    risks,
    opportunities: [],
    executions: [],
    log: [
      {
        id: 'boot',
        at: Date.now(),
        level: 'info',
        scope: 'engine',
        message: `Indexed ${positions.length} borrower accounts (simulated) on Aave v3 ${
          AAVE_MARKETS[DEFAULT_CHAIN_ID].name
        }.`,
      },
    ],
    ticks: 0,
    filteredOut: 0,
    lastTickAt: null,
    lastTickMs: null,
    running: false,
    seq: 1,
    lastIndexRefreshTick: 0,
  }
}

export function state(): BotState {
  if (!globalRef.__liqBot) globalRef.__liqBot = freshState()
  return globalRef.__liqBot
}

function log(level: LogLevel, scope: string, message: string) {
  const s = state()
  s.log.unshift({ id: `l${s.seq++}`, at: Date.now(), level, scope, message })
  if (s.log.length > 120) s.log.length = 120
}

function ethPriceUsd() {
  return reserve('WETH').priceUsd
}

/**
 * One full cycle: refresh index periodically (from subgraph/watchlist), advance
 * simulated market (only used if fallback data), re-score every account, rank
 * and optionally attempt the top opportunity.
 */
export async function tick() {
  const s = state()
  const started = Date.now()
  s.ticks += 1

  // Refresh index from subgraph/watchlist every N ticks (configurable).
  const REFRESH_EVERY = 10
  try {
    if (s.ticks === 1 || s.ticks - s.lastIndexRefreshTick >= REFRESH_EVERY) {
      // dynamic import to avoid build-time bundling issues in Next/Vercel
      try {
        const idx = await import('@/lib/aave/indexer')
        if (idx && typeof idx.fetchPositions === 'function') {
          const fetched = await idx.fetchPositions(s.config.chainId, s.config)
          if (fetched && fetched.length > 0) {
            s.positions = fetched
            s.lastIndexRefreshTick = s.ticks
            log('info', 'index', `Indexed ${fetched.length} borrower accounts from on-chain/subgraph.`)
          } else if (s.positions.length === 0) {
            s.positions = seedPositions()
            log('info', 'index', `Using seeded positions fallback: ${s.positions.length} accounts.`)
          }
        }
      } catch (err) {
        log('warn', 'index', `Index dynamic import failed: ${(err as Error).message}`)
      }
    }
  } catch (err) {
    log('warn', 'index', `Index refresh failed: ${(err as Error).message}`)
  }

  // If we don't have a real index, continue to simulate market movements and borrower activity.
  const { shocked, shockPct } = stepPrices(s.ticks)
  accrueInterest(s.positions, s.config.intervalMs)
  const rescued = borrowerReactions(s.positions, s.ticks)

  if (shocked) {
    log('warn', 'oracle', `Price shock ${(shockPct * 100).toFixed(2)}% across volatile reserves.`)
  }
  if (rescued > 0) {
    log('info', 'index', `${rescued} account(s) repaid debt and moved out of range.`)
  }

  s.risks = s.positions
    .map(assessPosition)
    .sort((a, b) => a.healthFactor - b.healthFactor)

  const liquidatable = s.risks.filter((r) => r.liquidatable)
  const eth = ethPriceUsd()

  const all: Opportunity[] = []
  for (const r of liquidatable) {
    all.push(...findOpportunities(r, s.config, eth))
  }

  // Keep only the single best pair per account.
  const bestPerUser = new Map<string, Opportunity>()
  for (const o of all) {
    const prev = bestPerUser.get(o.user)
    if (!prev || o.netProfitUsd > prev.netProfitUsd) bestPerUser.set(o.user, o)
  }

  const ranked = [...bestPerUser.values()].sort((a, b) => b.netProfitUsd - a.netProfitUsd)
  const profitable = ranked.filter((o) => passesFilters(o, s.config))
  s.filteredOut = ranked.length - profitable.length
  s.opportunities = profitable

  if (profitable.length > 0) {
    log(
      'hit',
      'scanner',
      `${profitable.length} liquidatable account(s) clear the profit floor. Best: $${profitable[0].netProfitUsd.toFixed(
        2,
      )} on ${profitable[0].collateralSymbol}/${profitable[0].debtSymbol}.`,
    )
  }

  // In armed mode the top opportunity is taken automatically.
  if (s.config.mode === 'armed' && profitable.length > 0) {
    await attempt(profitable[0].id)
  }

  s.lastTickAt = Date.now()
  s.lastTickMs = s.lastTickAt - started
  return snapshot()
}

/** Simulate or broadcast one opportunity by id. */
export async function attempt(opportunityId: string) {
  const s = state()
  const opportunity = s.opportunities.find((o) => o.id === opportunityId)
  if (!opportunity) {
    log('error', 'executor', `Opportunity ${opportunityId} is no longer on the book.`)
    return null
  }

  const wallet = walletInfo(s.config.chainId)
  const armed = s.config.mode === 'armed'

  if (armed && !wallet.configured) {
    log('error', 'executor', 'Armed but no valid signer. Set LIQUIDATOR_PRIVATE_KEY and RPC_URL to broadcast.')
  }

  const result =
    armed && wallet.configured
      ? await executeLiquidation(s.config.chainId, opportunity, s.config)
      : armed
        ? {
            status: 'blocked' as const,
            txHash: null,
            gasUsed: null,
            note: 'Blocked: signer not configured.',
          }
        : await simulateLiquidation(s.config.chainId, opportunity, s.config)

  const realized =
    result.status === 'confirmed'
      ? opportunity.netProfitUsd -
        (result.gasUsed
          ? (result.gasUsed * s.config.gasPriceGwei * 1e-9) * ethPriceUsd() - opportunity.gasCostUsd
          : 0)
      : null

  const execution: Execution = {
    id: `x${s.seq++}`,
    at: Date.now(),
    mode: s.config.mode,
    status: result.status,
    user: opportunity.user,
    collateralSymbol: opportunity.collateralSymbol,
    debtSymbol: opportunity.debtSymbol,
    debtToCover: opportunity.debtToCover,
    expectedProfitUsd: opportunity.netProfitUsd,
    realizedProfitUsd: realized,
    txHash: result.txHash,
    gasUsed: result.gasUsed,
    note: result.note,
  }

  s.executions.unshift(execution)
  if (s.executions.length > 60) s.executions.length = 60

  log(
    result.status === 'confirmed'
      ? 'hit'
      : result.status === 'simulated'
        ? 'info'
        : result.status === 'blocked'
          ? 'warn'
          : 'error',
    'executor',
    `${result.status.toUpperCase()} ${opportunity.collateralSymbol}/${opportunity.debtSymbol} on ${opportunity.user.slice(0, 10)}… — ${result.note}`,
  )

  // Reflect a successful liquidation back into the simulated index.
  if (result.status === 'confirmed' || result.status === 'simulated') {
    const pos = s.positions.find((p) => p.user === opportunity.user)
    if (pos) {
      const d = pos.debt.find((x) => x.symbol === opportunity.debtSymbol)
      if (d) d.amount = Math.max(0, d.amount - opportunity.debtToCover)
      const c = pos.collateral.find((x) => x.symbol === opportunity.collateralSymbol)
      if (c) {
        const seized =
          (opportunity.debtToCoverUsd * reserve(opportunity.collateralSymbol).liquidationBonus) /
          reserve(opportunity.collateralSymbol).priceUsd
        c.amount = Math.max(0, c.amount - seized)
      }
      pos.updatedAt = Date.now()
    }
    s.opportunities = s.opportunities.filter((o) => o.user !== opportunity.user)
  }

  return execution
}

export function updateConfig(patch: Partial<BotConfig>) {
  const s = state()
  const before = s.config.mode
  s.config = { ...s.config, ...patch }
  if (patch.mode && patch.mode !== before) {
    log(
      patch.mode === 'armed' ? 'warn' : 'info',
      'control',
      patch.mode === 'armed' ? 'ARMED — the engine will broadcast signed liquidationCall transactions.' : 'Disarmed. Back to shadow mode; nothing will be signed.',
    )
  }
  return snapshot()
}

export function setRunning(running: boolean) {
  const s = state()
  s.running = running
  log('info', 'control', running ? 'Scan loop started.' : 'Scan loop stopped.')
  return snapshot()
}

export function reset() {
  globalRef.__liqBot = freshState()
  return snapshot()
}

export function snapshot(): BotSnapshot {
  const s = state()
  const market = AAVE_MARKETS[s.config.chainId]
  const confirmed = s.executions.filter((e) => e.status === 'confirmed' || e.status === 'simulated')

  return {
    running: s.running,
    config: s.config,
    wallet: walletInfo(s.config.chainId),
    chain: { id: s.config.chainId, name: market.name, pool: market.pool },
    reserves: RESERVES.map((r) => ({ ...r })),
    stats: {
      ticks: s.ticks,
      positionsTracked: s.positions.length,
      liquidatableNow: s.risks.filter((r) => r.liquidatable).length,
      opportunities: s.opportunities.length,
      filteredOut: s.filteredOut,
      executions: s.executions.length,
      totalProfitUsd: confirmed.reduce((sum, e) => sum + (e.realizedProfitUsd ?? e.expectedProfitUsd), 0),
      lastTickAt: s.lastTickAt,
      lastTickMs: s.lastTickMs,
      ethPriceUsd: ethPriceUsd(),
    },
    risks: s.risks.slice(0, 40),
    opportunities: s.opportunities,
    executions: s.executions,
    log: s.log.slice(0, 60),
  }
}
