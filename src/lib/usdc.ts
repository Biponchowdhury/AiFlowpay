import { Amount, usdcDecimalsFor } from '@/onchain-money'
import { ARC_CHAIN_ID } from '@/lib/arc'
import { groupDigits } from '@/lib/format'

/** Human display of a USDC amount: exact digits, at least two decimals, grouped thousands. */
export function displayUsdc(amount: Amount): string {
  const [whole, fraction = ''] = amount.toString().split('.')
  return groupDigits(`${whole}.${fraction.padEnd(2, '0')}`)
}

export function usdcFromRaw(raw: bigint): Amount {
  return Amount.fromRaw(raw, usdcDecimalsFor(ARC_CHAIN_ID))
}
