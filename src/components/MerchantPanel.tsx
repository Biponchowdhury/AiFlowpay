import { useEffect, useMemo, useRef, useState } from 'react'
import { useAccount } from 'wagmi'
import { useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { CheckCircle2, Clock, ExternalLink, Loader2, QrCode, RefreshCw, Share2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Amount, AmountError, parseAmount, usdcDecimalsFor } from '@/onchain-money'
import { ARC_CHAIN_ID, NETWORK_NAME, txUrl } from '@/lib/arc'
import { formatDateTime, shortAddress } from '@/lib/format'
import { checkoutParams, MEMO_MAX, type Invoice } from '@/lib/invoice'
import { getShareBase } from '@/lib/share'
import { displayUsdc } from '@/lib/usdc'
import { CopyButton } from '@/components/CopyButton'
import { useInvoices, type InvoicePayment } from '@/hooks/useInvoices'
import { useUsdcBalance } from '@/hooks/useUsdcBalance'

function InvoiceRow({
  invoice,
  payment,
  link,
  onRemove,
}: {
  invoice: Invoice
  payment?: InvoicePayment
  link?: string
  onRemove: () => void
}) {
  const [showQr, setShowQr] = useState(false)
  const paid = !!payment
  const amountText = displayUsdc(Amount.parse(invoice.amount, usdcDecimalsFor(ARC_CHAIN_ID)))

  async function share() {
    if (!link) return
    const text = `Pay ${invoice.amount} USDC${invoice.memo ? ` for ${invoice.memo}` : ''} on ${NETWORK_NAME}`
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'AiFlowpay invoice', text, url: link })
        return
      } catch (error) {
        if ((error as { name?: string }).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${link}`)
      toast.success('Payment link copied')
    } catch {
      toast.error('Could not share. Use Copy link instead.')
    }
  }

  return (
    <li className="inner p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="display text-xl font-bold tabular-nums">
            {amountText} <span className="text-xs font-medium">USDC</span>
          </div>
          <div className="mt-0.5 truncate text-sm" style={{ color: 'var(--ink-2)' }}>
            {invoice.memo || 'No description'}
          </div>
          <div className="mt-0.5 text-xs" style={{ color: 'var(--subtle)' }}>
            Created {formatDateTime(Math.floor(invoice.createdAt / 1000))}
          </div>
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
          style={{
            background: paid ? 'rgba(26,128,71,0.1)' : 'var(--surface-muted)',
            color: paid ? 'var(--success)' : 'var(--muted)',
          }}
        >
          {paid ? <CheckCircle2 className="size-3.5" /> : <Clock className="size-3.5" />}
          {paid ? 'Paid' : 'Awaiting payment'}
        </span>
      </div>

      {payment && (
        <a
          href={txUrl(payment.hash)}
          target="_blank"
          rel="noopener noreferrer"
          className="mono mt-2 inline-flex items-center gap-1 text-xs hover:underline"
          style={{ color: 'var(--muted)' }}
        >
          Paid by {shortAddress(payment.payer)} <ExternalLink className="size-3" />
        </a>
      )}

      <div className="mt-3 grid grid-cols-4 gap-2">
        <CopyButton value={link ?? ''} disabled={!link} className="btn-ghost !px-0" />
        <button type="button" onClick={() => void share()} disabled={!link} className="btn-ghost !px-0" aria-label="Share link">
          <Share2 className="size-4" />
        </button>
        <button type="button" onClick={() => setShowQr((v) => !v)} disabled={!link} className="btn-ghost !px-0" aria-label="Show QR code">
          <QrCode className="size-4" />
        </button>
        <button type="button" onClick={onRemove} className="btn-ghost !px-0" aria-label="Remove invoice" style={{ color: 'var(--danger)' }}>
          <Trash2 className="size-4" />
        </button>
      </div>

      {showQr && link && (
        <div className="mx-auto mt-3 w-fit rounded-2xl bg-white p-3" style={{ border: '1px solid var(--border)' }}>
          <QRCodeSVG value={link} size={168} level="M" fgColor="#122d45" />
        </div>
      )}
    </li>
  )
}

export function MerchantPanel({ initial }: { initial?: { amount?: string; memo?: string } }) {
  const { address } = useAccount()
  const queryClient = useQueryClient()
  const { invoices, create, remove, paid, checking, historyError, scannedFromTimestamp } = useInvoices()
  const { amount: balance } = useUsdcBalance()
  const [amountText, setAmountText] = useState(initial?.amount ?? '')
  const [memo, setMemo] = useState(initial?.memo?.slice(0, MEMO_MAX) ?? '')
  const [shareBase, setShareBase] = useState<string>()

  useEffect(() => {
    let active = true
    void getShareBase().then((base) => {
      if (active) setShareBase(base)
    })
    return () => {
      active = false
    }
  }, [])

  // A balance change means a payment may have landed: re-read the transfers.
  const balanceKey = balance?.raw.toString()
  const lastKey = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (balanceKey === undefined) return
    if (lastKey.current !== undefined && lastKey.current !== balanceKey) {
      void queryClient.invalidateQueries({ queryKey: ['usdc-transfers'] })
    }
    lastKey.current = balanceKey
  }, [balanceKey, queryClient])

  const parsed = useMemo(() => {
    if (!amountText.trim()) return {}
    try {
      const value = parseAmount(ARC_CHAIN_ID, amountText)
      return value.isPositive() ? { value } : { error: 'Enter an amount greater than 0.' }
    } catch (error) {
      return {
        error:
          error instanceof AmountError && error.code === 'TOO_MANY_FRACTION_DIGITS'
            ? 'USDC supports up to 6 decimal places.'
            : 'Enter a valid amount.',
      }
    }
  }, [amountText])

  if (!address) return null

  const paidTotal = invoices.reduce<Amount>(
    (sum, invoice) => (paid[invoice.ref] ? sum.add(Amount.parse(invoice.amount, sum.decimals)) : sum),
    Amount.zero(usdcDecimalsFor(ARC_CHAIN_ID)),
  )
  const paidCount = invoices.filter((invoice) => paid[invoice.ref]).length

  function submit() {
    if (!parsed.value) return
    create(parsed.value.toString(), memo.trim().slice(0, MEMO_MAX))
    setAmountText('')
    setMemo('')
    toast.success('Payment link created')
  }

  return (
    <div className="space-y-4">
      <section className="card p-6">
        <h2 className="display text-2xl font-bold">Merchant gateway</h2>
        <p className="mt-1 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
          Create a payment link for a fixed USDC amount. Customers pay straight to your wallet on {NETWORK_NAME}. AiFlowpay never holds your funds and charges no fee.
        </p>

        <div className="inner mt-5 px-4 py-3" style={parsed.error ? { borderColor: 'var(--danger)' } : undefined}>
          <input
            inputMode="decimal"
            aria-label="Invoice amount in USDC"
            value={amountText}
            onChange={(event) => {
              const next = event.target.value.replace(/,/g, '.')
              if (/^\d*\.?\d*$/.test(next)) setAmountText(next)
            }}
            placeholder="0.00"
            autoComplete="off"
            className="field display text-4xl font-bold tabular-nums"
          />
          <div className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>USDC</div>
        </div>
        {parsed.error && <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{parsed.error}</p>}

        <div className="inner mt-3 px-4 py-3">
          <input
            aria-label="What is this payment for"
            value={memo}
            maxLength={MEMO_MAX}
            onChange={(event) => setMemo(event.target.value)}
            placeholder="What is it for? (optional)"
            className="field text-sm"
          />
        </div>

        <button type="button" onClick={submit} disabled={!parsed.value} className="btn-primary mt-4">
          Create payment link
        </button>
        <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
          Invoices are saved in this browser only. Anyone with a link can pay it, and the amount and your address are visible in the link.
        </p>
      </section>

      {invoices.length > 0 && (
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="display text-lg font-bold">Invoices</h3>
            <button
              type="button"
              onClick={() => void queryClient.invalidateQueries({ queryKey: ['usdc-transfers'] })}
              disabled={checking}
              className="flex size-9 items-center justify-center rounded-full disabled:opacity-40"
              style={{ color: 'var(--subtle)' }}
              aria-label="Check for payments"
            >
              {checking ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            </button>
          </div>

          <div className="inner mb-3 flex items-center justify-between p-3.5 text-sm">
            <span style={{ color: 'var(--muted)' }}>
              Paid invoices ({paidCount} of {invoices.length})
            </span>
            <span className="font-semibold tabular-nums">{displayUsdc(paidTotal)} USDC</span>
          </div>

          <ul className="space-y-3">
            {invoices.map((invoice) => (
              <InvoiceRow
                key={invoice.ref}
                invoice={invoice}
                payment={paid[invoice.ref]}
                link={shareBase ? `${shareBase}/?${checkoutParams(address, invoice)}` : undefined}
                onRemove={() => remove(invoice.ref)}
              />
            ))}
          </ul>

          <p className="mt-3 text-xs" style={{ color: historyError ? 'var(--danger)' : 'var(--subtle)' }}>
            {historyError
              ? 'Could not check Arc Mainnet for payments. Tap refresh to retry.'
              : scannedFromTimestamp
                ? `Payments are matched from onchain transfers since ${formatDateTime(scannedFromTimestamp)}. Use Search older on the Activity page for older invoices.`
                : 'Checking Arc Mainnet for payments...'}
          </p>
        </section>
      )}
    </div>
  )
}
