import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { useAccount, useDisconnect } from 'wagmi'
import { ChevronDown, ExternalLink, LogOut, Wallet, Waves } from 'lucide-react'
import { ARC_CHAIN_ID, NETWORK_NAME, addressUrl } from '@/lib/arc'
import { shortAddress } from '@/lib/format'
import { CopyButton } from '@/components/CopyButton'

export function Brand({ onClick }: { onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-2.5" aria-label="AiFlowpay home">
      <span className="flex size-9 items-center justify-center rounded-xl" style={{ background: 'var(--accent)' }}>
        <Waves className="size-5 text-white" />
      </span>
      <span className="display text-xl font-bold" style={{ color: 'var(--ink)' }}>
        AiFlowpay
      </span>
    </button>
  )
}

export function ConnectButton({ className = 'btn-primary' }: { className?: string }) {
  return (
    <ConnectKitButton.Custom>
      {({ show, isConnecting }) => (
        <button type="button" onClick={show} disabled={isConnecting} className={className}>
          <Wallet className="size-4" />
          {isConnecting ? 'Connecting...' : 'Connect Wallet'}
        </button>
      )}
    </ConnectKitButton.Custom>
  )
}

function WalletMenu() {
  const { address } = useAccount()
  const { disconnect } = useDisconnect()
  const [open, setOpen] = useState(false)
  if (!address) return null

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="btn-ghost mono !min-h-10 !px-3 text-xs"
        aria-expanded={open}
      >
        <span className="size-2 rounded-full" style={{ background: 'var(--success)' }} />
        {shortAddress(address)}
        <ChevronDown className="size-3.5" />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="card absolute right-0 z-40 mt-2 w-72 p-4" style={{ background: 'var(--surface-strong)' }}>
            <div className="label mb-1.5">Connected wallet</div>
            <div className="mono break-all text-xs" style={{ color: 'var(--ink-2)' }}>
              {address}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <CopyButton value={address} label="Copy" />
              <a href={addressUrl(address)} target="_blank" rel="noopener noreferrer" className="btn-ghost">
                Explorer <ExternalLink className="size-3.5" />
              </a>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                disconnect()
              }}
              className="btn-ghost mt-2 w-full"
              style={{ color: 'var(--danger)' }}
            >
              <LogOut className="size-4" /> Disconnect
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function Header({ onHome }: { onHome: () => void }) {
  const { isConnected, chainId } = useAccount()
  const onArc = chainId === ARC_CHAIN_ID

  return (
    <header className="flex items-center justify-between gap-3 py-4">
      <Brand onClick={onHome} />
      <div className="flex items-center gap-2">
        {isConnected && (
          <span
            className="hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold sm:inline-flex"
            style={{
              background: onArc ? 'rgba(26,128,71,0.1)' : 'rgba(163,95,0,0.12)',
              color: onArc ? 'var(--success)' : 'var(--warn)',
            }}
          >
            <span className="size-1.5 rounded-full" style={{ background: 'currentColor' }} />
            {onArc ? NETWORK_NAME : 'Wrong network'}
          </span>
        )}
        {isConnected ? <WalletMenu /> : <ConnectButton className="btn-ghost !min-h-10" />}
      </div>
    </header>
  )
}
