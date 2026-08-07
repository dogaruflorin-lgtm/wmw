export type Address = `0x${string}`

/** A single reserve (asset) configured on the Aave v3 pool. */
export interface Reserve {
  symbol: string
  address: Address
  decimals: number
  /** USD price, 8-decimal base currency in Aave; kept as a float here. */
  priceUsd: number
  /** e.g. 0.83 -> 83% */
  ltv: number
  liquidationThreshold: number
  /** Aave stores 10500 for a 5% bonus. Stored here as the multiplier, 1.05. */
  liquidationBonus: number
  /** Share of the bonus taken by the protocol treasury, e.g. 0.1 -> 10%. */
  liquidationProtocolFee: number
  /** Whether the reserve can be used to seize collateral. */
  canBeCollateral: boolean
  canBeBorrowed: boolean
}

export interface CollateralLeg {
  symbol: string
  /** Human-readable token amount. */
  amount: number
}

export interface DebtLeg {
  symbol: string
  amount: number
}

export interface Position {
  id: string
  user: Address
  collateral: CollateralLeg[]
  debt: DebtLeg[]
  /** Unix ms of the last time the indexer saw this account. */
  updatedAt: number
}

export interface PositionRisk {
  position: Position
  collateralUsd: number
  debtUsd: number
  /** Sum(collateralUsd_i * liqThreshold_i) */
  weightedThresholdUsd: number
  /** Blended liquidation threshold across all collateral. */
  blendedThreshold: number
  /** Infinity when there is no debt. */
  healthFactor: number
  ltv: number
  liquidatable: boolean
}

export type Severity = 'safe' | 'watch' | 'critical' | 'liquidatable'

export interface Opportunity {
  id: string
  user: Address
  /** Collateral reserve we seize. */
  collateralSymbol: string
  collateralAddress: Address
  /** Debt reserve we repay. */
  debtSymbol: string
  debtAddress: Address
  healthFactor: number
  /** 0.5 or 1.0 per Aave's close-factor rules. */
  closeFactor: number
  /** Token amount of debt we repay. */
  debtToCover: number
  debtToCoverUsd: number
  /** Token amount of collateral received (net of protocol fee). */
  collateralReceived: number
  collateralReceivedUsd: number
  /** Gross bonus in USD before any costs. */
  grossBonusUsd: number
  flashLoanFeeUsd: number
  gasCostUsd: number
  netProfitUsd: number
  /** netProfitUsd / debtToCoverUsd */
  roi: number
  /** True when collateral balance caps the repayable amount. */
  collateralCapped: boolean
}

export type ExecutionMode = 'shadow' | 'armed'

export type ExecutionStatus =
  | 'simulated'
  | 'submitted'
  | 'confirmed'
  | 'reverted'
  | 'blocked'

export interface Execution {
  id: string
  at: number
  mode: ExecutionMode
  status: ExecutionStatus
  user: Address
  collateralSymbol: string
  debtSymbol: string
  debtToCover: number
  expectedProfitUsd: number
  realizedProfitUsd: number | null
  txHash: string | null
  gasUsed: number | null
  note: string
}

export type LogLevel = 'info' | 'warn' | 'error' | 'hit'

export interface LogEntry {
  id: string
  at: number
  level: LogLevel
  scope: string
  message: string
}

export interface BotConfig {
  mode: ExecutionMode
  /** Skip anything under this net USD profit. */
  minProfitUsd: number
  /** Skip anything under this ROI, e.g. 0.005 -> 0.5%. */
  minRoi: number
  /** Assumed gas price for cost modelling, gwei. */
  gasPriceGwei: number
  /** Units of gas a liquidationCall costs. */
  gasLimit: number
  /** Use an Aave flashLoanSimple to source the debt asset (0.05% premium). */
  useFlashLoan: boolean
  /** Only consider accounts whose HF is below this when scanning the watchlist. */
  watchThreshold: number
  /** Milliseconds between scans. */
  intervalMs: number
  /** How often (in ticks) to refresh the position index from the subgraph. */
  indexRefreshEvery: number
  chainId: number
}

export interface BotSnapshot {
  running: boolean
  config: BotConfig
  wallet: {
    configured: boolean
    rpcConfigured: boolean
    address: Address | null
    note: string
  }
  chain: { id: number; name: string; pool: Address }
  reserves: Reserve[]
  stats: {
    ticks: number
    positionsTracked: number
    liquidatableNow: number
    opportunities: number
    filteredOut: number
    executions: number
    totalProfitUsd: number
    lastTickAt: number | null
    lastTickMs: number | null
    ethPriceUsd: number
  }
  risks: PositionRisk[]
  opportunities: Opportunity[]
  executions: Execution[]
  log: LogEntry[]
}
