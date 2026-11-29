import { useEffect, useMemo, useState } from 'react'
import { useAccount } from 'wagmi'
import { QRCodeSVG } from 'qrcode.react'
import { TokenUSDC } from '@web3icons/react'
import { ArrowLeft, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { parseAmount } from '@/onchain-money'
import { ARC_CHAIN_ID, NETWORK_NAME } from '@/lib/arc'
import { getShareBase } from '@/lib/share'
import { CopyButton } from '@/components/CopyButton'
import { History } from '@/components/History'

export function ReceivePanel({ onBack, initialAmount = '' }: { onBack: () => void; initialAmount?: string }) {
  const { address } = useAccount()
  const [amountText, setAmountText] = useState(initialAmount)
  const [shareBase, setShareBase] = useState<string>()

  // Resolve the shareable base once, so Copy and Share work inside a click.
  useEffect(() => {
    let active = true
    void getShareBase().then((base) => {
      if (active) setShareBase(base)
    })
    return () => {
      active = false
    }
  }, [])

  const requested = useMemo(() => {
    if (!amountText.trim()) return { text: '' }
    try {
      const parsed = parseAmount(ARC_CHAIN_ID, amountText)
      return parsed.isPositive() ? { text: parsed.toString() } : { text: '', error: 'Enter an amount greater than 0.' }
    } catch {
      return { text: '', error: 'USDC supports up to 6 decimal places.' }
    }
  }, [amountText])

  if (!address) return null

  const params = new URLSearchParams({ to: address })
  if (requested.text) params.set('amount', requested.text)
  const requestLink = shareBase ? `${shareBase}/?${params.toString()}` : undefined

  const message = requested.text
    ? `Please send ${requested.text} USDC on ${NETWORK_NAME} to ${address}`
    : `Send USDC on ${NETWORK_NAME} to ${address}`
  const shareText = requestLink ? `${message}\n${requestLink}` : message

  async function share() {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'AiFlowpay payment request', text: shareText })
        return
      } catch (error) {
        if ((error as { name?: string }).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(shareText)
      toast.success('Payment request copied')
    } catch {
      toast.error('Could not share. Copy the address instead.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="card p-6">
        <button type="button" onClick={onBack} className="mb-4 flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
          <ArrowLeft className="size-4" /> Back
        </button>
        <h2 className="display text-2xl font-bold">Receive USDC</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
          Share your address to get paid in USDC on {NETWORK_NAME}.
        </p>

        <div className="mx-auto mt-5 w-fit rounded-2xl bg-white p-4" style={{ border: '1px solid var(--border)' }}>
          <QRCodeSVG value={address} size={192} level="M" fgColor="#122d45" />
        </div>

        <div className="mt-5 flex items-center justify-center gap-4 text-xs font-semibold" style={{ color: 'var(--ink-2)' }}>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: 'var(--success)' }} />
            {NETWORK_NAME}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <TokenUSDC variant="branded" size={16} /> USDC only
          </span>
        </div>

        <div className="inner mt-4 p-4">
          <div className="label mb-1.5">Your wallet address</div>
          <div className="mono break-all text-xs" style={{ color: 'var(--ink-2)' }}>{address}</div>
        </div>
        <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
          Only send USDC on {NETWORK_NAME} to this address. Other networks or tokens may be lost.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <CopyButton value={address} label="Copy address" />
          <button type="button" onClick={() => void share()} className="btn-ghost">
            <Share2 className="size-4" /> Share
          </button>
        </div>
      </div>

      <div className="card p-6">
        <h3 className="display text-lg font-bold">Request a specific amount</h3>
        <div className="inner mt-3 px-4 py-3">
          <input
            inputMode="decimal"
            aria-label="Requested USDC amount"
            value={amountText}
            onChange={(event) => {
              const next = event.target.value.replace(/,/g, '.')
              if (/^\d*\.?\d*$/.test(next)) setAmountText(next)
            }}
            placeholder="0.00"
            className="field display text-3xl font-bold tabular-nums"
          />
          <div className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>USDC (optional)</div>
        </div>
        {requested.error && <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{requested.error}</p>}

        {requested.text && (
          <div className="mt-4">
            <div className="inner p-3 text-xs" style={{ color: 'var(--ink-2)' }}>
              <p className="text-pretty">{message}</p>
              {requestLink && <p className="mono mt-2 break-all" style={{ color: 'var(--muted)' }}>{requestLink}</p>}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <CopyButton value={requestLink ?? message} label="Copy link" disabled={!requestLink} />
              <button type="button" onClick={() => void share()} disabled={!requestLink} className="btn-ghost">
                <Share2 className="size-4" /> Share request
              </button>
            </div>
            <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
              The link opens AiFlowpay with a transfer to you already filled in. The payer still reviews and confirms in their own wallet.
            </p>
          </div>
        )}
      </div>

      <History title="Incoming USDC" filter="received" />
    </div>
  )
}
