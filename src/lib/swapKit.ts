import type { EIP1193Provider } from 'viem'
import type { Connector } from 'wagmi'
import type { AppKit } from '@circle-fin/app-kit'

/**
 * Circle App Kit is loaded on demand so it stays out of the main bundle.
 * Swaps run keyless from the user's own browser wallet. No API key or secret is used.
 */

let kitPromise: Promise<AppKit> | undefined

export function getKit(): Promise<AppKit> {
  kitPromise ??= import('@circle-fin/app-kit').then((mod) => new mod.AppKit())
  return kitPromise
}

export async function getAdapter(connector: Connector) {
  const { createViemAdapterFromProvider } = await import('@circle-fin/adapter-viem-v2')
  const provider = (await connector.getProvider()) as EIP1193Provider
  return createViemAdapterFromProvider({ provider })
}

export function describeSwapError(error: unknown): { message: string; rejected: boolean } {
  const err = error as { code?: number; message?: string; shortMessage?: string } | undefined
  const raw = `${err?.shortMessage ?? ''} ${err?.message ?? ''}`.toLowerCase()
  if (err?.code === 4001 || raw.includes('user rejected') || raw.includes('user denied')) {
    return { message: 'You cancelled the request in your wallet.', rejected: true }
  }
  if (raw.includes('no route') || raw.includes('route')) {
    return { message: 'No swap route is available for this pair or amount right now.', rejected: false }
  }
  if (raw.includes('rate limit') || raw.includes('429')) {
    return { message: 'The swap service is busy. Wait a moment and try again.', rejected: false }
  }
  if (raw.includes('slippage') || raw.includes('stop limit') || raw.includes('minimum')) {
    return { message: 'The price moved beyond your slippage limit. Get a fresh quote and try again.', rejected: false }
  }
  if (raw.includes('insufficient') || raw.includes('exceeds balance')) {
    return { message: 'Insufficient balance for this swap and its network fee.', rejected: false }
  }
  if (raw.includes('network') || raw.includes('timeout') || raw.includes('fetch')) {
    return { message: 'Network issue. Check your connection and try again.', rejected: false }
  }
  return { message: 'The swap could not be completed. Nothing was swapped unless a transaction link is shown.', rejected: false }
}
