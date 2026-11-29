import type { SwapSymbol } from '@/lib/swapTokens'

/**
 * Rule-based command parser for the payment assistant. It never moves funds:
 * it turns a sentence into a prefilled form that the user still reviews and
 * confirms in the normal screen and in their wallet.
 */

export type Action =
  | { kind: 'send'; to?: string; amount?: string }
  | { kind: 'swap'; from?: SwapSymbol; to?: SwapSymbol; amount?: string }
  | { kind: 'bridge'; from?: string; to?: string; amount?: string }
  | { kind: 'split'; total?: string; recipients: string[] }
  | { kind: 'invoice'; amount?: string; memo?: string }
  | { kind: 'receive'; amount?: string }

export type Intent =
  | Action
  | { kind: 'balance' }
  | { kind: 'history'; filter: 'all' | 'sent' | 'received' }
  | { kind: 'help' }
  | { kind: 'unknown' }

const ADDRESS = /0x[a-fA-F0-9]{40}/g
const TOKEN_WORDS: Record<string, SwapSymbol> = { usdc: 'USDC', eurc: 'EURC', cirbtc: 'CIRBTC', btc: 'CIRBTC' }

function findAmount(text: string): string | undefined {
  const match = text.replace(ADDRESS, ' ').match(/(?:^|[^\w.])\$?(\d+(?:[.,]\d{1,6})?)(?![\w.])/)
  return match ? match[1].replace(',', '.') : undefined
}

function findTokens(text: string): SwapSymbol[] {
  const found: SwapSymbol[] = []
  for (const match of text.toLowerCase().matchAll(/\b(usdc|eurc|cirbtc|btc)\b/g)) {
    const token = TOKEN_WORDS[match[1]]
    if (token && found[found.length - 1] !== token) found.push(token)
  }
  return found
}

export function parseIntent(input: string): Intent {
  const text = input.trim()
  const lower = text.toLowerCase()
  if (!text) return { kind: 'unknown' }

  const addresses = [...new Set(text.match(ADDRESS) ?? [])]
  const amount = findAmount(text)

  if (/\bbridge\b|\bcross[- ]?chain\b/.test(lower)) {
    const from = lower.match(/\bfrom\s+([a-z_ ]+?)\s+to\b/)?.[1]?.trim()
    const to = lower.match(/\b(?:to|onto)\s+([a-z_ ]+?)(?:\s+(?:from|with|using)\b|[.,!?]|$)/)?.[1]?.trim()
    return { kind: 'bridge', amount, from, to }
  }
  if (/\b(swap|convert|exchange|trade)\b/.test(lower)) {
    const tokens = findTokens(text)
    return { kind: 'swap', amount, from: tokens[0], to: tokens[1] }
  }
  if (/\b(split|divide|share)\b/.test(lower) && addresses.length >= 2) {
    return { kind: 'split', total: amount, recipients: addresses }
  }
  if (/\b(invoice|payment link|bill|charge)\b/.test(lower)) {
    const memos = [...text.matchAll(/\bfor\s+(?![\d$])([^.]+?)\s*$/gi)]
    return { kind: 'invoice', amount, memo: memos[memos.length - 1]?.[1]?.trim() }
  }
  if (/\b(balance|how much (do i have|usdc)|my funds)\b/.test(lower)) return { kind: 'balance' }
  const asksQuestion = /^(what|show|list|did|how|when|who|have|view)\b|\?$/.test(lower)
  if (/\b(history|activity|transactions?|recent|received|sent|send|last)\b/.test(lower) && (asksQuestion || !/\b(send|pay)\b/.test(lower))) {
    const filter = /\breceived|incoming|got\b/.test(lower) ? 'received' : /\bsent|send|outgoing|paid\b/.test(lower) ? 'sent' : 'all'
    return { kind: 'history', filter }
  }
  if (/\b(request|receive|get paid|my address|qr)\b/.test(lower)) return { kind: 'receive', amount }
  if (/\b(send|pay|transfer)\b/.test(lower)) return { kind: 'send', to: addresses[0], amount }
  if (/\b(help|what can you do|commands?)\b/.test(lower)) return { kind: 'help' }
  return { kind: 'unknown' }
}

export const SUGGESTIONS = [
  'What is my balance?',
  'Show my recent received payments',
  'Swap 5 USDC to EURC',
  'Bridge 10 USDC to Base',
  'Create an invoice for 25 USDC for design work',
]

export const HELP_TEXT =
  'I can prepare these for you: send USDC to an address, swap USDC, EURC and cirBTC, bridge USDC to another chain, split a payment between wallets, create an invoice, and show your balance or history. I only fill in the form. You always review and confirm.'
