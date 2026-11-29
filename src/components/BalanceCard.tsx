import { ArrowDownLeft, ArrowUpRight, RefreshCw } from 'lucide-react'
import { TokenUSDC } from '@web3icons/react'
import { NETWORK_NAME } from '@/lib/arc'
import { displayUsdc } from '@/lib/usdc'
import { useUsdcBalance } from '@/hooks/useUsdcBalance'

interface Props {
  onSend: () => void
  onReceive: () => void
  actionsDisabled: boolean
}

export function BalanceCard({ onSend, onReceive, actionsDisabled }: Props) {
  const { amount, isLoading, isError, refetch } = useUsdcBalance()

  return (
    <section className="card p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TokenUSDC variant="branded" size={20} />
          <span className="label">USDC balance</span>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          className="flex size-9 items-center justify-center rounded-full"
          style={{ color: 'var(--subtle)' }}
          aria-label="Refresh balance"
        >
          <RefreshCw className="size-4" />
        </button>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="display text-5xl font-bold tabular-nums" style={{ color: 'var(--ink)' }}>
          {amount ? displayUsdc(amount) : isLoading ? '...' : '--'}
        </span>
        <span className="text-lg font-medium" style={{ color: 'var(--subtle)' }}>
          USDC
        </span>
      </div>
      <p className="mt-2 text-xs" style={{ color: isError ? 'var(--danger)' : 'var(--muted)' }}>
        {isError
          ? 'Could not load your balance. Tap refresh to retry.'
          : `${NETWORK_NAME}. Network fees are paid in USDC from this same balance.`}
      </p>

      <div className="mt-6 grid grid-cols-2 gap-3">
        <button type="button" onClick={onSend} disabled={actionsDisabled} className="btn-primary">
          <ArrowUpRight className="size-4" /> Send
        </button>
        <button type="button" onClick={onReceive} disabled={actionsDisabled} className="btn-ghost !min-h-12">
          <ArrowDownLeft className="size-4" /> Receive
        </button>
      </div>
    </section>
  )
}
