import type { Address, Reserve } from './types'

/** Aave v3 Pool + oracle addresses per chain. */
export const AAVE_MARKETS: Record<
  number,
  { name: string; pool: Address; oracle: Address; poolDataProvider: Address; subgraphId?: string }
> = {
  1: {
    name: 'Ethereum',
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    poolDataProvider: '0x7B4EB56E7CD4b454BA8ff71E4518426369a138a3',
    subgraphId: 'JCNWRypm7FYwV8fx5HhzZPSFaMxgkPuw4TnR3Gpi81zk',
  },
  8453: {
    name: 'Base',
    pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    poolDataProvider: '0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac',
  },
  42161: {
    name: 'Arbitrum',
    pool: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    poolDataProvider: '0x7F23D86Ee20D869112572136221e173428DD740B',
  },
}

export const DEFAULT_CHAIN_ID = 1

/**
 * Aave v3 close-factor rules (Pool / LiquidationLogic):
 * - default close factor is 50% of a single debt position
 * - it becomes 100% when HF <= 0.95, or when the position is dust
 */
export const CLOSE_FACTOR_HF_THRESHOLD = 0.95
export const DEFAULT_CLOSE_FACTOR = 0.5
export const MAX_CLOSE_FACTOR = 1
/** Below this total debt (USD) the whole position can be closed. */
export const MIN_BASE_MAX_CLOSE_FACTOR_THRESHOLD_USD = 2000

/** flashLoanSimple premium, 0.05%. */
export const FLASH_LOAN_PREMIUM = 0.0005

/** Reserve config approximating Aave v3 mainnet. */
export const RESERVES: Reserve[] = [
  {
    symbol: 'WETH',
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    decimals: 18,
    priceUsd: 3120,
    ltv: 0.805,
    liquidationThreshold: 0.83,
    liquidationBonus: 1.05,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: true,
  },
  {
    symbol: 'wstETH',
    address: '0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0',
    decimals: 18,
    priceUsd: 3705,
    ltv: 0.785,
    liquidationThreshold: 0.81,
    liquidationBonus: 1.06,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: false,
  },
  {
    symbol: 'WBTC',
    address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
    decimals: 8,
    priceUsd: 67400,
    ltv: 0.73,
    liquidationThreshold: 0.78,
    liquidationBonus: 1.065,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: true,
  },
  {
    symbol: 'USDC',
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    decimals: 6,
    priceUsd: 1,
    ltv: 0.77,
    liquidationThreshold: 0.8,
    liquidationBonus: 1.045,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: true,
  },
  {
    symbol: 'USDT',
    address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    decimals: 6,
    priceUsd: 1,
    ltv: 0.75,
    liquidationThreshold: 0.78,
    liquidationBonus: 1.045,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: true,
  },
  {
    symbol: 'DAI',
    address: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
    decimals: 18,
    priceUsd: 1,
    ltv: 0.75,
    liquidationThreshold: 0.78,
    liquidationBonus: 1.05,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: true,
  },
  {
    symbol: 'LINK',
    address: '0x514910771AF9Ca656af840dff83E8264EcF986CA',
    decimals: 18,
    priceUsd: 13.4,
    ltv: 0.66,
    liquidationThreshold: 0.71,
    liquidationBonus: 1.075,
    liquidationProtocolFee: 0.1,
    canBeCollateral: true,
    canBeBorrowed: true,
  },
]

export const RESERVE_BY_SYMBOL: Record<string, Reserve> = Object.fromEntries(
  RESERVES.map((r) => [r.symbol, r]),
)

/** Minimal ABI for the calls the bot actually makes. */
export const POOL_ABI = [
  {
    type: 'function',
    name: 'liquidationCall',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'collateralAsset', type: 'address' },
      { name: 'debtAsset', type: 'address' },
      { name: 'user', type: 'address' },
      { name: 'debtToCover', type: 'uint256' },
      { name: 'receiveAToken', type: 'bool' },
    ],
    outputs: [],
  },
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
  {
    type: 'function',
    name: 'flashLoanSimple',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'receiverAddress', type: 'address' },
      { name: 'asset', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'params', type: 'bytes' },
      { name: 'referralCode', type: 'uint16' },
    ],
    outputs: [],
  },
] as const

export const ERC20_ABI = [
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const

/** Aave v3 price oracle — returns 8-decimal USD prices. */
export const ORACLE_ABI = [
  {
    type: 'function',
    name: 'getAssetsPrices',
    stateMutability: 'view',
    inputs: [{ name: 'assets', type: 'address[]' }],
    outputs: [{ name: '', type: 'uint256[]' }],
  },
] as const
