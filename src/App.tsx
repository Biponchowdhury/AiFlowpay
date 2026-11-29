import { useState } from 'react'
import { useAccount, useSwitchChain } from 'wagmi'
import { isAddress } from 'viem'
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react'
import { ARC_CHAIN_ID, NETWORK_NAME } from '@/lib/arc'
import { useRpcCheck } from '@/hooks/useRpcCheck'
import { BalanceCard } from '@/components/BalanceCard'
import { ConnectButton, Header } from '@/components/Header'
import { History } from '@/components/History'
import { ReceivePanel } from '@/components/ReceivePanel'
import { SendPanel } from '@/components/SendPanel'

type View = 'home' | 'send' | 'receive'

/** A payment-request link opens Send with the recipient (and amount) pre-filled. */
function readRequest() {
  const params = new URLSearchParams(window.location.search)
  const to = params.get('to')?.trim() ?? ''
  const amount = params.get('amount')?.trim() ?? ''
  return { to: isAddress(to) ? to : '', amount: /^\d*\.?\d{0,6}$/.test(amount) ? amount : '' }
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
            {view === 'home' && (
              <div className="space-y-4">
                <BalanceCard
                  onSend={() => setView('send')}
                  onReceive={() => setView('receive')}
                  actionsDisabled={!!wrongChain || !!rpcMismatch}
                />
                <History title="Transaction history" filter="all" />
              </div>
            )}
            {view === 'send' && !rpcMismatch && (
              <SendPanel
                initialTo={request.to}
                initialAmount={request.amount}
                onBack={() => {
                  setRequest({ to: '', amount: '' })
                  setView('home')
                }}
              />
            )}
            {view === 'receive' && <ReceivePanel onBack={() => setView('home')} />}
          </main>
        )}
      </div>
    </div>
  )
}
