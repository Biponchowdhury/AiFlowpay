import { defineChain, numberToHex, type Address, type Chain, type EIP1193Provider } from 'viem'
import type { Connector } from 'wagmi'
import { getKit } from '@/lib/swapKit'

/**
 * Bridge helpers. Chains come from Circle App Kit's own chain registry (EVM mainnets
 * that support USDC over CCTP), so the list never drifts from what the SDK can route.
 */

export interface BridgeChain {
  /** Identifier the SDK expects, for example "Base" or "Arc". */
  id: string
  name: string
  chainId: number
  rpcUrl: string
  usdc: Address
  nativeSymbol: string
  viem: Chain
}

interface RawChain {
  type: string
  chain: string
  name: string
  chainId?: number
  isTestnet: boolean
  rpcEndpoints?: string[]
  usdcAddress?: string | null
  nativeCurrency?: { name?: string; symbol: string; decimals: number }
  cctp?: unknown
}

export async function loadBridgeChains(): Promise<BridgeChain[]> {
  const kit = await getKit()
  const raw = kit.getSupportedChains() as unknown as RawChain[]
  const chains: BridgeChain[] = []
  for (const def of raw) {
    const rpcUrl = def.rpcEndpoints?.[0]
    if (def.type !== 'evm' || def.isTestnet || !def.cctp || !def.usdcAddress || !def.chainId || !rpcUrl || !def.nativeCurrency) continue
    chains.push({
      id: def.chain,
      name: def.name,
      chainId: def.chainId,
      rpcUrl,
      usdc: def.usdcAddress as Address,
      nativeSymbol: def.nativeCurrency.symbol,
      viem: defineChain({
        id: def.chainId,
        name: def.name,
        nativeCurrency: { name: def.nativeCurrency.name ?? def.nativeCurrency.symbol, symbol: def.nativeCurrency.symbol, decimals: def.nativeCurrency.decimals },
        rpcUrls: { default: { http: [rpcUrl] } },
      }),
    })
  }
  return chains.sort((a, b) => {
    if (a.id === 'Arc') return -1
    if (b.id === 'Arc') return 1
    return a.name.localeCompare(b.name)
  })
}

const isUnrecognizedChain = (error: unknown) => {
  const e = error as { code?: number; data?: { originalError?: { code?: number } } }
  return e?.code === 4902 || e?.data?.originalError?.code === 4902
}

/** Adds a chain to the wallet when it does not know it yet, then retries the switch. */
function withAddChainFallback(provider: EIP1193Provider, chains: readonly Chain[]): EIP1193Provider {
  const send = provider.request.bind(provider) as (args: { method: string; params?: unknown }) => Promise<unknown>
  const request = (async (args: { method: string; params?: unknown }) => {
    try {
      return await send(args)
    } catch (error) {
      if (args.method !== 'wallet_switchEthereumChain' || !isUnrecognizedChain(error)) throw error
      const [{ chainId }] = args.params as [{ chainId: string }]
      const chain = chains.find((c) => c.id === Number(chainId))
      if (!chain) throw error
      await send({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: numberToHex(chain.id),
            chainName: chain.name,
            nativeCurrency: chain.nativeCurrency,
            rpcUrls: [...chain.rpcUrls.default.http],
          },
        ],
      })
      return send(args)
    }
  }) as EIP1193Provider['request']

  return new Proxy(provider, {
    get(target, prop) {
      if (prop === 'request') return request
      const value: unknown = Reflect.get(target, prop, target)
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
    },
  })
}

/** Builds an adapter on the wallet's provider, with the wallet switched to the source chain first. */
export async function getBridgeAdapter(connector: Connector, chains: readonly BridgeChain[], source?: BridgeChain) {
  const { createViemAdapterFromProvider } = await import('@circle-fin/adapter-viem-v2')
  const base = (await connector.getProvider()) as EIP1193Provider
  const provider = withAddChainFallback(base, chains.map((c) => c.viem))
  if (source) {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: numberToHex(source.chainId) }] })
  }
  return createViemAdapterFromProvider({ provider })
}

export function describeBridgeError(error: unknown): { message: string; rejected: boolean } {
  const err = error as { code?: number; message?: string; shortMessage?: string } | undefined
  const raw = `${err?.shortMessage ?? ''} ${err?.message ?? ''}`.toLowerCase()
  if (err?.code === 4001 || raw.includes('user rejected') || raw.includes('user denied')) {
    return { message: 'You cancelled the request in your wallet.', rejected: true }
  }
  if (raw.includes('insufficient') || raw.includes('exceeds balance')) {
    return { message: 'Not enough balance on the source chain for the amount and its network fee.', rejected: false }
  }
  if (raw.includes('amount') && (raw.includes('fee') || raw.includes('invalid'))) {
    return { message: 'The amount is too small to cover the bridge fee. Try a larger amount.', rejected: false }
  }
  if (raw.includes('unsupported') || raw.includes('route')) {
    return { message: 'This route is not supported right now. Try another destination.', rejected: false }
  }
  if (raw.includes('rate limit') || raw.includes('429')) {
    return { message: 'The bridge service is busy. Wait a moment and try again.', rejected: false }
  }
  if (raw.includes('network') || raw.includes('timeout') || raw.includes('fetch')) {
    return { message: 'Network issue. Check your connection and try again.', rejected: false }
  }
  return { message: 'The bridge could not be completed. If a transaction link is shown, check it before trying again.', rejected: false }
}
