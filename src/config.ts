/**
 * wagmi configuration: Arc Mainnet only, injected wallets (MetaMask and compatible).
 * Built with Arc Studio — https://studio.arc.io
 */

import { http, createConfig } from 'wagmi'
import { injected } from 'wagmi/connectors'
import { registerChain } from './tracing'
import { arcMainnet, RPC_URL } from './lib/arc'

// Pre-register chain RPC URLs so trace events show correct chain names immediately
registerChain(arcMainnet.id, RPC_URL)

export const config = createConfig({
  chains: [arcMainnet],
  connectors: [injected()],
  transports: {
    [arcMainnet.id]: http(RPC_URL, { retryCount: 5, retryDelay: 500 }),
  },
})
