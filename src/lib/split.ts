/** Math for the payment splitter. All money is integer bigint raw units. */

export const MAX_RECIPIENTS = 10
export const TOTAL_BPS = 10_000n

/** "33.33" -> 3333n basis points. Up to two decimals, 0 to 100. */
export function parsePercent(value: string): bigint | undefined {
  const trimmed = value.trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return undefined
  const [whole, fraction = ''] = trimmed.split('.')
  const bps = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  return bps <= TOTAL_BPS ? bps : undefined
}

export function formatBps(bps: bigint): string {
  const whole = bps / 100n
  const fraction = (bps % 100n).toString().padStart(2, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

/** Equal shares in basis points that always sum to exactly 100%. */
export function evenPercents(count: number): string[] {
  if (count <= 0) return []
  const n = BigInt(count)
  const base = TOTAL_BPS / n
  const extra = Number(TOTAL_BPS % n)
  return Array.from({ length: count }, (_, i) => formatBps(base + (i < extra ? 1n : 0n)))
}

/**
 * Splits `total` by basis-point shares. Each share rounds down, and the few
 * leftover units go to the largest share, so payouts add up to `total` exactly.
 */
export function splitAmount(total: bigint, shares: bigint[]): bigint[] {
  const payouts = shares.map((bps) => (total * bps) / TOTAL_BPS)
  const paid = payouts.reduce((sum, value) => sum + value, 0n)
  const dust = total - paid
  if (dust > 0n && payouts.length > 0) {
    let largest = 0
    shares.forEach((bps, i) => {
      if (bps > shares[largest]) largest = i
    })
    payouts[largest] += dust
  }
  return payouts
}
