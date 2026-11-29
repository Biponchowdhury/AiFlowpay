import { concatHex, encodeFunctionData, erc20Abi, type Address, type Hex } from 'viem'

/**
 * Invoices for the merchant gateway. There is no backend and no custom contract:
 * an invoice is a payment link, and the payment is a normal USDC transfer to the
 * merchant's own wallet. A short reference is appended to the transfer calldata
 * (the USDC contract ignores trailing bytes), so the merchant can match the
 * onchain payment to the invoice.
 */

const MARKER = '41465059' // "AFPY"
export const REF_PATTERN = /^[0-9a-f]{16}$/
export const MEMO_MAX = 80

export interface Invoice {
  ref: string
  amount: string // plain USDC decimal string
  memo: string
  createdAt: number // ms
}

export interface CheckoutRequest {
  to: Address
  amount: string
  ref: string
  memo: string
}

export function newRef(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Transfer calldata with the invoice reference appended. */
export function encodeInvoiceTransfer(to: Address, raw: bigint, ref: string): Hex {
  const base = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, raw] })
  return concatHex([base, `0x${MARKER}${ref}`])
}

/** Reads the invoice reference from a transaction's input, if it carries one. */
export function refFromInput(input: Hex): string | undefined {
  const suffix = input.slice(2 + 8 + 64 * 2) // selector + two 32-byte words
  if (suffix.length !== (MARKER.length + 16)) return undefined
  if (!suffix.startsWith(MARKER)) return undefined
  const ref = suffix.slice(MARKER.length)
  return REF_PATTERN.test(ref) ? ref : undefined
}

export function checkoutParams(to: string, invoice: Pick<Invoice, 'amount' | 'ref' | 'memo'>): string {
  const params = new URLSearchParams({ to, amount: invoice.amount, ref: invoice.ref })
  if (invoice.memo) params.set('memo', invoice.memo)
  return params.toString()
}

export function readMemo(value: string | null): string {
  return (value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MEMO_MAX)
}

// ---- local storage (merchant's own browser; keyed by wallet address) ----

const storageKey = (address: string) => `aiflowpay:invoices:${address.toLowerCase()}`

function isInvoice(item: unknown): item is Invoice {
  if (typeof item !== 'object' || item === null) return false
  const candidate = item as Record<string, unknown>
  return (
    typeof candidate.ref === 'string' &&
    REF_PATTERN.test(candidate.ref) &&
    typeof candidate.amount === 'string' &&
    typeof candidate.memo === 'string' &&
    typeof candidate.createdAt === 'number'
  )
}

export function loadInvoices(address: string): Invoice[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(address)) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isInvoice) : []
  } catch {
    return []
  }
}

export function saveInvoices(address: string, invoices: Invoice[]): void {
  try {
    localStorage.setItem(storageKey(address), JSON.stringify(invoices))
  } catch {
    // Storage full or blocked: invoices stay in memory for this session only.
  }
}
