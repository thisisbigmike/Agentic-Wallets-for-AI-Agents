# 🤖 Agentic Wallets for AI Agents (Solana Devnet Scaffold) 

This repository is a submission-ready scaffold for the Superteam DeFi challenge: **Agentic Wallets for AI Agents**. It empowers AI agents with secure, programmatic Solana wallets, allowing them to autonomously trade, hold assets, and interact with DeFi protocols.

Driven by an **[OpenClaw](https://github.com/openclaw/openclaw)** decision engine powered by the blazing-fast **[Groq](https://groq.com/) LLM**, this project simulates complex multi-agent economies where agents dynamically decide when to interact with smart contracts on the Solana Devnet.

---

## ✨ Key Features

- **🧠 Groq-Powered AI Agents:** Out-of-the-box integration with the OpenClaw decision engine utilizing Groq's `llama3-70b-8192` model for high-performance, intelligent DeFi decision making.
- **👛 Programmatic Agent Wallets:** Automatic, on-the-fly creation and funding of Solana wallets for an unlimited number of agents.
- **🛡️ Secure Withdrawal (Cold Wallet Drain):** A robust zero-trust withdrawal mechanism (`wallet:drain`) that instantly sweeps all agent funds to a pre-authorized, offline cold wallet—preventing unauthorized access by hackers.
- **⚙️ Automated Transactions:** Automated SOL base layer and SPL token transfers with memo-attached actions for precise on-chain traceability.
- **🔗 Real DEX Swaps:** Native integration with the **Jupiter v6 API** for seamless routing and token swaps (`JupiterSwapProtocol`).
- **📊 Multi-Agent Simulation Harness:** Execute scalable simulations for an economy of 1 to 20+ agents concurrently interacting in a sandbox environment.
- **🔐 Secure Local Keystore:** Enterprise-grade AES-256-GCM encryption for agent keypairs resting in the local file system. 
- **👁️ Live Observer Dashboard:** A premium, monochrome UI to monitor real-time agent activity, balances, and decision logs.
- **🎮 Interactive Simulation Controls:** Dynamically start, configure, provide prompt instructions, and safely cancel autonomous trading loops directly from the dashboard.

---

## 🏆 Challenge Requirement Mapping

This scaffold completely addresses the core hackathon requirements:

1. **Working agentic wallet:**
   - 🛠️ *Create wallet programmatically:* `AgentWallet.fromKeystore(...)`
   - ✍️ *Sign transactions automatically:* `AgentWallet.transferSol(...)`
   - 💰 *Hold SOL/SPL tokens:* Core wallet engine + `SplTokenProtocol`
   - ⚡ *Interact with test protocol:* SOL transfer + memo program, SPL token helpers
   - 🪐 *Execute real DEX swaps:* Jupiter v6 API integration (`JupiterSwapProtocol`)
   - 🔒 *Secure withdrawal:* `wallet:drain` sends all funds to a pre-authorized cold wallet (`OWNER_COLD_WALLET_ADDRESS`)
2. **Deep dive explanation:** Found in `docs/DEEP_DIVE.md` (template included)
3. **Open-source & clear setup:** This codebase + the quickstart guide below.
4. **Agent Skills Definition:** Documented fully in `SKILLS.md`.
5. **Robust Devnet Prototype:** Complete CLI tooling defaulting to Solana devnet.

---

## 📁 Project Structure

```text
.
├── src
│   ├── agents
│   │   ├── agentOrchestrator.ts        # Manage multiple concurrent agents
│   │   ├── decisionEngine.ts           # Interfaces for AI abstraction
│   │   ├── openClawDecisionEngine.ts   # Groq-powered implementation
│   │   ├── guardrails.ts               # Transaction velocity & spending limits
│   │   └── scriptedAgent.ts            # Baseline script-runner behavior
│   ├── core
│   │   ├── config.ts                   # Environment configurations
│   │   ├── logger.ts                   # Standardized stdout formatting
│   │   └── solana.ts                   # Devnet RPC connection pooling
│   ├── agentRuntime.ts                 # CLI entrypoint runner
│   ├── dashboardData.ts                # Observers & state management for UI
│   ├── protocols
│   │   ├── jupiterSwapProtocol.ts      # Mainnet-beta DEX swap logic
│   │   ├── solTransferProtocol.ts      # Native transfers with memos
│   │   └── splTokenProtocol.ts         # SPL program interactions
│   ├── security
│   │   └── keystore.ts                 # Local AES-256-GCM encrypted persistence
│   ├── wallet
│   │   └── agentWallet.ts              # Wallet abstractions & signers
│   ├── cli.ts                          # Command-line interface logic
│   ├── server.ts                       # UI Dashboard server
│   └── types.ts
├── web
│   ├── app.js                          # Dashboard reactivity
│   ├── index.html                      # Monochrome live dashboard
│   └── styles.css
├── docs
│   └── DEEP_DIVE.md
├── scripts
│   └── run_demo.sh                     # Quick execution script
├── SKILLS.md                           # AI capabilities and context
├── .env.example
├── package.json
└── tsconfig.json
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js:** v20 or newer
- **npm:** v10 or newer
- **Groq API Key:** For powering the OpenClaw decision engine ([Get it here](https://console.groq.com/keys)).

### Installation Setup

1. **Install all dependencies:**
   ```bash
   npm install
   ```

2. **Configure your environment based on the example:**
   ```bash
   cp .env.example .env
   ```

3. **Populate keys and limits in `.env`:**
   ```env
   # Core Integrations
   LLM_PROVIDER=groq
   LLM_MODEL=llama3-70b-8192
   GROQ_API_KEY=your_groq_api_key_here
   
   # Security
   OWNER_COLD_WALLET_ADDRESS=your_cold_wallet_address_here
   AGENT_KEYSTORE_PASSPHRASE=optional_strong_passphrase
   ```

---

## 💻 Quickstart Commands

This repository exposes an intuitive CLI to orchestrate wallets, query blocks, and simulate economies.

### Wallet Management

**Create a new agent wallet:**
```bash
npm run wallet:create -- --id agent-1
```

**Check wallet balance:**
```bash
npm run wallet:balance -- --id agent-1
```

**Request devnet SOL airdrop:**
```bash
npm run wallet:airdrop -- --id agent-1 --sol 1
```

**🔒 Securely withdraw all funds to your cold wallet (Zero-Trust Security):**
> *Requires `OWNER_COLD_WALLET_ADDRESS` properly set in `.env`*
```bash
npm run wallet:drain -- --id agent-1 --confirm
```

---

### Economy Simulations & Dashboards

**▶️ Run multi-agent demo (Groq / OpenClaw engine by default):**
```bash
npm run demo -- --agents 3 --rounds 3 --airdrop 1 --transfer 0.001 --retain 0.01
```

**🧠 Run demo with an explicit Agent Operator Prompt:**
```bash
npm run demo -- --agents 3 --rounds 3 --engine openclaw --agent-prompt "Prefer conservative trades and avoid frequent selling."
```

**⚙️ Run demo with explicit spending guardrails in place:**
```bash
npm run demo -- --agents 3 --rounds 3 --min-floor 0.01 --max-daily-spend 0.01 --allow-targets agent-2,agent-3
```

**👁️ Run the frontend dashboard UI:**
```bash
npm run ui
```
*Then visit:* [http://localhost:4173](http://localhost:4173) (or the port logged). The UI allows you to steer OpenClaw decisions and safely stop/start autonomous runs.

---

### External Protocol Integration

**Run a real Jupiter swap (mainnet-beta):**
```bash
npm run swap:real -- --id agent-1 --input SOL --output USDC --amount 1000000
```

**Run scripted DeFi protocol harness (Trading bot & Liquidity Provider roles):**
```bash
npm run defi:harness -- --agents 2 --rounds 3 --trade 0.001
```

---

## 🔒 Security & Guardrails

We enforce high safety standards, so agents can operate dynamically without risking entire treasuries.

- **Encrypted Local Storage:** Keypairs reside under `.keystore/`. If you provide an `AGENT_KEYSTORE_PASSPHRASE`, all underlying secret-keys are AES-256-GCM encrypted prior to hitting the disk.
- **Cold Wallet Backups:** The `wallet:drain` tool protects against rogue AI behavior.
- **Runtime Policies:**
  - `MIN_BALANCE_FLOOR_SOL`: Prevent any transfers that would deplete reserves below critical limits.
  - `MAX_DAILY_SPEND_SOL`: Configurable strict caps on daily SOL expenditures.
  - `ALLOWED_TARGET_AGENT_IDS`: Whitelist to explicitly determine who this agent is allowed to transact with.
  - All guardrails intercept and evaluate parameters internally via `ScriptedAgent` logic before any transaction propagates.

---

## 🧠 OpenClaw Integration Details

This codebase implements the [OpenClaw](https://github.com/openclaw/openclaw) agentic framework to allow seamless decision-making.

- Pluggable `decision-engine` point supporting both `openclaw` (default structure) and a `threshold` fallback.
- To configure, adjust settings in `.env` or use the CLI params:
  - `DECISION_ENGINE=openclaw`
  - `OPENCLAW_TIMEOUT_MS=45000`
  - `OPENCLAW_THINKING=low`
- **Graceful Fallbacks:** Should OpenClaw fail to reach the LLM endpoint or return an un-parseable JSON response, the agent automatically defaults to conservative `threshold` logic.

## � References & Inspiration

This scaffolding was intentionally built leveraging core Solana architectural patterns:

- **[Solana JSON RPC API](https://solana.com/docs/rpc)**: Agent loops and protocol interactions actively utilize the underlying RPC endpoints natively via `@solana/web3.js` for balance streaming, blockhash fetching, node connection health-checks, and transaction construction.
- **[Solana Wallets Architecture](https://solana.com/wallets)**: Modeled closely after standard wallet behavior, but converted directly into high-speed programmatic signing environments instead of manual UI-based human approvals.
- **[Solana Operators & Infrastructure](https://launch.solana.com/docs/kora/operators)**: Informs the handling of compute limits, prioritization features, and commitment parameters ensuring our agents properly package their TX payload for validators.

## �📄 License
MIT
