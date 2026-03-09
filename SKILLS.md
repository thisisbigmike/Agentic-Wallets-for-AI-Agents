# SKILLS.md

## Purpose

This repository implements an agentic wallet prototype on Solana devnet. AI agents or automation scripts should use this file to understand system boundaries and safe operation patterns.

## Capabilities

- Programmatically create/load agent wallets from local keystore.
- Auto-sign SOL transfer transactions (with memo metadata).
- Run multi-agent simulation rounds where each agent executes policy decisions.
- Run policy decisions via OpenClaw-backed engine (primary) with threshold fallback.
- Use optional SPL token helper methods for minting/transfers in devnet experiments.
- Execute real token swaps via Jupiter v6 API on Solana mainnet-beta.
- Securely drain all agent funds to a pre-authorized cold wallet address.
- Enforce runtime guardrails: minimum balance floor, daily spend cap, and target allowlist.
- Observe wallet actions in a local dashboard with live event stream and run controls.
- Run a scripted DeFi harness with local AI roles and a protocol pool wallet.

## Architecture

- `src/security/keystore.ts`
  - Persistent key management.
  - Optional AES-256-GCM encryption when `AGENT_KEYSTORE_PASSPHRASE` is set.
- `src/wallet/agentWallet.ts`
  - Wallet abstraction for balance checks, airdrops, and signed transfers.
- `src/agents/decisionEngine.ts`
  - Stateless decision policy interface and threshold fallback strategy.
- `src/agents/openClawDecisionEngine.ts`
  - OpenClaw-backed decision engine that returns JSON policy actions.
- `src/agents/scriptedAgent.ts`
  - Agent runtime that converts decisions into protocol actions.
- `src/agents/agentOrchestrator.ts`
  - Multi-agent coordination and round execution.
- `src/protocols/*`
  - Protocol-facing actions (SOL transfers, SPL-token helpers, and Jupiter swaps).
- `src/protocols/jupiterSwapProtocol.ts`
  - Jupiter v6 API integration for real token swaps (quote + execute).

## Operational Rules

- Default network is Solana devnet.
- Keep private keys local; never print raw secret keys.
- Prefer passphrase-encrypted keystore for shared environments.
- Keep guardrails enabled for demos: floor, daily cap, and target allowlist.
- Treat this scaffold as a starting point; perform full security review before production use.

## Runbook

- Create wallet: `npm run wallet:create -- --id agent-1`
- Airdrop: `npm run wallet:airdrop -- --id agent-1 --sol 1`
- OpenClaw onboarding: `openclaw onboarding`
- Demo simulation (OpenClaw default): `npm run demo -- --agents 3 --rounds 3`
- Demo with explicit guardrails: `npm run demo -- --agents 3 --rounds 3 --min-floor 0.01 --max-daily-spend 0.01 --allow-targets agent-2,agent-3`
- Threshold-only simulation: `npm run demo -- --agents 3 --rounds 3 --engine threshold`
- Scripted DeFi harness: `npm run defi:harness -- --agents 2 --rounds 3 --trade 0.001`
- Real Jupiter swap (mainnet): `npm run swap:real -- --id agent-1 --input SOL --output USDC --amount 1000000`
- Secure withdrawal: `npm run wallet:drain -- --id agent-1 --confirm`
- Dashboard UI: `npm run ui` and open `http://localhost:4173`

## Extension Points

- Tune `src/agents/openClawDecisionEngine.ts` prompt and validation for strategy-specific policies.
- Add additional protocol adapters under `src/protocols/`.
- Add test harnesses and CI checks for deterministic behavior.
