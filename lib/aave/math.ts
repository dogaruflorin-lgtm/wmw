import {
  CLOSE_FACTOR_HF_THRESHOLD,
  DEFAULT_CLOSE_FACTOR,
  FLASH_LOAN_PREMIUM,
  MAX_CLOSE_FACTOR,
  MIN_BASE_MAX_CLOSE_FACTOR_THRESHOLD_USD,
  RESERVE_BY_SYMBOL,
} from './constants'
import type {
  BotConfig,
  Opportunity,
  Position,
  PositionRisk,
  Severity,
} from './types'

export function reserve(symbol: string) {
  const r = RESERVE_BY_SYMBOL[symbol]
  if (!r) throw new Error(`Unknown reserve: ${symbol}`)
  return r
}

/**
 * healthFactor = sum(collateralUsd_i * liquidationThreshold_i) / totalDebtUsd
 * Mirrors Aave v3's GenericLogic.calculateUserAccountData.
 */
export function assessPosition(position: Position): PositionRisk {
  let collateralUsd = 0
  let weightedThresholdUsd = 0

  for (const leg of position.collateral) {
    const r = reserve(leg.symbol)
    const usd = leg.amount * r.priceUsd
    collateralUsd += usd
    weightedThresholdUsd += usd * r.liquidationThreshold
  }

  let debtUsd = 0
  for (const leg of position.debt) {
    const r = reserve(leg.symbol)
    debtUsd += leg.amount * r.priceUsd
  }

  const healthFactor =
    debtUsd > 0 ? weightedThresholdUsd / debtUsd : Number.POSITIVE_INFINITY

  return {
    position,
    collateralUsd,
    debtUsd,
    weightedThresholdUsd,
    blendedThreshold: collateralUsd > 0 ? weightedThresholdUsd / collateralUsd : 0,
    healthFactor,
    ltv: collateralUsd > 0 ? debtUsd / collateralUsd : 0,
    liquidatable: debtUsd > 0 && healthFactor < 1,
  }
}

export function severityOf(healthFactor: number): Severity {
  if (healthFactor < 1) return 'liquidatable'
  if (healthFactor < 1.03) return 'critical'
  if (healthFactor < 1.12) return 'watch'
  return 'safe'
}

/** Aave v3 allows closing 100% of the debt once HF <= 0.95 or the debt is dust. */
export function closeFactorFor(healthFactor: number, totalDebtUsd: number) {
  if (healthFactor <= CLOSE_FACTOR_HF_THRESHOLD) return MAX_CLOSE_FACTOR
  if (totalDebtUsd < MIN_BASE_MAX_CLOSE_FACTOR_THRESHOLD_USD)
    return MAX_CLOSE_FACTOR
  return DEFAULT_CLOSE_FACTOR
}

/**
 * Enumerates every (collateral, debt) pair for a liquidatable account and
 * prices the trade out end to end. Returns pairs sorted by net profit.
 */
export function findOpportunities(
  risk: PositionRisk,
  config: BotConfig,
  ethPriceUsd: number,
): Opportunity[] {
  if (!risk.liquidatable) return []

  const closeFactor = closeFactorFor(risk.healthFactor, risk.debtUsd)
  const gasCostUsd =
    (config.gasLimit * config.gasPriceGwei * 1e-9) * ethPriceUsd

  const out: Opportunity[] = []

  for (const debtLeg of risk.position.debt) {
    const debtReserve = reserve(debtLeg.symbol)

    for (const collLeg of risk.position.collateral) {
      const collReserve = reserve(collLeg.symbol)
      if (!collReserve.canBeCollateral) continue

      // Debt we would like to repay, capped by the close factor.
      let debtToCover = debtLeg.amount * closeFactor
      let debtToCoverUsd = debtToCover * debtReserve.priceUsd

      // Collateral needed to satisfy that repayment, including the bonus.
      const bonus = collReserve.liquidationBonus
      let collateralNeeded =
        (debtToCoverUsd * bonus) / collReserve.priceUsd

      // Aave caps the seizure at the user's actual collateral balance and
      // scales debtToCover down to match (LiquidationLogic._calculateAvailable...).
      let collateralCapped = false
      if (collateralNeeded > collLeg.amount) {
        collateralCapped = true
        collateralNeeded = collLeg.amount
        debtToCoverUsd = (collateralNeeded * collReserve.priceUsd) / bonus
        debtToCover = debtToCoverUsd / debtReserve.priceUsd
      }

      if (debtToCoverUsd <= 0) continue

      // The protocol skims a share of the bonus portion only.
      const bonusCollateral = collateralNeeded * (1 - 1 / bonus)
      const protocolFeeCollateral =
        bonusCollateral * collReserve.liquidationProtocolFee
      const collateralReceived = collateralNeeded - protocolFeeCollateral
      const collateralReceivedUsd = collateralReceived * collReserve.priceUsd

      const grossBonusUsd = collateralReceivedUsd - debtToCoverUsd
      const flashLoanFeeUsd = config.useFlashLoan
        ? debtToCoverUsd * FLASH_LOAN_PREMIUM
        : 0
      const netProfitUsd = grossBonusUsd - flashLoanFeeUsd - gasCostUsd

      out.push({
        id: `${risk.position.user}-${collReserve.symbol}-${debtReserve.symbol}`,
        user: risk.position.user,
        collateralSymbol: collReserve.symbol,
        collateralAddress: collReserve.address,
        debtSymbol: debtReserve.symbol,
        debtAddress: debtReserve.address,
        healthFactor: risk.healthFactor,
        closeFactor,
        debtToCover,
        debtToCoverUsd,
        collateralReceived,
        collateralReceivedUsd,
        grossBonusUsd,
        flashLoanFeeUsd,
        gasCostUsd,
        netProfitUsd,
        roi: debtToCoverUsd > 0 ? netProfitUsd / debtToCoverUsd : 0,
        collateralCapped,
      })
    }
  }

  return out.sort((a, b) => b.netProfitUsd - a.netProfitUsd)
}

export function passesFilters(o: Opportunity, config: BotConfig) {
  return o.netProfitUsd >= config.minProfitUsd && o.roi >= config.minRoi
}

/** Convert a human token amount to base units without float drift. */
export function toBaseUnits(amount: number, decimals: number): bigint {
  const [whole, frac = ''] = amount.toFixed(decimals).split('.')
  return BigInt(whole + frac.padEnd(decimals, '0'))
}
