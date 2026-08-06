import { RESERVES, RESERVE_BY_SYMBOL } from './constants'
import type { Address, Position } from './types'

/** Deterministic PRNG so the fleet is stable across module reloads. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function fakeAddress(rand: () => number): Address {
  const hex = '0123456789abcdef'
  let s = '0x'
  for (let i = 0; i < 40; i++) s += hex[Math.floor(rand() * 16)]
  return s as Address
}

const COLLATERAL_SYMBOLS = ['WETH', 'wstETH', 'WBTC', 'LINK', 'USDC']
const DEBT_SYMBOLS = ['USDC', 'USDT', 'DAI', 'WETH', 'WBTC']

/**
 * Builds a fleet of borrower accounts spread across the risk curve: most are
 * comfortable, a long tail sits just above 1.0, and a few are underwater.
 */
export function seedPositions(count = 34, seed = 20260806): Position[] {
  const rand = mulberry32(seed)
  const now = Date.now()
  const positions: Position[] = []

  for (let i = 0; i < count; i++) {
    // Target health factor: skewed toward the danger zone so the bot has work.
    const roll = rand()
    let targetHf: number
    if (roll < 0.14) targetHf = 0.9 + rand() * 0.1 // underwater
    else if (roll < 0.34) targetHf = 1.0 + rand() * 0.05 // knife's edge
    else if (roll < 0.62) targetHf = 1.05 + rand() * 0.1 // watch
    else targetHf = 1.2 + rand() * 0.9 // healthy

    const collCount = rand() < 0.35 ? 2 : 1
    const collSymbols: string[] = []
    while (collSymbols.length < collCount) {
      const s = COLLATERAL_SYMBOLS[Math.floor(rand() * COLLATERAL_SYMBOLS.length)]
      if (!collSymbols.includes(s)) collSymbols.push(s)
    }

    // Total collateral value between $4k and $2.4M, log-distributed.
    const collateralUsd = Math.exp(Math.log(4_000) + rand() * Math.log(600))

    const weights = collSymbols.map(() => 0.3 + rand())
    const weightSum = weights.reduce((a, b) => a + b, 0)

    let weightedThresholdUsd = 0
    const collateral = collSymbols.map((symbol, idx) => {
      const r = RESERVE_BY_SYMBOL[symbol]
      const usd = (collateralUsd * weights[idx]) / weightSum
      weightedThresholdUsd += usd * r.liquidationThreshold
      return { symbol, amount: usd / r.priceUsd }
    })

    // Solve debt from the target HF.
    const debtUsd = weightedThresholdUsd / targetHf
    const debtCount = rand() < 0.25 ? 2 : 1
    const debtSymbols: string[] = []
    while (debtSymbols.length < debtCount) {
      const s = DEBT_SYMBOLS[Math.floor(rand() * DEBT_SYMBOLS.length)]
      if (!debtSymbols.includes(s)) debtSymbols.push(s)
    }
    const dWeights = debtSymbols.map(() => 0.3 + rand())
    const dSum = dWeights.reduce((a, b) => a + b, 0)

    const debt = debtSymbols.map((symbol, idx) => {
      const r = RESERVE_BY_SYMBOL[symbol]
      const usd = (debtUsd * dWeights[idx]) / dSum
      return { symbol, amount: usd / r.priceUsd }
    })

    positions.push({
      id: `pos-${i}`,
      user: fakeAddress(rand),
      collateral,
      debt,
      updatedAt: now - Math.floor(rand() * 900_000),
    })
  }

  return positions
}

/**
 * Nudges oracle prices each tick with a small random walk plus occasional
 * downside shocks, which is what actually pushes accounts underwater.
 */
export function stepPrices(tick: number) {
  const rand = mulberry32(0xc0ffee + tick * 7919)
  const shock = rand() < 0.08 ? -(0.02 + rand() * 0.05) : 0

  for (const r of RESERVES) {
    if (r.symbol === 'USDC' || r.symbol === 'USDT' || r.symbol === 'DAI') {
      // Stables drift within a basis-point band.
      r.priceUsd = 1 + (rand() - 0.5) * 0.002
      continue
    }
    const drift = (rand() - 0.5) * 0.012
    const next = r.priceUsd * (1 + drift + shock)
    r.priceUsd = Math.max(next, 0.01)
  }

  return { shocked: shock !== 0, shockPct: shock }
}

/** Interest accrual: debt grows, aTokens grow slightly slower. */
export function accrueInterest(positions: Position[], elapsedMs: number) {
  const years = elapsedMs / (365 * 24 * 3600 * 1000)
  for (const p of positions) {
    for (const d of p.debt) d.amount *= 1 + 0.055 * years * 6000
    for (const c of p.collateral) c.amount *= 1 + 0.018 * years * 6000
  }
}

/** Borrowers repay or top up collateral to escape liquidation, sometimes. */
export function borrowerReactions(positions: Position[], tick: number) {
  const rand = mulberry32(0xbeef + tick * 104729)
  let rescued = 0
  for (const p of positions) {
    if (rand() < 0.04) {
      const factor = 0.88 + rand() * 0.08
      for (const d of p.debt) d.amount *= factor
      p.updatedAt = Date.now()
      rescued++
    }
  }
  return rescued
}

export function priceSnapshot() {
  return RESERVES.map((r) => ({ symbol: r.symbol, priceUsd: r.priceUsd }))
}
