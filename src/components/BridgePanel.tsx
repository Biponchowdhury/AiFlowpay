import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useSwitchChain } from 'wagmi'
import { createPublicClient, erc20Abi, http } from 'viem'
import type { BridgeParams, BridgeResult } from '@circle-fin/app-kit'
import { ArrowDownUp, CheckCircle2, Circle, ExternalLink, Loader2, ShieldAlert, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Amount } from '@/onchain-money'
import { ARC_CHAIN_ID, RPC_URL } from '@/lib/arc'
import { describeBridgeError, getBridgeAdapter, loadBridgeChains, type BridgeChain } from '@/lib/bridgeKit'
import { groupDigits, shortAddress } from '@/lib/format'
import { getKit } from '@/lib/swapKit'

type ChainId = BridgeParams['from']['chain']
type Phase = 'form' | 'running' | 'done'

const USDC_DECIMALS = 6
const STEP_LABELS: Record<string, string> = {
  'bridge.approve': 'Approve USDC',
  'bridge.burn': 'Burn on source chain',
  'bridge.fetchAttestation': 'Circle attestation',
  'bridge.mint': 'Mint on destination',
  'bridge.forward': 'Mint on destination',
}
const ORDER = ['bridge.approve', 'bridge.burn', 'bridge.fetchAttestation', 'bridge.mint']

const parseSafe = (value: string): Amount | undefined => {
  try {
    const parsed = Amount.parse(value, USDC_DECIMALS)
    return parsed.isPositive() ? parsed : undefined
  } catch {
    return undefined
  }
}

function ChainSelect({ chains, value, onChange, label }: { chains: BridgeChain[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="min-h-11 w-full rounded-xl border px-3 text-sm font-semibold"
      style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)', color: 'var(--ink)' }}
    >
      {chains.map((chain) => (
        <option key={chain.id} value={chain.id}>{chain.name}</option>
      ))}
    </select>
  )
}

export interface BridgePrefill {
  from?: string
  to?: string
  amount?: string
}

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const resolveChain = (chains: BridgeChain[], name?: string) =>
  name ? chains.find((c) => normalize(c.id) === normalize(name) || normalize(c.name) === normalize(name))?.id : undefined

export default function BridgePanel({ initial }: { initial?: BridgePrefill }) {
  const { address, chainId, connector } = useAccount()
  const { switchChain, isPending: switching } = useSwitchChain()
  const queryClient = useQueryClient()

  const chainsQuery = useQuery({ queryKey: ['bridge-chains'], queryFn: loadBridgeChains, staleTime: Infinity })
  const chains = useMemo(() => chainsQuery.data ?? [], [chainsQuery.data])

  const [fromPick, setFromId] = useState<string>()
  const [toPick, setToId] = useState<string>()
  const [amountText, setAmountText] = useState(initial?.amount ?? '')
  const [settled, setSettled] = useState(initial?.amount ?? '')
  const [phase, setPhase] = useState<Phase>('form')
  const [progress, setProgress] = useState<string[]>([])
  const [result, setResult] = useState<BridgeResult>()
  const [error, setError] = useState<string>()
  const [retrying, setRetrying] = useState(false)
  const lock = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(amountText), 600)
    return () => clearTimeout(timer)
  }, [amountText])

  const fromId = fromPick ?? resolveChain(chains, initial?.from) ?? 'Arc'
  const requestedTo = toPick ?? resolveChain(chains, initial?.to) ?? 'Base'
  const toId = requestedTo === fromId ? (fromId === 'Arc' ? 'Base' : 'Arc') : requestedTo
  const from = chains.find((c) => c.id === fromId)
  const to = chains.find((c) => c.id === toId)
  const amount = parseSafe(amountText)
  const inputSettled = settled === amountText

  const balance = useQuery({
    queryKey: ['bridge-balance', fromId, address],
    enabled: !!from && !!address,
    refetchInterval: 20_000,
    queryFn: async () => {
      if (!from || !address) throw new Error('missing')
      const client = createPublicClient({ chain: from.viem, transport: http(from.id === 'Arc' ? RPC_URL : from.rpcUrl) })
      const raw = await client.readContract({ address: from.usdc, abi: erc20Abi, functionName: 'balanceOf', args: [address] })
      return Amount.fromRaw(raw, USDC_DECIMALS)
    },
  })
  const bal = balance.data
  const insufficient = !!(amount && bal && amount.gt(bal))

  const estimate = useQuery({
    queryKey: ['bridge-estimate', address, fromId, toId, settled],
    enabled: !!connector && !!address && !!from && !!to && fromId !== toId && !!parseSafe(settled) && inputSettled && !insufficient && phase === 'form',
    staleTime: 20_000,
    retry: false,
    queryFn: async () => {
      if (!connector || !address) throw new Error('Wallet not connected')
      const [kit, adapter] = await Promise.all([getKit(), getBridgeAdapter(connector, chains)])
      return kit.estimateBridge({
        from: { adapter, chain: fromId as ChainId },
        to: { recipientAddress: address, chain: toId as ChainId, useForwarder: true },
        amount: settled,
      })
    },
  })
  const quote = estimate.data
  const sourceGas = useMemo(() => {
    const entries = (quote?.gasFees ?? []).filter((g) => g.fees?.fee)
    if (entries.length === 0) return undefined
    const total = entries.reduce((sum, g) => sum + Number(g.fees?.fee ?? 0), 0)
    return { total, token: entries[0].token }
  }, [quote])

  const ready = !!quote && !estimate.isFetching && inputSettled && !!amount && !insufficient && phase === 'form'
  const big = !!amount && amount.gt(Amount.parse('100', USDC_DECIMALS))

  function pickFrom(id: string) {
    if (id === toId) setToId(fromId)
    setFromId(id)
  }
  function pickTo(id: string) {
    if (id === fromId) setFromId(toId)
    setToId(id)
  }

  async function bridge() {
    if (lock.current || !ready || !connector || !address || !from) return
    lock.current = true
    setError(undefined)
    setResult(undefined)
    setProgress([])
    setPhase('running')
    const kit = await getKit()
    const handler = (payload: unknown) => {
      const method = (payload as { method?: unknown }).method
      if (typeof method === 'string' && method in STEP_LABELS) {
        setProgress((current) => (current.includes(method) ? current : [...current, method]))
      }
    }
    kit.on('*', handler)
    try {
      const adapter = await getBridgeAdapter(connector, chains, from)
      const bridged = await kit.bridge({
        from: { adapter, chain: fromId as ChainId },
        to: { recipientAddress: address, chain: toId as ChainId, useForwarder: true },
        amount: settled,
      })
      setResult(bridged)
      setPhase('done')
      if (bridged.state === 'success') toast.success('Bridge complete')
    } catch (bridgeError) {
      const info = describeBridgeError(bridgeError)
      if (info.rejected) toast(info.message)
      else setError(info.message)
      setPhase('form')
    } finally {
      kit.off('*', handler)
      lock.current = false
      void queryClient.invalidateQueries({ queryKey: ['bridge-balance'] })
      void queryClient.invalidateQueries({ queryKey: ['usdc-transfers'] })
    }
  }

  async function retry() {
    if (lock.current || !result || !connector) return
    lock.current = true
    setRetrying(true)
    try {
      const [kit, adapter] = await Promise.all([getKit(), getBridgeAdapter(connector, chains)])
      const resumed = await kit.retryBridge(result, { from: adapter, to: adapter })
      setResult(resumed)
      if (resumed.state === 'success') toast.success('Bridge complete')
    } catch (retryError) {
      toast.error(describeBridgeError(retryError).message)
    } finally {
      lock.current = false
      setRetrying(false)
    }
  }

  function reset() {
    setPhase('form')
    setResult(undefined)
    setProgress([])
    setAmountText('')
    setSettled('')
    setError(undefined)
  }

  if (chainsQuery.isLoading) {
    return (
      <div className="card flex items-center justify-center gap-2 p-10 text-sm" style={{ color: 'var(--muted)' }}>
        <Loader2 className="size-4 animate-spin" /> Loading bridge routes...
      </div>
    )
  }
  if (chains.length < 2 || !from || !to) {
    return <div className="card p-6 text-sm" style={{ color: 'var(--danger)' }}>Bridge routes could not be loaded. Refresh and try again.</div>
  }

  if (phase === 'running') {
    const pending = ORDER.find((step) => !progress.includes(step) && !(step === 'bridge.mint' && progress.includes('bridge.forward')))
    return (
      <div className="card p-6" role="status" aria-live="polite">
        <h2 className="display text-2xl font-bold">Bridging USDC</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
          {amountText} USDC from {from.name} to {to.name}. Approve each wallet request. Do not close this page.
        </p>
        <ul className="mt-4 space-y-2.5">
          {ORDER.map((step) => {
            const done = progress.includes(step) || (step === 'bridge.mint' && progress.includes('bridge.forward'))
            return (
              <li key={step} className="inner flex items-center gap-3 p-3.5 text-sm">
                {done ? <CheckCircle2 className="size-5" style={{ color: 'var(--success)' }} /> : step === pending ? <Loader2 className="size-5 animate-spin" style={{ color: 'var(--accent)' }} /> : <Circle className="size-5" style={{ color: 'var(--border-strong)' }} />}
                <span className="font-semibold">{STEP_LABELS[step]}</span>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  if (phase === 'done' && result) {
    const ok = result.state === 'success'
    const failed = result.steps.find((s) => s.state === 'error')
    return (
      <div className="card p-6" role="status" aria-live="polite">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full" style={{ background: ok ? 'rgba(26,128,71,0.1)' : 'rgba(186,43,76,0.1)' }}>
          {ok ? <CheckCircle2 className="size-8" style={{ color: 'var(--success)' }} /> : <XCircle className="size-8" style={{ color: 'var(--danger)' }} />}
        </div>
        <h2 className="display mt-4 text-center text-2xl font-bold">{ok ? 'Bridge complete' : 'Bridge paused'}</h2>
        <p className="mt-1 text-center text-sm" style={{ color: 'var(--muted)' }}>
          {ok
            ? `${result.amount} USDC arrived on ${to.name} at ${shortAddress(address ?? '')}.`
            : `A step failed${failed ? ` (${failed.name})` : ''}. Your funds are safe. Resume to continue from where it stopped. Do not start a new bridge.`}
        </p>
        <ul className="mt-4 space-y-2">
          {result.steps.map((step) => (
            <li key={step.name} className="inner flex items-center justify-between gap-3 p-3 text-sm">
              <span className="font-semibold">{step.name}</span>
              <span className="flex items-center gap-2 text-xs" style={{ color: step.state === 'success' ? 'var(--success)' : step.state === 'error' ? 'var(--danger)' : 'var(--muted)' }}>
                {step.state}
                {step.explorerUrl && (
                  <a href={step.explorerUrl} target="_blank" rel="noopener noreferrer" aria-label={`${step.name} on explorer`}>
                    <ExternalLink className="size-3.5" />
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
        {ok ? (
          <div className="mt-4 grid gap-2">
            {chainId !== ARC_CHAIN_ID && (
              <button type="button" onClick={() => switchChain({ chainId: ARC_CHAIN_ID })} disabled={switching} className="btn-ghost">
                Switch wallet back to Arc Mainnet
              </button>
            )}
            <button type="button" onClick={reset} className="btn-primary">Done</button>
          </div>
        ) : (
          <button type="button" onClick={() => void retry()} disabled={retrying} className="btn-primary mt-4">
            {retrying ? <Loader2 className="size-4 animate-spin" /> : null} Resume bridge
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="card p-6">
      <h2 className="display text-2xl font-bold">Bridge USDC</h2>
      <p className="mt-1 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
        Move USDC between chains with Circle CCTP. It is burned on one chain and minted on the other. Funds go to your own address.
      </p>

      <div className="inner mt-5 p-4">
        <div className="label">From</div>
        <div className="mt-2"><ChainSelect chains={chains} value={fromId} onChange={pickFrom} label="Source chain" /></div>
        <input
          inputMode="decimal"
          aria-label="Amount of USDC to bridge"
          value={amountText}
          onChange={(event) => {
            const next = event.target.value.replace(/,/g, '.')
            if (/^\d*\.?\d*$/.test(next)) setAmountText(next)
          }}
          placeholder="0.00"
          autoComplete="off"
          className="field display mt-3 text-3xl font-bold tabular-nums"
        />
        <div className="mt-2 flex items-center justify-between text-xs">
          <span style={{ color: 'var(--danger)' }}>{insufficient ? 'Insufficient USDC on this chain' : ' '}</span>
          <button type="button" onClick={() => bal && setAmountText(bal.toString())} disabled={!bal?.isPositive()} className="font-semibold disabled:opacity-40" style={{ color: 'var(--accent-hover)' }}>
            {bal ? `Balance: ${groupDigits(bal.toString())} USDC · Max` : balance.isError ? 'Balance unavailable' : 'Balance loading...'}
          </button>
        </div>
      </div>

      <div className="relative z-10 -my-3 flex justify-center">
        <button type="button" onClick={() => { setFromId(toId); setToId(fromId) }} aria-label="Reverse direction" className="flex size-10 items-center justify-center rounded-full border" style={{ background: 'var(--surface-strong)', borderColor: 'var(--border)' }}>
          <ArrowDownUp className="size-4" />
        </button>
      </div>

      <div className="inner p-4">
        <div className="label">To</div>
        <div className="mt-2"><ChainSelect chains={chains} value={toId} onChange={pickTo} label="Destination chain" /></div>
        <div className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
          Recipient: <span className="mono">{address ? shortAddress(address, 8, 6) : '--'}</span> (your wallet)
        </div>
      </div>

      {estimate.isFetching && <div className="mt-4 flex items-center gap-2 text-xs" style={{ color: 'var(--muted)' }}><Loader2 className="size-3.5 animate-spin" /> Getting a quote...</div>}

      {quote && !estimate.isFetching && (
        <dl className="inner mt-4 space-y-2 p-4 text-sm">
          {(quote.fees ?? []).map((fee, i) => (
            <div key={`${fee.type}-${i}`} className="flex justify-between gap-3">
              <dt style={{ color: 'var(--muted)' }}>{fee.type === 'forwarder' ? 'Delivery fee (mint on destination)' : 'Bridge fee'}</dt>
              <dd className="tabular-nums">{fee.amount ?? '--'} {fee.token}</dd>
            </div>
          ))}
          {sourceGas && (
            <div className="flex justify-between gap-3">
              <dt style={{ color: 'var(--muted)' }}>Network fee on {from.name} (est.)</dt>
              <dd className="tabular-nums">{sourceGas.total.toFixed(6)} {sourceGas.token}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>Steps</dt>
            <dd>Approve, then burn. Delivery is automatic.</dd>
          </div>
        </dl>
      )}

      {estimate.isError && !insufficient && <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }}>{describeBridgeError(estimate.error).message}</p>}
      {big && (
        <p className="mt-3 flex items-start gap-1.5 text-xs" style={{ color: 'var(--warn)' }}>
          <ShieldAlert className="mt-0.5 size-4 shrink-0" /> This is a large transfer. Consider testing with a small amount first.
        </p>
      )}
      {from.id !== 'Arc' && (
        <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
          You need {from.nativeSymbol} on {from.name} for the network fee. Your wallet will switch to {from.name}.
        </p>
      )}
      {error && <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }} role="alert">{error}</p>}

      <button type="button" onClick={() => void bridge()} disabled={!ready} className="btn-primary mt-5">
        Bridge {amountText || ''} USDC to {to.name}
      </button>
      <p className="mt-3 text-xs text-pretty" style={{ color: 'var(--muted)' }}>
        Bridging moves real USDC on mainnet and cannot be undone. Quotes are estimates. Delivery to the destination usually takes under a minute. If a step fails, use Resume instead of starting over.
      </p>
    </div>
  )
}
