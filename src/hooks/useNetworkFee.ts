import { useQuery } from '@tanstack/react-query'
import { erc20Abi, type Address } from 'viem'
import { usePublicClient } from 'wagmi'
import { Amount, gasTokenDecimalsFor } from '@/onchain-money'
import { ARC_CHAIN_ID, USDC_ADDRESS } from '@/lib/arc'
import { encodeInvoiceTransfer } from '@/lib/invoice'

interface Params {
  from?: Address
  to?: Address
  /** Raw USDC (6-decimal) amount used for the gas estimate. */
  raw?: bigint
  /** Invoice reference appended to the calldata (merchant checkout). */
  invoiceRef?: string
  enabled: boolean
}

/**
 * Estimates the real network fee of a USDC transfer: gas from the node for the
 * exact call, times the current gas price. The fee is paid in USDC (18-decimal
 * native view of the same pool).
 */
export function useNetworkFee({ from, to, raw, invoiceRef, enabled }: Params) {
  const client = usePublicClient({ chainId: ARC_CHAIN_ID })

  return useQuery({
    queryKey: ['network-fee', from, to, raw?.toString(), invoiceRef],
    enabled: enabled && !!client && !!from && !!to && raw !== undefined,
    staleTime: 15_000,
    retry: 1,
    queryFn: async () => {
      if (!client || !from || !to || raw === undefined) throw new Error('Missing fee inputs')
      const gas = invoiceRef
        ? await client.estimateGas({ account: from, to: USDC_ADDRESS, data: encodeInvoiceTransfer(to, raw, invoiceRef) })
        : await client.estimateContractGas({
            account: from,
            address: USDC_ADDRESS,
            abi: erc20Abi,
            functionName: 'transfer',
            args: [to, raw],
          })
      const gasPrice = await client.getGasPrice()
      return { gas, gasPrice, fee: Amount.fromRaw(gas * gasPrice, gasTokenDecimalsFor(ARC_CHAIN_ID)) }
    },
  })
}
