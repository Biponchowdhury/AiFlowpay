import { lazy, Suspense, useState } from 'react'
import { useAccount, useSwitchChain } from 'wagmi'
import { isAddress } from 'viem'
import { Activity, AlertTriangle, ArrowDownLeft, ArrowUpRight, Home, Loader2, ShieldCheck, Store, Users, ArrowLeftRight, Waypoints, Bot } from 'lucide-react'
import { ARC_CHAIN_ID, NETWORK_NAME } from '@/lib/arc'
import { readMemo, REF_PATTERN } from '@/lib/invoice'
import { useRpcCheck } from '@/hooks/useRpcCheck'
import { BalanceCard } from '@/components/BalanceCard'
import { ConnectButton, Header } from '@/components/Header'
import { History, type HistoryFilter } from '@/components/History'
import { AssistantPanel } from '@/components/AssistantPanel'
import type { Action } from '@/lib/assistant'
import { MerchantPanel } from '@/components/MerchantPanel'
import { ReceivePanel } from '@/components/ReceivePanel'
import { SplitPanel } from '@/components/SplitPanel'

const SwapPanel = lazy(() => import('@/components/SwapPanel'))
const BridgePanel = lazy(() => import('@/components/BridgePanel'))
import { SendPanel } from '@/components/SendPanel'

type View = 'home' | 'send' | 'receive' | 'activity' | 'merchant' | 'split' | 'swap' | 'bridge' | 'assistant'

/** A payment-request link opens Send with the recipient (and amount) pre-filled. */
function readRequest(): { to: string; amount: string; checkout?: { ref: string; memo: string } } {
  const params = new URLSearchParams(window.location.search)
  const to = params.get('to')?.trim() ?? ''
  const amount = params.get('amount')?.trim() ?? ''
  const validTo = isAddress(to) ? to : ''
  const validAmount = /^\d*\.?\d{0,6}$/.test(amount) ? amount : ''
  const ref = params.get('ref')?.trim().toLowerCase() ?? ''
  // A merchant invoice needs a recipient, a positive amount and a valid reference.
  const isInvoice = !!validTo && Number(validAmount) > 0 && REF_PATTERN.test(ref)
  return {
    to: validTo,
    amount: validAmount,
    checkout: isInvoice ? { ref, memo: readMemo(params.get('memo')) } : undefined,
  }
}

function NetworkBanner() {
  const { switchChain, isPending, error } = useSwitchChain()
  return (
    <div className="mb-4 rounded-2xl p-4" style={{ background: 'rgba(163,95,0,0.1)', border: '1px solid rgba(163,95,0,0.25)' }}>
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" style={{ color: 'var(--warn)' }} />
        <div className="flex-1">
          <p className="text-sm font-semibold" style={{ color: 'var(--warn)' }}>Your wallet is on the wrong network</p>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--ink-2)' }}>
            AiFlowpay works on {NETWORK_NAME} only. Switch networks to see your balance and send USDC.
          </p>
          {error && <p className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>Switch failed. Approve the request in your wallet or add the network manually.</p>}
          <button type="button" onClick={() => switchChain({ chainId: ARC_CHAIN_ID })} disabled={isPending} className="btn-primary mt-3 !min-h-10 !w-auto">
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Switch to {NETWORK_NAME}
          </button>
        </div>
      </div>
    </div>
  )
}

const TABS: Array<{ id: View; label: string; Icon: typeof Home }> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'assistant', label: 'Assistant', Icon: Bot },
  { id: 'send', label: 'Send', Icon: ArrowUpRight },
  { id: 'receive', label: 'Receive', Icon: ArrowDownLeft },
  { id: 'activity', label: 'Activity', Icon: Activity },
  { id: 'merchant', label: 'Merchant', Icon: Store },
  { id: 'split', label: 'Split', Icon: Users },
  { id: 'swap', label: 'Swap', Icon: ArrowLeftRight },
  { id: 'bridge', label: 'Bridge', Icon: Waypoints },
]

function TabBar({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <nav className="mb-4 flex gap-0.5 overflow-x-auto rounded-2xl p-1" style={{ background: 'var(--surface-muted)' }} aria-label="Main">
      {TABS.map(({ id, label, Icon }) => {
        const active = view === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-current={active ? 'page' : undefined}
            className="flex min-h-12 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors sm:min-h-11 sm:flex-row sm:gap-1.5 sm:text-sm"
            style={{
              background: active ? 'var(--surface-strong)' : 'transparent',
              color: active ? 'var(--ink)' : 'var(--muted)',
              boxShadow: active ? '0 1px 3px rgba(18,45,69,0.1)' : 'none',
            }}
          >
            <Icon className="size-4" />
            {label}
          </button>
        )
      })}
    </nav>
  )
}

const VIEW_FOR_ACTION: Record<Action['kind'], View> = {
  send: 'send',
  swap: 'swap',
  bridge: 'bridge',
  split: 'split',
  invoice: 'merchant',
  receive: 'receive',
}

const FILTERS: Array<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'sent', label: 'Sent' },
  { id: 'received', label: 'Received' },
]

function ActivityView() {
  const [filter, setFilter] = useState<HistoryFilter>('all')
  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="tablist" aria-label="Filter activity">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className="min-h-10 rounded-full px-4 text-sm font-semibold"
            style={{
              background: filter === id ? 'var(--accent)' : 'var(--surface-strong)',
              color: filter === id ? '#fff' : 'var(--ink-2)',
              border: '1px solid var(--border)',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <History title="Activity" filter={filter} />
    </div>
  )
}

function Welcome() {
  return (
    <section className="card p-8 text-center">
      <h1 className="display text-balance text-4xl font-bold">Send and receive USDC on {NETWORK_NAME}</h1>
      <p className="mx-auto mt-3 max-w-sm text-pretty text-sm" style={{ color: 'var(--muted)' }}>
        Connect MetaMask or another EVM wallet. Every transfer is confirmed in your own wallet.
      </p>
      <div className="mx-auto mt-6 max-w-xs">
        <ConnectButton />
      </div>
      <p className="mt-5 inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--subtle)' }}>
        <ShieldCheck className="size-4" /> AiFlowpay never asks for your private key or seed phrase.
      </p>
    </section>
  )
}

export default function App() {
  const { isConnected, isConnecting, isReconnecting, chainId } = useAccount()
  const rpc = useRpcCheck()
  const [request, setRequest] = useState(readRequest)
  const [prefill, setPrefill] = useState<{ nonce: number; action?: Action }>({ nonce: 0 })
  const act = prefill.action
  const [view, setView] = useState<View>(request.to ? 'send' : 'home')
  const wrongChain = isConnected && chainId !== ARC_CHAIN_ID

  const rpcMismatch = rpc.data && !rpc.data.ok

  return (
    <div className="min-h-dvh">
      <div className="mx-auto max-w-md px-4 pb-24">
        <Header onHome={() => setView('home')} />

        {rpcMismatch && (
          <div className="mb-4 rounded-2xl p-4 text-sm" style={{ background: 'rgba(186,43,76,0.08)', color: 'var(--danger)' }}>
            The configured RPC does not report Arc Mainnet (chain ID {ARC_CHAIN_ID}). Sending is disabled until it is fixed.
          </div>
        )}

        {isConnecting || isReconnecting ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm" style={{ color: 'var(--muted)' }}>
            <Loader2 className="size-4 animate-spin" /> Connecting wallet...
          </div>
        ) : !isConnected ? (
          <Welcome />
        ) : (
          <main>
            {wrongChain && <NetworkBanner />}
            <TabBar view={view} onChange={setView} />
            {view === 'home' && (
              <div className="space-y-4">
                <BalanceCard
                  onSend={() => setView('send')}
                  onReceive={() => setView('receive')}
                  actionsDisabled={!!wrongChain || !!rpcMismatch}
                />
                <History title="Recent activity" filter="all" limit={5} onViewAll={() => setView('activity')} />
              </div>
            )}
            {view === 'assistant' && (
              <AssistantPanel
                onAction={(action) => {
                  setPrefill((current) => ({ nonce: current.nonce + 1, action }))
                  setView(VIEW_FOR_ACTION[action.kind])
                }}
              />
            )}
            {view === 'send' && !rpcMismatch && (
              <SendPanel
                key={prefill.nonce}
                initialTo={act?.kind === 'send' ? (act.to ?? '') : request.to}
                initialAmount={act?.kind === 'send' ? (act.amount ?? '') : request.amount}
                checkout={act?.kind === 'send' ? undefined : request.checkout}
                onBack={() => {
                  setRequest({ to: '', amount: '', checkout: undefined })
                  setView('home')
                }}
              />
            )}
            {view === 'receive' && <ReceivePanel key={prefill.nonce} initialAmount={act?.kind === 'receive' ? (act.amount ?? '') : ''} onBack={() => setView('home')} />}
            {view === 'activity' && <ActivityView />}
            {view === 'merchant' && <MerchantPanel key={prefill.nonce} initial={act?.kind === 'invoice' ? act : undefined} />}
            {view === 'split' && !rpcMismatch && <SplitPanel key={prefill.nonce} initial={act?.kind === 'split' ? act : undefined} />}
            {view === 'swap' && !rpcMismatch && (
              <Suspense
                fallback={
                  <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: 'var(--muted)' }}>
                    <Loader2 className="size-4 animate-spin" /> Loading swap...
                  </div>
                }
              >
                <SwapPanel key={prefill.nonce} initial={act?.kind === 'swap' ? act : undefined} />
              </Suspense>
            )}
            {view === 'bridge' && !rpcMismatch && (
              <Suspense
                fallback={
                  <div className="flex items-center justify-center gap-2 py-16 text-sm" style={{ color: 'var(--muted)' }}>
                    <Loader2 className="size-4 animate-spin" /> Loading bridge...
                  </div>
                }
              >
                <BridgePanel key={prefill.nonce} initial={act?.kind === 'bridge' ? act : undefined} />
              </Suspense>
            )}
          </main>
        )}
      </div>
    </div>
  )
}
