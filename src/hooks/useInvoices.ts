import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { parseAmount } from '@/onchain-money'
import { ARC_CHAIN_ID } from '@/lib/arc'
import { loadInvoices, newRef, refFromInput, saveInvoices, type Invoice } from '@/lib/invoice'
import { useTransfers } from '@/hooks/useTransfers'

export interface InvoicePayment {
  hash: `0x${string}`
  payer: Address
  timestamp?: number
}

const inputCache = new Map<string, string | undefined>()

/**
 * Invoices live in the merchant's browser. An invoice is "paid" only when a real
 * incoming USDC transfer of the exact amount carries that invoice's reference.
 */
export function useInvoices() {
  const { address } = useAccount()
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })
  // Saved invoices for the connected wallet; edits are kept in `edited` until the wallet changes.
  const [edited, setEdited] = useState<{ owner: string; list: Invoice[] }>()
  const invoices = useMemo(() => {
    if (!address) return []
    return edited?.owner === address ? edited.list : loadInvoices(address)
  }, [address, edited])

  const create = useCallback(
    (amount: string, memo: string) => {
      if (!address) return
      const next = [{ ref: newRef(), amount, memo, createdAt: Date.now() }, ...invoices]
      saveInvoices(address, next)
      setEdited({ owner: address, list: next })
    },
    [address, invoices],
  )

  const remove = useCallback(
    (ref: string) => {
      if (!address) return
      const next = invoices.filter((invoice) => invoice.ref !== ref)
      saveInvoices(address, next)
      setEdited({ owner: address, list: next })
    },
    [address, invoices],
  )

  const history = useTransfers(address)
  const pages = history.data?.pages

  // Incoming transfers whose amount equals an invoice amount are the only ones worth inspecting.
  const candidates = useMemo(() => {
    const wanted = new Set<string>()
    for (const invoice of invoices) {
      try {
        wanted.add(parseAmount(ARC_CHAIN_ID, invoice.amount).raw.toString())
      } catch {
        // Ignore a malformed stored amount.
      }
    }
    return (pages ?? [])
      .flatMap((page) => page.transfers)
      .filter((t) => t.direction === 'received' && wanted.has(t.value.toString()))
  }, [pages, invoices])

  const hashKey = candidates.map((t) => t.hash).join(',')
  const payments = useQuery({
    queryKey: ['invoice-payments', address, hashKey],
    enabled: !!client && candidates.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const found: Record<string, InvoicePayment> = {}
      for (const transfer of candidates) {
        let ref = inputCache.get(transfer.hash)
        if (!inputCache.has(transfer.hash)) {
          const tx = await client?.getTransaction({ hash: transfer.hash })
          ref = tx ? refFromInput(tx.input) : undefined
          inputCache.set(transfer.hash, ref)
        }
        if (ref && !found[ref]) {
          found[ref] = { hash: transfer.hash, payer: transfer.from, timestamp: transfer.timestamp }
        }
      }
      return found
    },
  })

  return {
    invoices,
    create,
    remove,
    paid: payments.data ?? {},
    checking: history.isLoading || payments.isFetching,
    historyError: history.isError || payments.isError,
    scannedFromTimestamp: pages?.[pages.length - 1]?.scannedFromTimestamp,
  }
}
