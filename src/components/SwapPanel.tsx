import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount, useSwitchChain } from 'wagmi'
import { ArrowDownUp, CheckCircle2, ExternalLink, Loader2, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Amount } from '@/onchain-money'
import { ARC_CHAIN_ID, NETWORK_NAME, txUrl } from '@/lib/arc'
import { groupDigits } from '@/lib/format'
import { describeSwapError, getAdapter, getKit } from '@/lib/swapKit'
import { SLIPPAGE_OPTIONS, SWAP_TOKENS, tokenBySymbol, type SwapSymbol } from '@/lib/swapTokens'
import { useSwapBalances } from '@/hooks/useSwapBalances'

interface Done {
  amountIn: string
  amountOut?: string
  tokenIn: string
  tokenOut: string
  txHash?: string
  explorerUrl?: string
  status: string
}

const parseSafe = (value: string, decimals: number): Amount | undefined => {
  try {
    const parsed = Amount.parse(value, decimals)
    return parsed.isPositive() ? parsed : undefined
  } catch {
    return undefined
  }
}

const trim = (amount: Amount) => groupDigits(amount.toString())

function TokenSelect({ value, onChange, label }: { value: SwapSymbol; onChange: (s: SwapSymbol) => void; label: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as SwapSymbol)}
      className="min-h-11 rounded-xl border px-3 text-sm font-semibold"
      style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)', color: 'var(--ink)' }}
    >
      {SWAP_TOKENS.map((token) => (
        <option key={token.symbol} value={token.symbol}>{token.label}</option>
      ))}
    </select>
  )
}

export interface SwapPrefill {
  from?: SwapSymbol
  to?: SwapSymbol
  amount?: string
}

export default function SwapPanel({ initial }: { initial?: SwapPrefill }) {
  const { address, chainId, connector } = useAccount()
  const wrongChain = chainId !== ARC_CHAIN_ID
  const { switchChain, isPending: switching } = useSwitchChain()
  const queryClient = useQueryClient()
  const { balances, refetch: refetchBalances } = useSwapBalances()

  const available = (symbol?: SwapSymbol) => (symbol && tokenBySymbol(symbol) ? symbol : undefined)
  const firstIn = available(initial?.from) ?? 'USDC'
  const firstOut =
    available(initial?.to) && available(initial?.to) !== firstIn
      ? (initial?.to as SwapSymbol)
      : (SWAP_TOKENS.find((t) => t.symbol !== firstIn)?.symbol ?? 'USDC')
  const [tokenIn, setTokenIn] = useState<SwapSymbol>(firstIn)
  const [tokenOut, setTokenOut] = useState<SwapSymbol>(firstOut)
  const [amountText, setAmountText] = useState(initial?.amount ?? '')
  const [settled, setSettled] = useState(initial?.amount ?? '')
  const [slippage, setSlippage] = useState(100)
  const [swapping, setSwapping] = useState(false)
  const [error, setError] = useState<string>()
  const [done, setDone] = useState<Done>()
  const lock = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setSettled(amountText), 600)
    return () => clearTimeout(timer)
  }, [amountText])

  const inToken = tokenBySymbol(tokenIn)
  const outToken = tokenBySymbol(tokenOut)
  const balanceIn = balances[tokenIn]
  const amount = inToken ? parseSafe(amountText, inToken.decimals) : undefined
  const insufficient = !!(amount && balanceIn && amount.gt(balanceIn))
  const inputSettled = settled === amountText

  const estimate = useQuery({
    queryKey: ['swap-estimate', address, tokenIn, tokenOut, settled, slippage],
    enabled: !!connector && !!address && !wrongChain && !!inToken && !!parseSafe(settled, inToken.decimals) && inputSettled && !insufficient && tokenIn !== tokenOut && !swapping,
    staleTime: 20_000,
    retry: false,
    queryFn: async () => {
      if (!connector) throw new Error('Wallet not connected')
      const [kit, adapter] = await Promise.all([getKit(), getAdapter(connector)])
      return kit.estimateSwap({
        from: { adapter, chain: 'Arc' },
        tokenIn,
        tokenOut,
        amountIn: settled,
        config: { slippageBps: slippage },
      })
    },
  })
  const quote = estimate.data

  const gasFee = useMemo(() => {
    if (!quote) return undefined
    let total = Amount.zero(18)
    for (const fee of quote.fees ?? []) {
      if (fee.type !== 'gas' || !fee.amount) continue
      const parsed = parseSafe(fee.amount, 18)
      if (parsed) total = total.add(parsed)
    }
    return total
  }, [quote])

  // Gas is paid in USDC from the same balance, so the swap must leave room for it.
  const usdcBalance = balances.USDC
  const gasShortfall = !!(
    gasFee &&
    usdcBalance &&
    amount &&
    inToken &&
    usdcBalance.toDecimals(18).lt(gasFee.add(tokenIn === 'USDC' ? amount.toDecimals(18) : Amount.zero(18)))
  )

  const bigAmount = !!amount && tokenIn !== 'CIRBTC' && amount.gt(Amount.parse('100', amount.decimals))
  const ready = !!quote && !estimate.isFetching && inputSettled && !gasShortfall && !wrongChain && !swapping

  function pickIn(next: SwapSymbol) {
    if (next === tokenOut) setTokenOut(tokenIn)
    setTokenIn(next)
  }
  function pickOut(next: SwapSymbol) {
    if (next === tokenIn) setTokenIn(tokenOut)
    setTokenOut(next)
  }
  function flip() {
    setTokenIn(tokenOut)
    setTokenOut(tokenIn)
  }
  function setMax() {
    if (!balanceIn || !inToken) return
    // Leave a small USDC buffer for the network fee when spending USDC.
    const buffer = tokenIn === 'USDC' ? Amount.parse('0.1', inToken.decimals) : Amount.zero(inToken.decimals)
    const max = balanceIn.sub(buffer)
    if (!max.isPositive()) {
      toast.error('Your balance is too low to cover the network fee.')
      return
    }
    setAmountText(max.toString())
  }

  async function swap() {
    if (lock.current || !ready || !connector || !quote) return
    lock.current = true
    setSwapping(true)
    setError(undefined)
    try {
      const [kit, adapter] = await Promise.all([getKit(), getAdapter(connector)])
      const result = await kit.swap({
        from: { adapter, chain: 'Arc' },
        tokenIn,
        tokenOut,
        amountIn: settled,
        config: { slippageBps: slippage },
      })
      let status: string = result.progress.status
      if (result.progress.status !== 'DONE') {
        try {
          status = (await kit.waitForSwap({ result })).progress.status
        } catch {
          // Keep the submitted status; the explorer link shows the real one.
        }
      }
      setDone({
        amountIn: result.amountIn,
        amountOut: result.amountOut,
        tokenIn: String(result.tokenIn),
        tokenOut: String(result.tokenOut),
        txHash: result.txHash,
        explorerUrl: result.explorerUrl,
        status,
      })
      toast.success('Swap submitted')
    } catch (swapError) {
      const info = describeSwapError(swapError)
      if (info.rejected) toast(info.message)
      else setError(info.message)
    } finally {
      lock.current = false
      setSwapping(false)
      void refetchBalances()
      void queryClient.invalidateQueries({ queryKey: ['usdc-transfers'] })
    }
  }

  if (SWAP_TOKENS.length < 2) {
    return (
      <div className="card p-6 text-sm" style={{ color: 'var(--danger)' }}>
        Swap is unavailable: the EURC and cirBTC token addresses are not configured (VITE_ARC_EURC_ADDRESS, VITE_ARC_CIRBTC_ADDRESS).
      </div>
    )
  }

  if (done) {
    const link = done.explorerUrl ?? (done.txHash ? txUrl(done.txHash) : undefined)
    return (
      <div className="card p-6 text-center" role="status" aria-live="polite">
        <div className="mx-auto flex size-16 items-center justify-center rounded-full" style={{ background: 'rgba(26,128,71,0.1)' }}>
          <CheckCircle2 className="size-8" style={{ color: 'var(--success)' }} />
        </div>
        <h2 className="display mt-4 text-2xl font-bold">{done.status === 'DONE' ? 'Swap complete' : 'Swap submitted'}</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
          {done.amountIn} {done.tokenIn} {done.amountOut ? `for ${done.amountOut} ${done.tokenOut}` : `to ${done.tokenOut}`}
          {done.status !== 'DONE' ? `. Status: ${done.status.toLowerCase()}.` : '.'}
        </p>
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer" className="btn-ghost mt-4">
            View on explorer <ExternalLink className="size-3.5" />
          </a>
        )}
        <button type="button" onClick={() => { setDone(undefined); setAmountText(''); setSettled('') }} className="btn-primary mt-3">
          Swap again
        </button>
      </div>
    )
  }

  return (
    <div className="card p-6">
      <h2 className="display text-2xl font-bold">Swap</h2>
      <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>Swap USDC, EURC and cirBTC on {NETWORK_NAME}.</p>

      <div className="inner mt-5 p-4" style={insufficient ? { borderColor: 'var(--danger)' } : undefined}>
        <div className="label">You pay</div>
        <div className="mt-2 flex items-center gap-3">
          <input
            inputMode="decimal"
            aria-label="Amount to swap"
            value={amountText}
            onChange={(event) => {
              const next = event.target.value.replace(/,/g, '.')
              if (/^\d*\.?\d*$/.test(next)) setAmountText(next)
            }}
            placeholder="0.00"
            autoComplete="off"
            className="field display min-w-0 flex-1 text-3xl font-bold tabular-nums"
          />
          <TokenSelect value={tokenIn} onChange={pickIn} label="Token to pay with" />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs">
          <span style={{ color: insufficient ? 'var(--danger)' : 'var(--subtle)' }}>{insufficient ? 'Insufficient balance' : ' '}</span>
          <button type="button" onClick={setMax} disabled={!balanceIn?.isPositive()} className="font-semibold disabled:opacity-40" style={{ color: 'var(--accent-hover)' }}>
            {balanceIn ? `Balance: ${trim(balanceIn)} · Max` : 'Balance loading...'}
          </button>
        </div>
      </div>

      <div className="relative z-10 -my-3 flex justify-center">
        <button type="button" onClick={flip} aria-label="Reverse tokens" className="flex size-10 items-center justify-center rounded-full border" style={{ background: 'var(--surface-strong)', borderColor: 'var(--border)' }}>
          <ArrowDownUp className="size-4" />
        </button>
      </div>

      <div className="inner p-4">
        <div className="label">You receive (estimated)</div>
        <div className="mt-2 flex items-center gap-3">
          <div className="display min-w-0 flex-1 truncate text-3xl font-bold tabular-nums" style={{ color: quote ? 'var(--ink)' : '#b4b0c2' }}>
            {estimate.isFetching ? <Loader2 className="size-6 animate-spin" /> : quote ? quote.estimatedOutput.amount : '0.00'}
          </div>
          <TokenSelect value={tokenOut} onChange={pickOut} label="Token to receive" />
        </div>
        <div className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>
          {outToken && balances[tokenOut] ? `Balance: ${trim(balances[tokenOut])}` : ' '}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between text-sm">
        <span style={{ color: 'var(--muted)' }}>Max slippage</span>
        <div className="flex gap-1.5" role="group" aria-label="Max slippage">
          {SLIPPAGE_OPTIONS.map((option) => (
            <button
              key={option.bps}
              type="button"
              onClick={() => setSlippage(option.bps)}
              aria-pressed={slippage === option.bps}
              className="min-h-9 rounded-full px-3 text-xs font-semibold"
              style={{
                background: slippage === option.bps ? 'var(--accent)' : 'var(--surface-strong)',
                color: slippage === option.bps ? '#fff' : 'var(--ink-2)',
                border: '1px solid var(--border)',
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {quote && (
        <dl className="inner mt-4 space-y-2 p-4 text-sm">
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>Minimum received</dt>
            <dd className="tabular-nums">{quote.stopLimit ? `${quote.stopLimit.amount} ${quote.stopLimit.token}` : '--'}</dd>
          </div>
          {(quote.fees ?? []).map((fee, i) => (
            <div key={`${fee.type}-${i}`} className="flex justify-between gap-3">
              <dt style={{ color: 'var(--muted)' }}>{fee.type === 'gas' ? 'Network fee (est.)' : 'Service fee'}</dt>
              <dd className="tabular-nums">{fee.amount ? Number(fee.amount).toFixed(6) : '--'} {fee.token}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>Route</dt>
            <dd>{quote.route?.provider ?? 'aggregator'}</dd>
          </div>
        </dl>
      )}

      {estimate.isError && !insufficient && (
        <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }}>{describeSwapError(estimate.error).message}</p>
      )}
      {gasShortfall && (
        <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }}>Not enough USDC left to also pay the network fee. Try a smaller amount.</p>
      )}
      {bigAmount && (
        <p className="mt-3 flex items-start gap-1.5 text-xs" style={{ color: 'var(--warn)' }}>
          <ShieldAlert className="mt-0.5 size-4 shrink-0" /> This is a large swap. Consider testing with a small amount first.
        </p>
      )}
      {error && <p className="mt-3 text-xs" style={{ color: 'var(--danger)' }} role="alert">{error}</p>}

      <div className="mt-5">
        {wrongChain ? (
          <button type="button" onClick={() => switchChain({ chainId: ARC_CHAIN_ID })} disabled={switching} className="btn-primary">
            {switching ? <Loader2 className="size-4 animate-spin" /> : null}Switch to {NETWORK_NAME}
          </button>
        ) : (
          <button type="button" onClick={() => void swap()} disabled={!ready} className="btn-primary">
            {swapping ? (<><Loader2 className="size-4 animate-spin" /> Confirm in your wallet...</>) : `Swap ${tokenIn === 'CIRBTC' ? 'cirBTC' : tokenIn} to ${tokenOut === 'CIRBTC' ? 'cirBTC' : tokenOut}`}
          </button>
        )}
      </div>

      <p className="mt-3 text-xs text-pretty" style={{ color: 'var(--muted)' }}>
        Swaps use real funds on {NETWORK_NAME} and cannot be reversed. Quotes are estimates and can move before you confirm. Routes run through a third-party swap provider (currently LiFi) that can change by route, and you are subject to its terms. Your wallet asks you to approve each step.
      </p>
    </div>
  )
}
