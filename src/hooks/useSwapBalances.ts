import { useAccount, useReadContracts } from 'wagmi'
import { erc20Abi } from 'viem'
import { Amount } from '@/onchain-money'
import { ARC_CHAIN_ID } from '@/lib/arc'
import { SWAP_TOKENS, type SwapSymbol } from '@/lib/swapTokens'

/** Balances of the swappable tokens (ERC-20 views). USDC here is the same pool that pays gas. */
export function useSwapBalances() {
  const { address } = useAccount()
  const query = useReadContracts({
    contracts: SWAP_TOKENS.map((token) => ({
      address: token.address,
      abi: erc20Abi,
      functionName: 'balanceOf' as const,
      args: [address!] as const,
      chainId: ARC_CHAIN_ID,
    })),
    query: { enabled: !!address, refetchInterval: 15_000 },
  })

  const balances: Partial<Record<SwapSymbol, Amount>> = {}
  SWAP_TOKENS.forEach((token, i) => {
    const result = query.data?.[i]
    if (result?.status === 'success' && typeof result.result === 'bigint') {
      balances[token.symbol] = Amount.fromRaw(result.result, token.decimals)
    }
  })

  return { balances, isLoading: query.isLoading, refetch: query.refetch }
}
