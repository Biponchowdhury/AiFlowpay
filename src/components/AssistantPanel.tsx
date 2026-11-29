import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAccount } from 'wagmi'
import { isAddress } from 'viem'
import { ArrowUp, Bot, ShieldCheck } from 'lucide-react'
import { NETWORK_NAME } from '@/lib/arc'
import { HELP_TEXT, parseIntent, SUGGESTIONS, type Action } from '@/lib/assistant'
import { formatDateTime, groupDigits, shortAddress } from '@/lib/format'
import { displayUsdc, usdcFromRaw } from '@/lib/usdc'
import { useSwapBalances } from '@/hooks/useSwapBalances'
import { useTransfers } from '@/hooks/useTransfers'
import { useUsdcBalance } from '@/hooks/useUsdcBalance'

interface Message {
  id: number
  role: 'user' | 'assistant'
  text: string
  action?: { label: string; action: Action }
}

const GREETING: Message = {
  id: 0,
  role: 'assistant',
  text: `Hi, I'm the AiFlowpay assistant. Tell me what you want to do on ${NETWORK_NAME}, for example "Send 5 USDC to 0x..." or "Bridge 10 USDC to Base". I'll prepare the form, and you review and confirm it yourself.`,
}

let nextId = 1

export function AssistantPanel({ onAction }: { onAction: (action: Action) => void }) {
  const { address } = useAccount()
  const { amount: usdc } = useUsdcBalance()
  const { balances } = useSwapBalances()
  const history = useTransfers(address)
  const [messages, setMessages] = useState<Message[]>([GREETING])
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages.length])

  function reply(text: string): Message {
    const intent = parseIntent(text)
    const say = (body: string, action?: Message['action']): Message => ({ id: nextId++, role: 'assistant', text: body, action })

    switch (intent.kind) {
      case 'balance': {
        const parts = [usdc ? `${displayUsdc(usdc)} USDC` : 'USDC (still loading)']
        const eurc = balances.EURC
        const btc = balances.CIRBTC
        if (eurc?.isPositive()) parts.push(`${groupDigits(eurc.toString())} EURC`)
        if (btc?.isPositive()) parts.push(`${btc.toString()} cirBTC`)
        return say(`You have ${parts.join(', ')} on ${NETWORK_NAME}. USDC is also used to pay network fees.`)
      }
      case 'history': {
        const all = (history.data?.pages ?? []).flatMap((page) => page.transfers)
        const rows = all
          .filter((t) => (intent.filter === 'received' ? t.direction !== 'sent' : intent.filter === 'sent' ? t.direction !== 'received' : true))
          .sort((a, b) => (a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber > b.blockNumber ? -1 : 1))
          .slice(0, 3)
        if (history.isLoading) return say('I am still reading your transactions from Arc Mainnet. Ask again in a moment.')
        if (rows.length === 0) return say('I found no matching transfers in the recent blocks I searched. The Activity tab can search further back.')
        const lines = rows.map((t) => {
          const who = t.direction === 'received' ? `from ${shortAddress(t.from)}` : `to ${shortAddress(t.to)}`
          return `${t.direction === 'received' ? 'Received' : t.direction === 'sent' ? 'Sent' : 'Self transfer of'} ${displayUsdc(usdcFromRaw(t.value))} USDC ${who}, ${formatDateTime(t.timestamp)}`
        })
        return say(`Most recent ${intent.filter === 'all' ? 'transfers' : intent.filter}:\n${lines.join('\n')}`)
      }
      case 'send': {
        if (!intent.to) return say('Who should receive it? Include the full wallet address, for example "Send 5 USDC to 0x...".')
        if (!isAddress(intent.to)) return say('That address does not look valid. Check it and try again.')
        if (!intent.amount) return say(`How much USDC should I send to ${intent.to}?`)
        return say(`Ready: send ${intent.amount} USDC to ${intent.to}. Check the address, then open the form to review the fee and confirm.`, { label: 'Open Send form', action: intent })
      }
      case 'swap': {
        if (!intent.from || !intent.to) return say('Which tokens? I can swap USDC, EURC and cirBTC, for example "Swap 5 USDC to EURC".')
        if (intent.from === intent.to) return say('Those are the same token. Pick two different tokens.')
        return say(`Ready: swap ${intent.amount ?? 'an amount of'} ${intent.from === 'CIRBTC' ? 'cirBTC' : intent.from} to ${intent.to === 'CIRBTC' ? 'cirBTC' : intent.to}. The swap form will show a live quote before you confirm.`, { label: 'Open Swap form', action: intent })
      }
      case 'bridge': {
        if (!intent.to) return say('Which chain should it go to? For example "Bridge 10 USDC to Base".')
        return say(`Ready: bridge ${intent.amount ?? 'USDC'} from ${intent.from ?? 'Arc'} to ${intent.to}. The bridge form checks the route and shows fees first.`, { label: 'Open Bridge form', action: intent })
      }
      case 'split': {
        const note = intent.total ? `${intent.total} USDC` : 'a total'
        return say(`Ready: split ${note} equally between ${intent.recipients.length} wallets. You can change the percentages in the form.`, { label: 'Open Split form', action: intent })
      }
      case 'invoice':
        return say(`Ready: create an invoice${intent.amount ? ` for ${intent.amount} USDC` : ''}${intent.memo ? ` for "${intent.memo}"` : ''}.`, { label: 'Open Merchant form', action: intent })
      case 'receive':
        return say(`Open the Receive page for your QR code and a shareable request${intent.amount ? ` for ${intent.amount} USDC` : ''}.`, { label: 'Open Receive', action: intent })
      case 'help':
        return say(HELP_TEXT)
      default:
        return say(`I did not understand that. ${HELP_TEXT}`)
    }
  }

  function submit(text: string) {
    const trimmed = text.trim()
    if (!trimmed) return
    setMessages((current) => [...current, { id: nextId++, role: 'user', text: trimmed }, reply(trimmed)])
    setDraft('')
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    submit(draft)
  }

  return (
    <div className="card flex flex-col p-5">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-xl" style={{ background: 'var(--accent)' }}>
          <Bot className="size-5 text-white" />
        </span>
        <div>
          <h2 className="display text-lg font-bold leading-tight">Payment assistant</h2>
          <p className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--muted)' }}>
            <ShieldCheck className="size-3.5" /> Prepares forms only. It never sends funds.
          </p>
        </div>
      </div>

      <div className="mt-4 flex max-h-[26rem] min-h-48 flex-col gap-3 overflow-y-auto pr-1" aria-live="polite">
        {messages.map((message) => (
          <div key={message.id} className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className="max-w-[88%] whitespace-pre-line break-words rounded-2xl px-3.5 py-2.5 text-sm"
              style={{
                background: message.role === 'user' ? 'var(--accent)' : 'var(--surface-strong)',
                color: message.role === 'user' ? '#fff' : 'var(--ink)',
                border: message.role === 'user' ? 'none' : '1px solid var(--border)',
              }}
            >
              {message.text}
              {message.action && (
                <button type="button" onClick={() => onAction(message.action!.action)} className="btn-primary mt-3 !min-h-10 !text-sm">
                  {message.action.label}
                </button>
              )}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => submit(suggestion)}
            className="min-h-9 rounded-full border px-3 text-xs font-semibold"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-strong)', color: 'var(--ink-2)' }}
          >
            {suggestion}
          </button>
        ))}
      </div>

      <form onSubmit={onSubmit} className="mt-3 flex items-center gap-2">
        <div className="inner flex-1 px-4 py-2.5">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask me to send, swap, bridge, split..."
            aria-label="Message the payment assistant"
            autoComplete="off"
            className="field text-sm"
          />
        </div>
        <button type="submit" disabled={!draft.trim()} aria-label="Send message" className="flex size-11 shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40" style={{ background: 'var(--accent)' }}>
          <ArrowUp className="size-5" />
        </button>
      </form>
    </div>
  )
}
