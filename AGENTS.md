# AiFlowpay

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

AiFlowpay: send and receive USDC on Arc Mainnet. Transfers call the existing USDC contract directly; no custom contract exists or is deployed. History is read from USDC Transfer events over RPC in 9,000-block windows, one window at a time (the public RPC rate-limits bursts).

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc Mainnet (Chain ID: 5042, built from `@/onchain-facts` in `src/lib/arc.ts`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Mainnet; also the gas token)
- Toasts: Sonner

## Merchant gateway

No backend and no contract. An invoice is a payment link (`?to&amount&ref&memo`). Payers send a normal USDC transfer with an 12-byte tag (`AFPY` + 8-byte ref) appended to the calldata; the USDC contract ignores trailing bytes (estimateGas verified on mainnet RPC). Paid status = an incoming transfer of the exact amount whose tx input carries the ref. Invoices live in localStorage per wallet. Scanning depth is limited by the history window.

## Payment splitter

No contract. Percentages (2 decimals, basis points) split one total into per-recipient raw amounts (`src/lib/split.ts`, leftover dust goes to the largest share). Payouts are sequential ERC-20 transfers, each wallet-approved; partial failure is resumable and an unconfirmed result blocks auto-retry to avoid double pay. An atomic one-transaction splitter would need a contract the user deploys to mainnet themselves.

## Swap

Circle App Kit (`@circle-fin/app-kit`, lazy-loaded) swaps keyless from the user's browser wallet via the viem provider adapter; no API key. On Arc the service accepts only USDC, EURC and cirBTC. Estimates verified against the live service; swaps are never auto-executed. EURC/cirBTC addresses live in `.env` as VITE_ARC_EURC_ADDRESS / VITE_ARC_CIRBTC_ADDRESS (symbol and decimals verified onchain: EURC 6, cirBTC 8).

## Bridge

Circle App Kit `bridge()` (CCTP, lazy-loaded) from the user's browser wallet via the viem provider adapter, keyless. Chains come from `kit.getSupportedChains()` (EVM mainnets with CCTP). Destination uses the Forwarding Service (`useForwarder: true`, recipient = connected address) so the user never signs on the destination chain. The wallet is switched to the source chain (adds the chain if unknown) only on the Bridge click; failed transfers resume with `retryBridge`, never a new bridge. Quotes verified live (Arc to Base/Ethereum, Base to Arc).

## Assistant

Rule-based (no LLM, no backend, no API key): `src/lib/assistant.ts` parses commands into an `Action`; `AssistantPanel` shows the plan and an explicit button that navigates to the real form with prefilled props (panels are remounted via `key={prefill.nonce}`). It never submits transactions. A true LLM assistant would need a server route holding a provider key.

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```
