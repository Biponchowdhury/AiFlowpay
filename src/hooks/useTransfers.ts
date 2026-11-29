import { useInfiniteQuery } from '@tanstack/react-query'
import { parseAbiItem, type Address, type PublicClient } from 'viem'
import { usePublicClient } from 'wagmi'
import { ARC_CHAIN_ID, USDC_ADDRESS } from '@/lib/arc'

/**
 * Real USDC transfer history, read straight from Arc Mainnet's USDC contract
 * Transfer events through the RPC. The explorer API is not available to
 * browsers, and the RPC limits how many blocks one query may cover, so the
 * chain is scanned backwards in windows. Nothing here is mocked.
 */

const TRANSFER_EVENT = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')

const CHUNK_BLOCKS = 9000n
const CHUNKS_PER_PAGE = 12
// The public RPC rate-limits bursts, so scan one window (two queries) at a time.
const PARALLEL_CHUNKS = 1
const ENOUGH_RESULTS = 10

export interface UsdcTransfer {
  id: string
  hash: `0x${string}`
  blockNumber: bigint
  logIndex: number
  from: Address
  to: Address
  value: bigint
  direction: 'sent' | 'received' | 'self'
  timestamp?: number
}

export interface TransferPage {
  transfers: UsdcTransfer[]
  /** Oldest block covered so far. */
  scannedFrom: bigint
  scannedFromTimestamp?: number
  /** Where the next page continues, or undefined when genesis was reached. */
  nextToBlock?: bigint
}

const blockTimestamps = new Map<string, number>()

async function timestampOf(client: PublicClient, blockNumber: bigint): Promise<number | undefined> {
  const key = blockNumber.toString()
  const cached = blockTimestamps.get(key)
  if (cached !== undefined) return cached
  try {
    const block = await client.getBlock({ blockNumber })
    const ts = Number(block.timestamp)
    blockTimestamps.set(key, ts)
    return ts
  } catch {
    return undefined
  }
}

async function scanPage(client: PublicClient, me: Address, startBlock?: bigint): Promise<TransferPage> {
  let cursor = startBlock ?? (await client.getBlockNumber())
  const found = new Map<string, UsdcTransfer>()
  let scannedChunks = 0

  while (cursor >= 0n && scannedChunks < CHUNKS_PER_PAGE && found.size < ENOUGH_RESULTS) {
    const ranges: Array<{ from: bigint; to: bigint }> = []
    for (let i = 0; i < PARALLEL_CHUNKS && cursor >= 0n; i += 1) {
      const from = cursor - CHUNK_BLOCKS + 1n > 0n ? cursor - CHUNK_BLOCKS + 1n : 0n
      ranges.push({ from, to: cursor })
      cursor = from - 1n
    }

    const results = await Promise.all(
      ranges.flatMap((range) => [
        client.getLogs({
          address: USDC_ADDRESS,
          event: TRANSFER_EVENT,
          args: { from: me },
          fromBlock: range.from,
          toBlock: range.to,
        }),
        client.getLogs({
          address: USDC_ADDRESS,
          event: TRANSFER_EVENT,
          args: { to: me },
          fromBlock: range.from,
          toBlock: range.to,
        }),
      ]),
    )
    scannedChunks += ranges.length

    for (const log of results.flat()) {
      const { from, to, value } = log.args
      if (!from || !to || value === undefined || log.blockNumber === null || log.logIndex === null) continue
      const id = `${log.transactionHash}-${log.logIndex}`
      if (found.has(id)) continue
      const isFrom = from.toLowerCase() === me.toLowerCase()
      const isTo = to.toLowerCase() === me.toLowerCase()
      found.set(id, {
        id,
        hash: log.transactionHash,
        blockNumber: log.blockNumber,
        logIndex: log.logIndex,
        from,
        to,
        value,
        direction: isFrom && isTo ? 'self' : isFrom ? 'sent' : 'received',
      })
    }
  }

  const scannedFrom = cursor + 1n
  const transfers = [...found.values()]
  const uniqueBlocks = [...new Set(transfers.map((t) => t.blockNumber))]
  const byBlock = new Map<string, number | undefined>()
  for (let i = 0; i < uniqueBlocks.length; i += 3) {
    const group = uniqueBlocks.slice(i, i + 3)
    const stamps = await Promise.all(group.map((b) => timestampOf(client, b)))
    group.forEach((b, j) => byBlock.set(b.toString(), stamps[j]))
  }
  for (const transfer of transfers) transfer.timestamp = byBlock.get(transfer.blockNumber.toString())

  return {
    transfers,
    scannedFrom,
    scannedFromTimestamp: await timestampOf(client, scannedFrom),
    nextToBlock: cursor >= 0n ? cursor : undefined,
  }
}

export function useTransfers(address?: Address) {
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })

  return useInfiniteQuery({
    queryKey: ['usdc-transfers', address],
    enabled: !!address && !!client,
    initialPageParam: undefined as bigint | undefined,
    queryFn: async ({ pageParam }) => {
      if (!client || !address) throw new Error('Wallet not ready')
      return scanPage(client, address, pageParam)
    },
    getNextPageParam: (last) => last.nextToBlock,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  })
}
