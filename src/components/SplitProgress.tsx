import { AlertTriangle, CheckCircle2, Circle, ExternalLink, Loader2, XCircle } from 'lucide-react'
import { txUrl } from '@/lib/arc'
import { shortAddress } from '@/lib/format'
import { displayUsdc, usdcFromRaw } from '@/lib/usdc'

export type PayoutStatus = 'queued' | 'wallet' | 'pending' | 'done' | 'failed' | 'unknown'

export interface PayoutState {
  status: PayoutStatus
  hash?: `0x${string}`
  message?: string
}

export interface Payout {
  to: `0x${string}`
  raw: bigint
}

const LABEL: Record<PayoutStatus, string> = {
  queued: 'Waiting',
  wallet: 'Confirm in wallet',
  pending: 'Pending',
  done: 'Confirmed',
  failed: 'Not sent',
  unknown: 'Check explorer',
}

function StatusIcon({ status }: { status: PayoutStatus }) {
  if (status === 'done') return <CheckCircle2 className="size-5" style={{ color: 'var(--success)' }} />
  if (status === 'failed') return <XCircle className="size-5" style={{ color: 'var(--danger)' }} />
  if (status === 'unknown') return <AlertTriangle className="size-5" style={{ color: 'var(--warn)' }} />
  if (status === 'queued') return <Circle className="size-5" style={{ color: 'var(--border-strong)' }} />
  return <Loader2 className="size-5 animate-spin" style={{ color: 'var(--accent)' }} />
}

interface Props {
  payouts: Payout[]
  states: PayoutState[]
  running: boolean
  onRetry: () => void
  onContinue: () => void
  onDone: () => void
}

export function SplitProgress({ payouts, states, running, onRetry, onContinue, onDone }: Props) {
  const done = states.filter((s) => s.status === 'done').length
  const failed = states.find((s) => s.status === 'failed')
  const unknown = states.find((s) => s.status === 'unknown')
  const finished = done === payouts.length

  return (
    <div className="card p-6">
      <h2 className="display text-2xl font-bold">
        {finished ? 'Split complete' : running ? 'Sending payouts' : 'Split paused'}
      </h2>
      <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }} role="status" aria-live="polite">
        {done} of {payouts.length} payouts confirmed. Each payout is a separate transfer you approve in your wallet.
      </p>

      <ul className="mt-4 space-y-2.5">
        {payouts.map((payout, i) => {
          const state = states[i] ?? { status: 'queued' }
          return (
            <li key={payout.to} className="inner flex items-center gap-3 p-3.5">
              <StatusIcon status={state.status} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="mono text-xs" title={payout.to}>{shortAddress(payout.to)}</span>
                  <span className="display font-bold tabular-nums">
                    {displayUsdc(usdcFromRaw(payout.raw))} <span className="text-xs font-medium">USDC</span>
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--muted)' }}>
                  <span>{state.message ?? LABEL[state.status]}</span>
                  {state.hash && (
                    <a href={txUrl(state.hash)} target="_blank" rel="noopener noreferrer" className="mono inline-flex items-center gap-1 hover:underline">
                      {shortAddress(state.hash, 8, 6)} <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>

      {unknown && !running && (
        <div className="mt-4">
          <p className="mb-2 text-xs" style={{ color: 'var(--warn)' }}>
            A payout was submitted but its result could not be read. Check it on the explorer. If it went through, continue with the rest. Sending it again would pay twice.
          </p>
          <button type="button" onClick={onContinue} className="btn-primary">I checked it, continue with the rest</button>
        </div>
      )}
      {failed && !running && !unknown && (
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={onRetry} className="btn-primary">Retry remaining payouts</button>
          <button type="button" onClick={onDone} className="btn-ghost">Stop here</button>
        </div>
      )}
      {finished && (
        <button type="button" onClick={onDone} className="btn-primary mt-4">Done</button>
      )}
    </div>
  )
}
