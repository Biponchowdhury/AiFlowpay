import { useQuery } from '@tanstack/react-query'
import { ARC_CHAIN_ID, RPC_URL } from '@/lib/arc'

/** Confirms the configured RPC really serves Arc Mainnet (chain ID 5042). */
export function useRpcCheck() {
  return useQuery({
    queryKey: ['rpc-chain-id', RPC_URL],
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async () => {
      const response = await fetch(RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      })
      const json = (await response.json()) as { result?: string }
      const chainId = json.result ? Number.parseInt(json.result, 16) : NaN
      return { chainId, ok: chainId === ARC_CHAIN_ID }
    },
  })
}
