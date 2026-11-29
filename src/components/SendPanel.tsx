import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAccount, useSendTransaction, useSwitchChain, useWaitForTransactionReceipt, useWriteContract } from 'wagmi'
import { erc20Abi, isAddress, isAddressEqual, zeroAddress, type Address } from 'viem'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Amount, AmountError, gasTokenToUsdc, parseAmount, usdcToGasToken } from '@/onchain-money'
import { ARC_CHAIN_ID, NETWORK_NAME, USDC_ADDRESS } from '@/lib/arc'
import { describeError, shortAddress } from '@/lib/format'
import { displayUsdc } from '@/lib/usdc'
import { useUsdcBalance } from '@/hooks/useUsdcBalance'
import { useNetworkFee } from '@/hooks/useNetworkFee'
import { encodeInvoiceTransfer } from '@/lib/invoice'
import { TxStatus, type TxState } from '@/components/TxStatus'

type Stage = 'form' | 'review' | 'status'

export interface CheckoutLock {
  ref: string
  memo: string
}

interface Props {
  initialTo?: string
  initialAmount?: string
  /** Merchant checkout: recipient and amount are fixed and an invoice reference is attached. */
  checkout?: CheckoutLock
  onBack: () => void
}

function parseInput(value: string): { value?: Amount; error?: string } {
  if (!value.trim()) return {}
  try {
    const parsed = parseAmount(ARC_CHAIN_ID, value)
    if (!parsed.isPositive()) return { error: 'Enter an amount greater than 0.' }
    return { value: parsed }
  } catch (error) {
    if (error instanceof AmountError && error.code === 'TOO_MANY_FRACTION_DIGITS') {
      return { error: 'USDC supports up to 6 decimal places.' }
    }
    return { error: 'Enter a valid amount.' }
  }
}

/** Fee in the 18-decimal native view, shown with six decimals. */
const feeText = (fee: Amount) => (fee.isPositive() && fee.toFixed(6) === '0.000000' ? '< 0.000001' : fee.toFixed(6))

export function SendPanel({ initialTo = '', initialAmount = '', checkout, onBack }: Props) {
  const { address, chainId } = useAccount()
  const wrongChain = chainId !== ARC_CHAIN_ID
  const { switchChain, isPending: switching } = useSwitchChain()
  const queryClient = useQueryClient()
  const { amount: balance, refetch: refetchBalance } = useUsdcBalance()
  const { writeContractAsync } = useWriteContract()
  const { sendTransactionAsync } = useSendTransaction()

  const [to, setTo] = useState(initialTo)
  const [amountText, setAmountText] = useState(initialAmount)
  const [stage, setStage] = useState<Stage>('form')
  const [hash, setHash] = useState<`0x${string}`>()
  const [submitError, setSubmitError] = useState<string>()
  const [sent, setSent] = useState<{ to: Address; amount: string }>()
  const lock = useRef(false)

  const receipt = useWaitForTransactionReceipt({ hash, chainId: ARC_CHAIN_ID })

  const toValue = to.trim()
  const toAddress = isAddress(toValue) ? toValue : undefined
  let toError: string | undefined
  if (toValue) {
    if (!toAddress) toError = 'Enter a valid wallet address: 0x followed by 40 characters.'
    else if (isAddressEqual(toAddress, zeroAddress)) toError = 'You cannot send to the zero address.'
    else if (isAddressEqual(toAddress, USDC_ADDRESS)) toError = 'That is the USDC contract address. Funds sent there would be lost.'
    else if (address && isAddressEqual(toAddress, address)) toError = 'That is your own wallet address.'
  }
  const validTo = toAddress && !toError ? toAddress : undefined

  const parsed = useMemo(() => parseInput(amountText), [amountText])
  const value = parsed.value
  const insufficient = !!(value && balance && value.gt(balance))

  const estimateRaw =
    value && balance && value.lte(balance) ? value.raw : balance && balance.raw > 0n ? 1n : undefined
  const feeQuery = useNetworkFee({
    from: address,
    to: validTo ?? address,
    raw: estimateRaw,
    invoiceRef: checkout?.ref,
    enabled: !wrongChain && !!address && stage !== 'status',
  })
  const fee = feeQuery.data?.fee

  let feeError: string | undefined
  if (value && balance && fee && !insufficient) {
    const needed = usdcToGasToken(ARC_CHAIN_ID, value).add(fee)
    if (needed.gt(usdcToGasToken(ARC_CHAIN_ID, balance))) {
      feeError = 'Not enough USDC left to also pay the network fee. Try a slightly smaller amount.'
    }
  }

  const amountError = parsed.error ?? (insufficient ? 'Insufficient USDC balance.' : feeError)
  const canReview = !!(address && validTo && value && !amountError && fee && !wrongChain)

  function setMax() {
    if (!balance) return
    const spendable = fee ? usdcToGasToken(ARC_CHAIN_ID, balance).sub(fee) : usdcToGasToken(ARC_CHAIN_ID, balance)
    const max = spendable.isPositive() ? gasTokenToUsdc(ARC_CHAIN_ID, spendable) : Amount.zero(balance.decimals)
    if (!max.isPositive()) {
      toast.error('Your balance is too low to cover the network fee.')
      return
    }
    setAmountText(max.toString())
  }

  async function confirm() {
    if (lock.current || !validTo || !value) return
    lock.current = true
    setSubmitError(undefined)
    setHash(undefined)
    setSent({ to: validTo, amount: displayUsdc(value) })
    setStage('status')
    try {
      const txHash = checkout
        ? await sendTransactionAsync({
            to: USDC_ADDRESS,
            data: encodeInvoiceTransfer(validTo, value.raw, checkout.ref),
            chainId: ARC_CHAIN_ID,
          })
        : await writeContractAsync({
            address: USDC_ADDRESS,
            abi: erc20Abi,
            functionName: 'transfer',
            args: [validTo, value.raw],
            chainId: ARC_CHAIN_ID,
          })
      setHash(txHash)
    } catch (error) {
      const info = describeError(error)
      lock.current = false
      if (info.rejected) {
        setStage('review')
        toast(info.message)
      } else {
        setSubmitError(info.message)
      }
    }
  }

  const receiptStatus = receipt.data?.status
  useEffect(() => {
    if (!receiptStatus) return
    void refetchBalance()
    void queryClient.invalidateQueries({ queryKey: ['usdc-transfers'] })
    if (receiptStatus === 'success') toast.success('USDC sent')
    else toast.error('Transaction failed')
  }, [receiptStatus, refetchBalance, queryClient])

  function reset() {
    lock.current = false
    setHash(undefined)
    setSubmitError(undefined)
    if (!checkout) {
      setTo('')
      setAmountText('')
    }
    setStage('form')
  }

  let txState: TxState = 'wallet'
  if (submitError) txState = 'failed'
  else if (hash) {
    if (receiptStatus === 'success') txState = 'success'
    else if (receiptStatus === 'reverted') txState = 'failed'
    else if (receipt.isError) txState = 'unknown'
    else txState = 'pending'
  }

  if (stage === 'status' && sent) {
    return (
      <TxStatus
        state={txState}
        hash={hash}
        message={submitError}
        amountText={sent.amount}
        recipient={sent.to}
        onDone={() => {
          reset()
          onBack()
        }}
        onRetry={() => {
          lock.current = false
          setSubmitError(undefined)
          setHash(undefined)
          setStage('review')
        }}
      />
    )
  }

  const switchButton = (
    <button type="button" onClick={() => switchChain({ chainId: ARC_CHAIN_ID })} disabled={switching} className="btn-primary">
      {switching ? <Loader2 className="size-4 animate-spin" /> : null}
      Switch to {NETWORK_NAME}
    </button>
  )

  if (stage === 'review' && value && validTo && fee) {
    const total = usdcToGasToken(ARC_CHAIN_ID, value).add(fee)
    return (
      <div className="card p-6">
        <button type="button" onClick={() => setStage('form')} className="mb-4 flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
          <ArrowLeft className="size-4" /> Edit
        </button>
        <h2 className="display text-2xl font-bold">Confirm transfer</h2>
        <div className="mt-4 text-center">
          <div className="display text-5xl font-bold tabular-nums">{displayUsdc(value)}</div>
          <div className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>USDC</div>
        </div>
        <dl className="inner mt-5 space-y-3 p-4 text-sm">
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>From</dt>
            <dd className="mono text-xs">{address ? shortAddress(address) : ''}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>To</dt>
            <dd className="mono break-all text-right text-xs">{validTo}</dd>
          </div>
          {checkout?.memo && (
            <div className="flex justify-between gap-3">
              <dt style={{ color: 'var(--muted)' }}>For</dt>
              <dd className="text-right">{checkout.memo}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>Network</dt>
            <dd className="font-semibold">{NETWORK_NAME}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt style={{ color: 'var(--muted)' }}>Estimated network fee</dt>
            <dd className="tabular-nums">{feeText(fee)} USDC</dd>
          </div>
          <div className="flex justify-between gap-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            <dt className="font-semibold">Total from your balance</dt>
            <dd className="font-semibold tabular-nums">{total.toFixed(6)} USDC</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
          Transfers on Arc Mainnet use real USDC and cannot be reversed. Check the recipient address carefully.
        </p>
        <div className="mt-4">
          {wrongChain ? (
            switchButton
          ) : (
            <button type="button" onClick={() => void confirm()} className="btn-primary">
              Confirm and send
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="card p-6">
      <button type="button" onClick={onBack} className="mb-4 flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
        <ArrowLeft className="size-4" /> Back
      </button>
      <h2 className="display text-2xl font-bold">{checkout ? 'Pay invoice' : 'Send USDC'}</h2>
      {checkout?.memo && <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>{checkout.memo}</p>}

      <div className="mt-5">
        <label htmlFor="recipient" className="label">Recipient address</label>
        <div className="inner mt-1.5 px-4 py-3" style={toError ? { borderColor: 'var(--danger)' } : undefined}>
          <input
            id="recipient"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            readOnly={!!checkout}
            placeholder="0x..."
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="field mono text-sm"
          />
        </div>
        {toError && <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{toError}</p>}
      </div>

      <div className="mt-4">
        <label htmlFor="amount" className="label">Amount</label>
        <div className="inner mt-1.5 px-4 py-3" style={amountError ? { borderColor: 'var(--danger)' } : undefined}>
          <input
            id="amount"
            inputMode="decimal"
            value={amountText}
            onChange={(event) => {
              const next = event.target.value.replace(/,/g, '.')
              if (/^\d*\.?\d*$/.test(next)) setAmountText(next)
            }}
            readOnly={!!checkout}
            placeholder="0.00"
            autoComplete="off"
            className="field display text-4xl font-bold tabular-nums"
          />
          <div className="mt-2 flex items-center justify-between text-xs">
            <span style={{ color: 'var(--subtle)' }}>USDC</span>
            {checkout ? (
              <span style={{ color: 'var(--muted)' }}>{balance ? `Available: ${displayUsdc(balance)}` : 'Balance loading...'}</span>
            ) : (
              <button type="button" onClick={setMax} disabled={!balance || !balance.isPositive()} className="font-semibold disabled:opacity-40" style={{ color: 'var(--accent-hover)' }}>
                {balance ? `Available: ${displayUsdc(balance)} · Max` : 'Balance loading...'}
              </button>
            )}
          </div>
        </div>
        {amountError && <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{amountError}</p>}
      </div>

      <div className="inner mt-4 flex items-center justify-between p-3.5 text-sm">
        <span style={{ color: 'var(--muted)' }}>Estimated network fee</span>
        <span className="tabular-nums">
          {wrongChain ? 'Switch network' : feeQuery.isFetching && !fee ? 'Estimating...' : fee ? `${feeText(fee)} USDC` : feeQuery.isError ? 'Unavailable' : '--'}
        </span>
      </div>
      {feeQuery.isError && !wrongChain && (
        <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>
          Could not estimate the network fee. Check the amount and recipient, then try again.
        </p>
      )}

      <div className="mt-5">
        {wrongChain ? (
          switchButton
        ) : (
          <button type="button" onClick={() => setStage('review')} disabled={!canReview} className="btn-primary">
            Review transfer
          </button>
        )}
      </div>
    </div>
  )
}
