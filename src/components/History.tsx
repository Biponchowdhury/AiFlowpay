import { useEffect, useMemo, useRef } from 'react'
import { useAccount } from 'wagmi'
import { ArrowDownLeft, ArrowUpRight, ExternalLink, Loader2, RefreshCw, Repeat } from 'lucide-react'
import { addressUrl, txUrl } from '@/lib/arc'
import { formatDateTime, shortAddress, shortHash } from '@/lib/format'
import { displayUsdc, usdcFromRaw } from '@/lib/usdc'
import { useTransfers, type UsdcTransfer } from '@/hooks/useTransfers'
import { useUsdcBalance } from '@/hooks/useUsdcBalance'

export type HistoryFilter = 'all' | 'sent' | 'received'

interface Props {
  title: string
  filter: HistoryFilter
  /** Show only the newest N rows and a link to the full activity page. */
  limit?: number
  onViewAll?: () => void
}

function Row({ transfer }: { transfer: UsdcTransfer }) {
  const received = transfer.direction === 'received'
  const self = transfer.direction === 'self'
  const counterparty = received ? transfer.from : transfer.to
  const Icon = self ? Repeat : received ? ArrowDownLeft : ArrowUpRight
  const color = self ? 'var(--muted)' : received ? 'var(--success)' : 'var(--ink)'

  return (
    <li className="inner flex items-start gap-3 p-3.5">
      <span
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full"
        style={{ background: 'var(--surface-muted)', color }}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold">{self ? 'Sent to self' : received ? 'Received' : 'Sent'}</span>
          <span className="display text-base font-bold tabular-nums" style={{ color }}>
            {self ? '' : received ? '+' : '-'}
            {displayUsdc(usdcFromRaw(transfer.value))} <span className="text-xs font-medium">USDC</span>
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-3 text-xs" style={{ color: 'var(--muted)' }}>
          <a
            href={addressUrl(counterparty)}
            target="_blank"
            rel="noopener noreferrer"
            title={counterparty}
            className="mono hover:underline"
          >
            {self ? 'Your wallet' : received ? 'From' : 'To'} {shortAddress(counterparty)}
          </a>
          <span
            className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{ background: 'rgba(26,128,71,0.1)', color: 'var(--success)' }}
          >
            Confirmed
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-3 text-xs" style={{ color: 'var(--subtle)' }}>
          <span>{formatDateTime(transfer.timestamp)}</span>
          <a
            href={txUrl(transfer.hash)}
            target="_blank"
            rel="noopener noreferrer"
            title={transfer.hash}
            className="mono inline-flex items-center gap-1 hover:underline"
          >
            {shortHash(transfer.hash)} <ExternalLink className="size-3" />
          </a>
        </div>
      </div>
    </li>
  )
}

export function History({ title, filter, limit, onViewAll }: Props) {
  const { address } = useAccount()
  const { amount } = useUsdcBalance()
  const query = useTransfers(address)
  const { refetch } = query

  // Pick up new incoming or outgoing transfers when the live balance changes.
  const balanceKey = amount?.raw.toString()
  const lastKey = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (balanceKey === undefined) return
    if (lastKey.current !== undefined && lastKey.current !== balanceKey) void refetch()
    lastKey.current = balanceKey
  }, [balanceKey, refetch])

  const pages = query.data?.pages
  const transfers = useMemo(() => {
    const all = (pages ?? []).flatMap((page) => page.transfers)
    const unique = new Map(all.map((t) => [t.id, t]))
    return [...unique.values()]
      .filter((t) =>
        filter === 'received' ? t.direction !== 'sent' : filter === 'sent' ? t.direction !== 'received' : true,
      )
      .sort((a, b) =>
        a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber > b.blockNumber ? -1 : 1,
      )
  }, [pages, filter])

  const visible = limit ? transfers.slice(0, limit) : transfers
  const last = pages?.[pages.length - 1]
  const searchedSince = last?.scannedFromTimestamp ? formatDateTime(last.scannedFromTimestamp) : undefined
  const busy = query.isFetching

  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="display text-lg font-bold">{title}</h2>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={busy}
          className="flex size-9 items-center justify-center rounded-full disabled:opacity-40"
          style={{ color: 'var(--subtle)' }}
          aria-label="Refresh history"
        >
          <RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {query.isError && (
        <div className="inner mb-3 p-3 text-sm" style={{ color: 'var(--danger)' }}>
          Could not load transactions from Arc Mainnet. Check your connection and refresh.
        </div>
      )}

      {query.isLoading && (
        <div className="flex items-center justify-center gap-2 py-8 text-sm" style={{ color: 'var(--muted)' }}>
          <Loader2 className="size-4 animate-spin" /> Reading Arc Mainnet...
        </div>
      )}

      {!query.isLoading && transfers.length === 0 && !query.isError && (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--muted)' }}>
          {filter === 'received'
            ? 'No incoming USDC found yet.'
            : filter === 'sent'
              ? 'No sent USDC found yet.'
              : 'No USDC transfers found yet.'}
        </p>
      )}

      {visible.length > 0 && (
        <ul className="space-y-2.5">
          {visible.map((transfer) => (
            <Row key={transfer.id} transfer={transfer} />
          ))}
        </ul>
      )}

      {!query.isLoading && last && (
        <div className="mt-4 text-center">
          <p className="text-xs" style={{ color: 'var(--subtle)' }}>
            {searchedSince ? `Searched back to ${searchedSince}.` : 'Searched recent blocks.'}
          </p>
          {limit && onViewAll && (
            <button type="button" onClick={onViewAll} className="btn-ghost mt-2">
              View all activity
            </button>
          )}
          {!limit && query.hasNextPage && (
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
              className="btn-ghost mt-2"
            >
              {query.isFetchingNextPage ? <Loader2 className="size-4 animate-spin" /> : null}
              Search older transactions
            </button>
          )}
        </div>
      )}
    </section>
  )
}
