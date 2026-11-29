import { isAddress, type Address } from 'viem'
import { getUsdc } from '@/onchain-facts'
import { ARC_CHAIN_ID } from '@/lib/arc'

/**
 * Tokens that can be swapped on Arc Mainnet. Circle's swap service accepts only
 * USDC, EURC and cirBTC on Arc. USDC comes from the verified registry; EURC and
 * cirBTC addresses are public values read from the environment (VITE_ARC_*).
 */

export type SwapSymbol = 'USDC' | 'EURC' | 'CIRBTC'

export interface SwapToken {
  symbol: SwapSymbol
  label: string
  decimals: number
  address: Address
}

const envAddress = (value: unknown): Address | undefined =>
  typeof value === 'string' && isAddress(value.trim()) ? (value.trim() as Address) : undefined

const usdc = getUsdc(ARC_CHAIN_ID)
const eurc = envAddress(import.meta.env.VITE_ARC_EURC_ADDRESS)
const cirbtc = envAddress(import.meta.env.VITE_ARC_CIRBTC_ADDRESS)

export const SWAP_TOKENS: SwapToken[] = [
  ...(usdc ? [{ symbol: 'USDC' as const, label: 'USDC', decimals: usdc.decimals, address: usdc.address as Address }] : []),
  ...(eurc ? [{ symbol: 'EURC' as const, label: 'EURC', decimals: 6, address: eurc }] : []),
  ...(cirbtc ? [{ symbol: 'CIRBTC' as const, label: 'cirBTC', decimals: 8, address: cirbtc }] : []),
]

export const tokenBySymbol = (symbol: SwapSymbol) => SWAP_TOKENS.find((token) => token.symbol === symbol)

export const SLIPPAGE_OPTIONS = [
  { bps: 50, label: '0.5%' },
  { bps: 100, label: '1%' },
  { bps: 300, label: '3%' },
]
