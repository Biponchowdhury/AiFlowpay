export const shortAddress = (value: string, head = 6, tail = 4) =>
  value.length > head + tail + 2 ? `${value.slice(0, head)}...${value.slice(-tail)}` : value

export const shortHash = (value: string) => shortAddress(value, 10, 8)

/** Group thousands in a plain decimal string without touching the fraction. */
export function groupDigits(value: string): string {
  const [whole, fraction] = value.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

export function formatDateTime(seconds?: number): string {
  if (!seconds) return 'Time unavailable'
  return new Date(seconds * 1000).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Turn wallet and RPC errors into short messages a beginner can act on. */
export function describeError(error: unknown): { message: string; rejected: boolean } {
  const err = error as { code?: number; shortMessage?: string; message?: string; cause?: { code?: number } } | undefined
  const raw = `${err?.shortMessage ?? ''} ${err?.message ?? ''}`.toLowerCase()
  if (err?.code === 4001 || err?.cause?.code === 4001 || raw.includes('user rejected') || raw.includes('user denied')) {
    return { message: 'You cancelled the request in your wallet.', rejected: true }
  }
  if (raw.includes('insufficient funds') || raw.includes('exceeds balance')) {
    return { message: 'Insufficient balance to cover this transfer and its network fee.', rejected: false }
  }
  if (raw.includes('chain mismatch') || raw.includes('does not match the target chain')) {
    return { message: 'Your wallet is on the wrong network. Switch to Arc Mainnet and try again.', rejected: false }
  }
  if (raw.includes('reverted')) {
    return { message: 'The transfer was rejected by the USDC contract. Check the amount and recipient.', rejected: false }
  }
  if (raw.includes('network') || raw.includes('timeout') || raw.includes('fetch') || raw.includes('http request failed')) {
    return { message: 'Network issue. Check your connection and try again.', rejected: false }
  }
  return { message: 'Something went wrong. Please try again.', rejected: false }
}
