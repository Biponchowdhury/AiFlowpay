import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi'
import { erc20Abi, isAddress, isAddressEqual, zeroAddress } from 'viem'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { Amount, AmountError, parseAmount, usdcToGasToken } from '@/onchain-money'
import { ARC_CHAIN_ID, NETWORK_NAME, USDC_ADDRESS } from '@/lib/arc'
import { describeError } from '@/lib/format'
import { evenPercents, formatBps, MAX_RECIPIENTS, parsePercent, splitAmount, TOTAL_BPS } from '@/lib/split'
import { displayUsdc, usdcFromRaw } from '@/lib/usdc'
import { useNetworkFee } from '@/hooks/useNetworkFee'
import { useUsdcBalance } from '@/hooks/useUsdcBalance'
import { SplitProgress, type Payout, type PayoutState } from '@/components/SplitProgress'

interface Row {
  id: number
  address: string
  percent: string
}

let nextId = 3
const initialRows = (): Row[] => [
  { id: 1, address: '', percent: '50' },
  { id: 2, address: '', percent: '50' },
]

const feeText = (fee: Amount) => (fee.isPositive() && fee.toFixed(6) === '0.000000' ? '< 0.000001' : fee.toFixed(6))

export function SplitPanel({ initial }: { initial?: { total?: string; recipients: string[] } }) {
  const { address, chainId } = useAccount()
  const wrongChain = chainId !== ARC_CHAIN_ID
  const { switchChain, isPending: switching } = useSwitchChain()
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  const queryClient = useQueryClient()
  const { writeContractAsync } = useWriteContract()
  const { amount: balance, refetch: refetchBalance } = useUsdcBalance()

  const [totalText, setTotalText] = useState(initial?.total ?? '')
  const [rows, setRows] = useState<Row[]>(() => {
    const recipients = initial?.recipients.slice(0, MAX_RECIPIENTS) ?? []
    if (recipients.length < 2) return initialRows()
    const percents = evenPercents(recipients.length)
    return recipients.map((address, i) => ({ id: nextId++, address, percent: percents[i] }))
  })
  const [stage, setStage] = useState<'form' | 'review' | 'run'>('form')
  const [plan, setPlan] = useState<Payout[]>([])
  const [states, setStates] = useState<PayoutState[]>([])
  const [running, setRunning] = useState(false)
  const statesRef = useRef<PayoutState[]>([])
  const lock = useRef(false)

  const total = useMemo(() => {
    if (!totalText.trim()) return {}
    try {
      const value = parseAmount(ARC_CHAIN_ID, totalText)
      return value.isPositive() ? { value } : { error: 'Enter an amount greater than 0.' }
    } catch (error) {
      return {
        error:
          error instanceof AmountError && error.code === 'TOO_MANY_FRACTION_DIGITS'
            ? 'USDC supports up to 6 decimal places.'
            : 'Enter a valid amount.',
      }
    }
  }, [totalText])

  // Per-row validation.
  const seen = new Map<string, number>()
  const rowChecks = rows.map((row) => {
    const value = row.address.trim()
    const bps = parsePercent(row.percent)
    let addressError: string | undefined
    if (value) {
      if (!isAddress(value)) addressError = 'Enter a valid wallet address.'
      else if (isAddressEqual(value, zeroAddress)) addressError = 'Cannot send to the zero address.'
      else if (isAddressEqual(value, USDC_ADDRESS)) addressError = 'That is the USDC contract address.'
      else if (address && isAddressEqual(value, address)) addressError = 'That is your own wallet.'
      else if (seen.has(value.toLowerCase())) addressError = 'This address is already in the list.'
      else seen.set(value.toLowerCase(), 1)
    }
    return { addressError, percentError: row.percent.trim() && bps === undefined ? 'Use 0 to 100, up to 2 decimals.' : undefined, bps }
  })

  const bpsList = rowChecks.map((check) => check.bps ?? 0n)
  const bpsTotal = bpsList.reduce((sum, value) => sum + value, 0n)
  const percentsOk = bpsTotal === TOTAL_BPS && rowChecks.every((check) => check.bps !== undefined && check.bps > 0n)
  const addressesOk = rows.every((row, i) => isAddress(row.address.trim()) && !rowChecks[i].addressError)

  const payouts: Payout[] | undefined =
    total.value && percentsOk && addressesOk
      ? splitAmount(total.value.raw, bpsList).map((raw, i) => ({ to: rows[i].address.trim() as `0x${string}`, raw }))
      : undefined
  const tooSmall = !!payouts?.some((p) => p.raw === 0n)

  const feeQuery = useNetworkFee({
    from: address,
    to: payouts?.[0]?.to ?? address,
    raw: balance && balance.raw > 0n ? 1n : undefined,
    enabled: !wrongChain && !!address && stage !== 'run',
  })
  const perFee = feeQuery.data?.fee
  const totalFee = perFee ? perFee.mul(BigInt(rows.length)) : undefined

  let balanceError: string | undefined
  if (total.value && balance) {
    if (total.value.gt(balance)) balanceError = 'Insufficient USDC balance.'
    else if (totalFee && usdcToGasToken(ARC_CHAIN_ID, total.value).add(totalFee).gt(usdcToGasToken(ARC_CHAIN_ID, balance))) {
      balanceError = 'Not enough USDC left to also pay the network fees for every payout.'
    }
  }
  const canReview = !!payouts && !tooSmall && !balanceError && !!totalFee && !wrongChain

  function updateRow(id: number, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function splitEvenly() {
    const percents = evenPercents(rows.length)
    setRows((current) => current.map((row, i) => ({ ...row, percent: percents[i] })))
  }

  function patch(index: number, state: PayoutState) {
    statesRef.current = statesRef.current.map((s, i) => (i === index ? state : s))
    setStates(statesRef.current)
  }

  async function execute(list: Payout[]) {
    if (lock.current || !client) return
    lock.current = true
    setRunning(true)
    try {
      for (let i = 0; i < list.length; i += 1) {
        if (statesRef.current[i]?.status === 'done') continue
        patch(i, { status: 'wallet' })
        let hash: `0x${string}`
        try {
          hash = await writeContractAsync({
            address: USDC_ADDRESS,
            abi: erc20Abi,
            functionName: 'transfer',
            args: [list[i].to, list[i].raw],
            chainId: ARC_CHAIN_ID,
          })
        } catch (error) {
          patch(i, { status: 'failed', message: describeError(error).message })
          return
        }
        patch(i, { status: 'pending', hash })
        try {
          const receipt = await client.waitForTransactionReceipt({ hash })
          if (receipt.status !== 'success') {
            patch(i, { status: 'failed', hash, message: 'Transaction reverted. No USDC was sent.' })
            return
          }
          patch(i, { status: 'done', hash })
          void refetchBalance()
        } catch {
          patch(i, { status: 'unknown', hash, message: 'Submitted, but the result could not be read.' })
          return
        }
      }
    } finally {
      lock.current = false
      setRunning(false)
      void refetchBalance()
      void queryClient.invalidateQueries({ queryKey: ['usdc-transfers'] })
    }
  }

  function start() {
    if (!payouts || lock.current) return
    const initial = payouts.map((): PayoutState => ({ status: 'queued' }))
    statesRef.current = initial
    setPlan(payouts)
    setStates(initial)
    setStage('run')
    void execute(payouts)
  }

  function retry() {
    statesRef.current = statesRef.current.map((s) => (s.status === 'failed' ? { status: 'queued' } : s))
    setStates(statesRef.current)
    void execute(plan)
  }

  function continueAfterUnknown() {
    statesRef.current = statesRef.current.map((s) =>
      s.status === 'unknown' ? { ...s, status: 'done', message: 'Marked as sent by you' } : s,
    )
    setStates(statesRef.current)
    void execute(plan)
  }

  function reset() {
    lock.current = false
    statesRef.current = []
    setStates([])
    setPlan([])
    setTotalText('')
    setRows(initialRows())
    setStage('form')
  }

  if (stage === 'run') {
    return (
      <SplitProgress payouts={plan} states={states} running={running} onRetry={retry} onContinue={continueAfterUnknown} onDone={reset} />
    )
  }

  const switchButton = (
    <button type="button" onClick={() => switchChain({ chainId: ARC_CHAIN_ID })} disabled={switching} className="btn-primary">
      {switching ? <Loader2 className="size-4 animate-spin" /> : null}
      Switch to {NETWORK_NAME}
    </button>
  )

  if (stage === 'review' && payouts && totalFee && total.value) {
    const fromBalance = usdcToGasToken(ARC_CHAIN_ID, total.value).add(totalFee)
    return (
      <div className="card p-6">
        <button type="button" onClick={() => setStage('form')} className="mb-4 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
          Edit
        </button>
        <h2 className="display text-2xl font-bold">Confirm split</h2>
        <ul className="mt-4 space-y-2.5">
          {payouts.map((payout, i) => (
            <li key={payout.to} className="inner p-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs" style={{ color: 'var(--muted)' }}>{formatBps(bpsList[i])}%</span>
                <span className="display font-bold tabular-nums">{displayUsdc(usdcFromRaw(payout.raw))} <span className="text-xs font-medium">USDC</span></span>
              </div>
              <div className="mono mt-1 break-all text-xs">{payout.to}</div>
            </li>
          ))}
        </ul>
        <dl className="inner mt-4 space-y-2 p-4 text-sm">
          <div className="flex justify-between"><dt style={{ color: 'var(--muted)' }}>Payouts</dt><dd>{payouts.length} transfers</dd></div>
          <div className="flex justify-between"><dt style={{ color: 'var(--muted)' }}>Estimated network fees</dt><dd className="tabular-nums">{feeText(totalFee)} USDC</dd></div>
          <div className="flex justify-between border-t pt-2 font-semibold" style={{ borderColor: 'var(--border)' }}>
            <dt>Total from your balance</dt><dd className="tabular-nums">{fromBalance.toFixed(6)} USDC</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
          Each payout is its own transfer, so you approve {payouts.length} requests in your wallet. If one fails, earlier payouts stay sent and you can retry the rest. Transfers cannot be reversed.
        </p>
        <div className="mt-4">
          {wrongChain ? switchButton : <button type="button" onClick={start} className="btn-primary">Confirm and send {payouts.length} payouts</button>}
        </div>
      </div>
    )
  }

  return (
    <div className="card p-6">
      <h2 className="display text-2xl font-bold">Payment splitter</h2>
      <p className="mt-1 text-sm text-pretty" style={{ color: 'var(--muted)' }}>
        Divide one USDC amount between several wallets by percentage, on {NETWORK_NAME}.
      </p>

      <label htmlFor="split-total" className="label mt-5 block">Total amount</label>
      <div className="inner mt-1.5 px-4 py-3" style={total.error || balanceError ? { borderColor: 'var(--danger)' } : undefined}>
        <input
          id="split-total"
          inputMode="decimal"
          value={totalText}
          onChange={(event) => {
            const next = event.target.value.replace(/,/g, '.')
            if (/^\d*\.?\d*$/.test(next)) setTotalText(next)
          }}
          placeholder="0.00"
          autoComplete="off"
          className="field display text-4xl font-bold tabular-nums"
        />
        <div className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>
          USDC{balance ? ` · Available: ${displayUsdc(balance)}` : ''}
        </div>
      </div>
      {(total.error || balanceError) && <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{total.error ?? balanceError}</p>}

      <div className="mt-5 flex items-center justify-between">
        <span className="label">Recipients ({rows.length})</span>
        <button type="button" onClick={splitEvenly} className="text-xs font-semibold" style={{ color: 'var(--accent-hover)' }}>Split evenly</button>
      </div>

      <ul className="mt-2 space-y-3">
        {rows.map((row, i) => (
          <li key={row.id}>
            <div className="flex items-stretch gap-2">
              <div className="inner flex-1 px-3 py-2.5" style={rowChecks[i].addressError ? { borderColor: 'var(--danger)' } : undefined}>
                <input
                  aria-label={`Recipient ${i + 1} address`}
                  value={row.address}
                  onChange={(event) => updateRow(row.id, { address: event.target.value })}
                  placeholder="0x..."
                  autoComplete="off"
                  spellCheck={false}
                  className="field mono text-xs"
                />
              </div>
              <div className="inner flex w-24 items-center gap-1 px-3" style={rowChecks[i].percentError ? { borderColor: 'var(--danger)' } : undefined}>
                <input
                  aria-label={`Recipient ${i + 1} percent`}
                  inputMode="decimal"
                  value={row.percent}
                  onChange={(event) => {
                    const next = event.target.value.replace(/,/g, '.')
                    if (/^\d*\.?\d*$/.test(next)) updateRow(row.id, { percent: next })
                  }}
                  className="field tabular-nums text-sm font-semibold"
                />
                <span className="text-xs" style={{ color: 'var(--subtle)' }}>%</span>
              </div>
              <button
                type="button"
                onClick={() => setRows((current) => current.filter((r) => r.id !== row.id))}
                disabled={rows.length <= 2}
                aria-label={`Remove recipient ${i + 1}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-xl disabled:opacity-30"
                style={{ color: 'var(--danger)' }}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            {(rowChecks[i].addressError || rowChecks[i].percentError) && (
              <p className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>{rowChecks[i].addressError ?? rowChecks[i].percentError}</p>
            )}
            {payouts && (
              <p className="mt-1 text-xs tabular-nums" style={{ color: 'var(--muted)' }}>
                Receives {displayUsdc(usdcFromRaw(payouts[i].raw))} USDC
              </p>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setRows((current) => [...current, { id: nextId++, address: '', percent: '' }])}
          disabled={rows.length >= MAX_RECIPIENTS}
          className="btn-ghost !min-h-10"
        >
          <Plus className="size-4" /> Add recipient
        </button>
        <span className="text-xs font-semibold tabular-nums" style={{ color: bpsTotal === TOTAL_BPS ? 'var(--success)' : 'var(--danger)' }}>
          {formatBps(bpsTotal)}% of 100%
        </span>
      </div>
      {tooSmall && <p className="mt-2 text-xs" style={{ color: 'var(--danger)' }}>One share is too small to send. Increase the total or the percentage.</p>}

      <div className="inner mt-4 flex items-center justify-between p-3.5 text-sm">
        <span style={{ color: 'var(--muted)' }}>Estimated network fees</span>
        <span className="tabular-nums">{wrongChain ? 'Switch network' : totalFee ? `${feeText(totalFee)} USDC` : feeQuery.isError ? 'Unavailable' : '--'}</span>
      </div>

      <div className="mt-5">
        {wrongChain ? switchButton : <button type="button" onClick={() => setStage('review')} disabled={!canReview} className="btn-primary">Review split</button>}
      </div>
    </div>
  )
}
