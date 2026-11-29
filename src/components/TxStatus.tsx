import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, XCircle } from 'lucide-react'
import { txUrl } from '@/lib/arc'
import { CopyButton } from '@/components/CopyButton'

export type TxState = 'wallet' | 'pending' | 'success' | 'failed' | 'unknown'

interface Props {
  state: TxState
  hash?: string
  message?: string
  amountText: string
  recipient: string
  onDone: () => void
  onRetry: () => void
}

const copy: Record<TxState, { title: string; body: string }> = {
  wallet: { title: 'Confirm in your wallet', body: 'Approve the transfer in your wallet to continue. Nothing is sent until you approve.' },
  pending: { title: 'Transaction pending', body: 'Your transfer was submitted and is waiting for confirmation on Arc Mainnet.' },
  success: { title: 'USDC sent', body: 'Your transfer is confirmed on Arc Mainnet.' },
  failed: { title: 'Transaction failed', body: 'The transfer did not go through. No USDC was sent.' },
  unknown: { title: 'Status unknown', body: 'The transaction was submitted, but we could not read its result. Check the explorer before trying again.' },
}

export function TxStatus({ state, hash, message, amountText, recipient, onDone, onRetry }: Props) {
  const { title, body } = copy[state]
  const busy = state === 'wallet' || state === 'pending'

  return (
    <div className="card p-6 text-center" role="status" aria-live="polite">
      <div
        className="mx-auto flex size-16 items-center justify-center rounded-full"
        style={{
          background:
            state === 'success' ? 'rgba(26,128,71,0.1)' : state === 'failed' ? 'rgba(186,43,76,0.1)' : 'var(--surface-muted)',
        }}
      >
        {busy && <Loader2 className="size-7 animate-spin" style={{ color: 'var(--accent)' }} />}
        {state === 'success' && <CheckCircle2 className="size-8" style={{ color: 'var(--success)' }} />}
        {state === 'failed' && <XCircle className="size-8" style={{ color: 'var(--danger)' }} />}
        {state === 'unknown' && <AlertTriangle className="size-8" style={{ color: 'var(--warn)' }} />}
      </div>

      <h2 className="display mt-4 text-2xl font-bold">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-xs text-sm" style={{ color: 'var(--muted)' }}>
        {message ?? body}
      </p>

      <div className="inner mt-5 space-y-2 p-4 text-left text-sm">
        <div className="flex justify-between gap-3">
          <span style={{ color: 'var(--muted)' }}>Amount</span>
          <span className="font-semibold tabular-nums">{amountText} USDC</span>
        </div>
        <div className="flex justify-between gap-3">
          <span style={{ color: 'var(--muted)' }}>To</span>
          <span className="mono break-all text-right text-xs">{recipient}</span>
        </div>
        {hash && (
          <div className="flex justify-between gap-3">
            <span style={{ color: 'var(--muted)' }}>Transaction hash</span>
            <span className="mono break-all text-right text-xs">{hash}</span>
          </div>
        )}
      </div>

      {hash && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <CopyButton value={hash} label="Copy hash" />
          <a href={txUrl(hash)} target="_blank" rel="noopener noreferrer" className="btn-ghost">
            Explorer <ExternalLink className="size-3.5" />
          </a>
        </div>
      )}

      {(state === 'success' || state === 'unknown') && (
        <button type="button" onClick={onDone} className="btn-primary mt-4">
          Done
        </button>
      )}
      {state === 'failed' && (
        <button type="button" onClick={onRetry} className="btn-primary mt-4">
          Go back and try again
        </button>
      )}
    </div>
  )
}
