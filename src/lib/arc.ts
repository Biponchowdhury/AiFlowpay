/**
 * Arc Mainnet configuration for AiFlowpay.
 * Every chain fact comes from the generated registry in `@/onchain-facts`.
 */

import { defineChain, type Address } from 'viem'
import { buildAddressExplorerUrl, buildTxExplorerUrl, getUsdc, requireChain } from '@/onchain-facts'

export const ARC_CHAIN_ID = 5042

const chainFact = requireChain(ARC_CHAIN_ID)
const usdcFact = getUsdc(ARC_CHAIN_ID)

if (chainFact.isTestnet) {
  throw new Error('AiFlowpay is configured for Arc Mainnet only.')
}
if (!usdcFact) {
  throw new Error('No verified USDC contract is registered for Arc Mainnet.')
}

/** The verified USDC ERC-20 contract on Arc Mainnet. Transfers call it directly. */
export const USDC_ADDRESS = usdcFact.address as Address

const envRpc = (import.meta.env.VITE_ARC_RPC_URL as string | undefined)?.trim()
/** Optional override via VITE_ARC_RPC_URL. Its chain ID is verified at runtime. */
export const RPC_URL: string = envRpc && /^https:\/\//.test(envRpc) ? envRpc : chainFact.rpcUrls[0]

export const NETWORK_NAME = 'Arc Mainnet'

export const arcMainnet = defineChain({
  id: ARC_CHAIN_ID,
  name: NETWORK_NAME,
  // On Arc the gas token is USDC (18-decimal native view of the same pool).
  nativeCurrency: {
    name: chainFact.nativeCurrency.symbol,
    symbol: chainFact.nativeCurrency.symbol,
    decimals: chainFact.nativeCurrency.decimals,
  },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: 'Arc Explorer', url: chainFact.explorerBase } },
})

export const txUrl = (hash: string) => buildTxExplorerUrl(ARC_CHAIN_ID, hash)
export const addressUrl = (address: string) => buildAddressExplorerUrl(ARC_CHAIN_ID, address)
