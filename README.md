# Agentic Wallets for AI Agents (Solana Devnet Scaffold)

This repository is a submission-ready scaffold for the Superteam DeFi challenge: **Agentic Wallets for AI Agents**.

## Features

- Programmatic wallet creation
- Automated transaction signing
- SOL transfers with memo-attached actions (for traceability)
- Multi-agent simulation harness (supports 1-20 agents)
- Optional SPL token protocol helpers
- Secure local key storage with optional passphrase encryption
- **Live Observer UI:** A premium black-and-white monochrome dashboard to monitor agent activity and balances in real-time.
- **Interactive Simulation Controls:** Dynamically start, configure, and safely cancel autonomous trading loops from the dashboard.
- **Single-Agent Sandbox:** Support for isolating and testing custom prompts on a single agent before scaling up to complex economies.

## Challenge Requirement Mapping

- Working agentic wallet:
  - Create wallet programmatically: `AgentWallet.fromKeystore(...)`
  - Sign transactions automatically: `AgentWallet.transferSol(...)`
  - Hold SOL/SPL tokens: wallet + `SplTokenProtocol`
  - Interact with test protocol: SOL transfer + memo program, SPL token helpers
  - Execute real DEX swaps: Jupiter v6 API integration (`JupiterSwapProtocol`)
  - Secure withdrawal: `wallet:drain` sends all funds to a pre-authorized cold wallet
- Deep dive explanation: `docs/DEEP_DIVE.md` (template included)
- Open-source code + clear setup: this repo + quickstart below
- `SKILLS.md` for agents: included
- Devnet prototype: CLI defaults to Solana devnet

## Project Structure

```text
.
├── src
│   ├── agents
│   │   ├── agentOrchestrator.ts
│   │   ├── decisionEngine.ts
│   │   ├── openClawDecisionEngine.ts
│   │   ├── guardrails.ts
│   │   └── scriptedAgent.ts
│   ├── core
│   │   ├── config.ts
│   │   ├── logger.ts
│   │   └── solana.ts
│   ├── agentRuntime.ts
│   ├── dashboardData.ts
│   ├── protocols
│   │   ├── jupiterSwapProtocol.ts
│   │   ├── solTransferProtocol.ts
│   │   └── splTokenProtocol.ts
│   ├── security
│   │   └── keystore.ts
│   ├── wallet
│   │   └── agentWallet.ts
│   ├── cli.ts
│   ├── server.ts
│   └── types.ts
├── web
│   ├── app.js
│   ├── index.html
│   └── styles.css
├── docs
│   └── DEEP_DIVE.md
├── scripts
│   └── run_demo.sh
├── SKILLS.md
├── .env.example
├── package.json
└── tsconfig.json
```

## Prerequisites

- Node.js 20+
- npm 10+

## Setup

1. Install dependencies:

```bash
npm install
```

2. Configure environment:

```bash
cp .env.example .env
```

3. (Optional) set encrypted keystore passphrase in `.env`:

```env
AGENT_KEYSTORE_PASSPHRASE=your-strong-passphrase
```

## Quickstart Commands

Create a wallet:

```bash
npm run wallet:create -- --id agent-1
```

Check balance:

```bash
npm run wallet:balance -- --id agent-1
```

Request devnet airdrop:

```bash
npm run wallet:airdrop -- --id agent-1 --sol 1
```

Run multi-agent demo (OpenClaw agent layer by default):

```bash
npm run demo -- --agents 3 --rounds 3 --airdrop 1 --transfer 0.001 --retain 0.01
```

Run demo with explicit OpenClaw selection:

```bash
npm run demo -- --agents 3 --rounds 3 --engine openclaw
```

Run demo with an operator prompt for OpenClaw:

```bash
npm run demo -- --agents 3 --rounds 3 --engine openclaw --agent-prompt "Prefer conservative trades and avoid frequent selling."
```

Run demo with local threshold fallback only:

```bash
npm run demo -- --agents 3 --rounds 3 --engine threshold
```

Run demo with explicit guardrails:

```bash
npm run demo -- --agents 3 --rounds 3 --min-floor 0.01 --max-daily-spend 0.01 --allow-targets agent-2,agent-3
```

Or use helper script:

```bash
./scripts/run_demo.sh
```

Run frontend dashboard:

```bash
npm run ui
```

Then open:

```text
http://localhost:4173
```

The dashboard run form includes an **Agent Prompt** field to steer OpenClaw decisions per run.

Run a real Jupiter swap (mainnet-beta):

```bash
npm run swap:real -- --id agent-1 --input SOL --output USDC --amount 1000000
```

Securely withdraw all funds to your pre-configured cold wallet:

```bash
# Set OWNER_COLD_WALLET_ADDRESS in .env first
npm run wallet:drain -- --id agent-1 --confirm
```

Run scripted DeFi protocol harness (trading bot + liquidity provider roles):

```bash
npm run defi:harness -- --agents 2 --rounds 3 --trade 0.001
```

## Security Notes

- Keypairs are saved under `.keystore/`.
- With `AGENT_KEYSTORE_PASSPHRASE` set, secret keys are encrypted at rest using AES-256-GCM.
- `.keystore/*.json` is git-ignored.
- This is a devnet scaffold; do not use unreviewed code for mainnet funds.

## OpenClaw Integration

- Decision-engine plug point supports `openclaw` (default) and `threshold`.
- Configure in `.env` or via CLI:
  - `DECISION_ENGINE=openclaw`
  - `OPENCLAW_BIN=openclaw`
  - `OPENCLAW_TIMEOUT_MS=45000`
  - `OPENCLAW_THINKING=low`
- Runtime fallback: if OpenClaw errors or returns invalid JSON, the agent falls back to threshold policy.
- Before first run, complete OpenClaw setup:
  - `openclaw onboarding`

## Guardrails

- `MIN_BALANCE_FLOOR_SOL`: blocks transfers that would push wallet below floor.
- `MAX_DAILY_SPEND_SOL`: per-agent UTC daily SOL spending cap.
- `ALLOWED_TARGET_AGENT_IDS`: comma-separated target agent IDs, or `*` for all.
- All guardrails are enforced at runtime in `ScriptedAgent` before transaction execution.

## Scripted DeFi Harness

- Adds an autonomous trade loop against a test protocol pool wallet (`defi-pool`).
- Simulates local AI roles:
  - `trading_bot`: signal-driven buy/sell behavior
  - `liquidity_provider`: periodic liquidity-style behavior
- Supports multiple agents, each with independent wallets and on-chain transaction signatures.

## Next Build Steps (Recommended)

- Add richer agent policy logic (price signals, risk limits, strategy plugins).
- Add protocol adapters for target DeFi integrations.
- Add deterministic tests and simulation fixtures.
- Add observability (structured logs + metrics) for multi-agent runs.

## License

MIT
