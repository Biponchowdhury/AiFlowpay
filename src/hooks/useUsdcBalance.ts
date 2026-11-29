import { useAccount, useReadContract } from 'wagmi'
import { erc20Abi } from 'viem'
import { Amount, usdcDecimalsFor } from '@/onchain-money'
import { ARC_CHAIN_ID, USDC_ADDRESS } from '@/lib/arc'

/**
 * The single USDC balance (ERC-20 view, 6 decimals). On Arc this is the same
 * pool that pays gas, so it is never shown or summed with a native balance.
 */
export function useUsdcBalance() {
  const { address } = useAccount()
  const query = useReadContract({
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: ARC_CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 10_000 },
  })

  const amount =
    query.data !== undefined ? Amount.fromRaw(query.data, usdcDecimalsFor(ARC_CHAIN_ID)) : undefined

  return {
    amount,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  }
}
