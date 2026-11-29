# AiFlowpay

A simple wallet app for sending and receiving USDC on Arc Mainnet, with payment links for merchants. Connect MetaMask or another EVM wallet, send USDC, share your address or a payment request, and see your real USDC transaction history.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Connect an injected wallet, see your address and USDC balance, copy or disconnect
- Detects the connected network and offers a one-click switch to Arc Mainnet
- Send USDC with address and amount checks, a fee estimate, a review screen, and pending, success or failed status with an explorer link
- Receive USDC with a QR code, copy and share, and shareable payment requests
- Merchant gateway: create fixed-amount payment links and QR codes, customers pay USDC straight to your wallet, and each invoice shows as paid once a matching onchain payment arrives. Invoices are stored in your browser only
- Payment splitter: divide one USDC amount between up to 10 wallets by percentage, with a review screen and per-payout progress. Each payout is a separate transfer you approve in your wallet
- Swap USDC, EURC and cirBTC on Arc Mainnet with a live quote, fees, minimum received and slippage control, signed in your own wallet
- Cross-chain USDC bridge between Arc and other CCTP chains (Ethereum, Base, Arbitrum and more) with a live fee quote, automatic delivery on the destination chain, and resume if a step fails
- Payment assistant: type a request like "Send 5 USDC to 0x..." or "Bridge 10 USDC to Base" and it opens the matching form pre-filled. It also answers balance and history questions. It runs in your browser, never sends funds on its own, and you always review and confirm
- Activity page with All, Sent and Received filters, plus a recent-activity preview on Home, read from Arc Mainnet

On Arc, USDC is also the gas token, so there is one USDC balance and network fees are paid from it.

## Tech stack

React, TypeScript, Vite, Tailwind CSS, wagmi, viem, ConnectKit.

## Development

Prerequisites: [Bun](https://bun.sh).

```
bun install
bun run dev
bun run build
bun run check
```

### Environment variables

- `VITE_ARC_EURC_ADDRESS`: EURC token contract address on Arc Mainnet (used by Swap)
- `VITE_ARC_CIRBTC_ADDRESS`: cirBTC token contract address on Arc Mainnet (used by Swap)
- `VITE_ARC_RPC_URL` (optional): override the Arc Mainnet RPC endpoint (https only). The app verifies it reports chain ID 5042 and disables sending if it does not.

## Notes

- The app calls the existing USDC contract directly. No custom smart contract is needed or deployed.
- Transfers use real USDC and cannot be reversed. Review everything independently before relying on this app.
