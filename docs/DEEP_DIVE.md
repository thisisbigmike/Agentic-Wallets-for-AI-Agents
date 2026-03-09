# Deep Dive: Agentic Wallet Design and Security

## 1. System Overview

AI agents on Solana are evolving from passive signal processors into autonomous on-chain actors. To execute trades, manage liquidity, and interact with dApps without manual intervention, each agent needs a wallet it can control directly through code. This project implements that model as an **agentic wallet system** on Solana devnet, where agents can autonomously make policy decisions, sign transactions, and interact with protocols end-to-end.

### Architecture Layers

The system is organized into four clearly separated layers:

```
┌──────────────────────────────────────────────────────────────┐
│                    CLI / Dashboard UI                        │
├──────────────────────────────────────────────────────────────┤
│   Agent Decision Layer                                       │
│   ┌──────────────────┐  ┌────────────────────────────────┐  │
│   │  ThresholdEngine │  │  OpenClawDecisionEngine (AI)    │  │
│   │  (deterministic) │◄─┤  with automatic fallback        │  │
│   └──────────────────┘  └────────────────────────────────┘  │
├──────────────────────────────────────────────────────────────┤
│   Agent Execution Layer                                      │
│   ┌────────────────┐  ┌──────────────────┐  ┌────────────┐ │
│   │ ScriptedAgent  │  │ AgentOrchestrator │  │ Guardrails │ │
│   └────────────────┘  └──────────────────┘  └────────────┘ │
├──────────────────────────────────────────────────────────────┤
│   Wallet & Protocol Layer                                    │
│   ┌──────────────┐  ┌────────────────────┐  ┌────────────┐ │
│   │ AgentWallet  │  │ SolTransferProtocol│  │ SplToken   │ │
│   └──────────────┘  └────────────────────┘  │ Protocol   │ │
│                                              └────────────┘ │
├──────────────────────────────────────────────────────────────┤
│   Security Layer                                             │
│   ┌──────────────────────────────────────────────────────┐  │
│   │  Keystore (AES-256-GCM encrypted, 0o600 permissions) │  │
│   └──────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘
```

**Agent Decision Layer**: A pluggable `DecisionEngine` interface allows swapping between a deterministic threshold-based strategy and an AI-powered OpenClaw engine. The OpenClaw engine sends structured prompts to a local AI runtime and parses JSON responses back into typed decisions with Zod schema validation. If OpenClaw fails or returns invalid output, it automatically falls back to the threshold engine — ensuring the agent always has a decision path.

**Agent Execution Layer**: The `ScriptedAgent` class bridges decisions and wallet operations. It queries the decision engine, enforces guardrails (balance floor, daily spend cap, target allowlist), and then delegates to the protocol layer. The `AgentOrchestrator` schedules multiple agents across rounds in a round-robin peer pairing model.

**Wallet & Protocol Layer**: The `AgentWallet` class wraps a Solana `Keypair` and `Connection`, providing methods for programmatic creation, balance queries, airdrops, and signed transfers with memo metadata for on-chain traceability. Protocol adapters (`SolTransferProtocol`, `SplTokenProtocol`) translate high-level intent into concrete Solana instructions.

**Security Layer**: The keystore module handles persistent key management with optional AES-256-GCM encryption at rest, scrypt-derived keys, and restrictive file permissions (`0o600`).

## 2. Wallet Design

### Programmatic Creation and Loading

Wallets are created and loaded through `AgentWallet.fromKeystore(id, connection)`. Under the hood, this calls `loadOrCreateKeypair()` which:

1. Checks if a keyfile for the given agent ID already exists in `.keystore/`.
2. If not, generates a fresh `Keypair` via `Keypair.generate()` and persists it.
3. If a passphrase is set via `AGENT_KEYSTORE_PASSPHRASE`, the secret key is encrypted before writing to disk.
4. Returns a loaded `AgentWallet` instance ready for on-chain operations.

This means wallet provisioning is fully automatic — an agent only needs an ID string, and the system handles the rest.

### Automated Transaction Signing

The `transferSol()` method assembles a `Transaction` containing:
- A `SystemProgram.transfer` instruction for the SOL amount.
- An optional `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` instruction for on-chain metadata (round number, target agent ID).

The transaction is signed and submitted in a single call via `sendAndConfirmTransaction`, using the agent's internal keypair as the signer. No human approval or external wallet adapter is needed.

### SPL Token Support

The `SplTokenProtocol` class extends the wallet's capabilities to SPL tokens:
- `createDemoMint()`: Creates a new SPL token mint on devnet.
- `mintToWallet()`: Mints tokens to an agent's associated token account (ATA), creating it if needed.
- `transfer()`: Transfers SPL tokens between agent wallets using `transferChecked` for decimal safety.

## 3. Security Considerations

### Key Storage Model

Private keys are stored as JSON files in `.keystore/`, one per agent. Key design choices:
- **File permissions**: Set to `0o600` (owner read/write only), enforced via `chmod` after every write.
- **Git-ignored**: `.keystore/*.json` entries are in `.gitignore` to prevent accidental commits.
- **No secret logging**: The system never prints raw secret key bytes to stdout or logs.
- **ID sanitization**: Agent IDs are sanitized (`/[^a-zA-Z0-9_-]/g` → `_`) to prevent path traversal attacks.

### Encryption at Rest

When `AGENT_KEYSTORE_PASSPHRASE` is set:
1. A random 16-byte salt and 12-byte IV are generated per key file.
2. The passphrase is derived into a 256-bit key using scrypt.
3. The secret key (base64-encoded) is encrypted with AES-256-GCM.
4. The auth tag is stored alongside to detect tampering.
5. On load, the process is reversed — and if the passphrase is missing, the system throws a clear error rather than silently failing.

### Threat Model

| Threat | Mitigation |
|---|---|
| Key theft from disk | File permissions (0o600) + optional AES-256-GCM encryption |
| Accidental git commit | `.gitignore` rules for `.keystore/` |
| Path traversal via agent ID | ID sanitization regex |
| Runaway agent spending | Balance floor, daily spend cap, target allowlist guardrails |
| Malicious AI output | Zod schema validation + fallback engine + amount cap enforcement |
| RPC endpoint trust | Devnet-only defaults; mainnet use requires explicit configuration |

### Operational Safeguards

- Default network is Solana **devnet** — the config module uses `clusterApiUrl("devnet")` unless `RPC_URL` is explicitly set.
- The `COMMITMENT` level defaults to `"confirmed"` for a balance between speed and finality.
- All environment variables are validated at startup through a Zod schema, catching configuration errors early.

## 4. Agent Interaction Model

### Decision Flow

Each agent step follows this pipeline:

```
1. Query balance    →  wallet.balanceSol()
2. Decide action    →  decisionEngine.decide({ round, balanceSol, targetAgentId })
3. Check guardrails →  guardrails.evaluate({ agentId, targetAgentId, balance, amount })
4. Execute          →  transferProtocol.execute(wallet, { to, amountSol, memo })
5. Record spend     →  guardrails.recordSpend(agentId, amountSol)
```

### Decision Engines

**ThresholdTransferDecisionEngine** (deterministic):
- If `balance >= retainSol + transferSol`, output `transfer_to_peer` with the configured amount.
- Otherwise, output `noop` with reason `insufficient_balance`.

**OpenClawDecisionEngine** (AI-powered):
- Constructs a structured prompt including round number, current balance, target agent, and max transfer cap.
- Accepts an optional `operatorPrompt` for steering (e.g., "Prefer conservative trades").
- Invokes the `openclaw agent` CLI with timeout protection (`OPENCLAW_TIMEOUT_MS`).
- Parses stdout for a JSON object, validates it against a Zod schema.
- Enforces the `maxTransferSol` cap even if the AI suggests a higher amount.
- On any failure (timeout, invalid JSON, schema error), seamlessly falls back to the threshold engine.

### Failure Handling

- Transaction failures are caught and returned as `StepResult.error` — no exceptions propagate up.
- OpenClaw errors (timeout, parse failure, invalid JSON) trigger the threshold fallback.
- Guardrail rejections produce `noop` decisions with descriptive reasons for auditability.

## 5. Multi-Agent Scalability

### Independent Wallets

Each agent owns a completely independent keypair and wallet instance. There is no shared state between agent wallets — each has its own keystore file, balance, and signing authority.

### Orchestration Model

The `AgentOrchestrator` runs N agents through R rounds:
- Each round iterates through all agents sequentially.
- Each agent is paired with the next agent in the list (circular: agent N's peer is agent 1).
- Results are collected into `RoundReport` structures for post-run analysis.

### Scaling Characteristics

- **Agent count**: The system supports arbitrary N agents (minimum 2). Each agent adds one keystore file and one RPC connection.
- **Round count**: Rounds are sequential. The DeFi harness adds inter-round delays to avoid RPC rate limiting.
- **Guardrail isolation**: The `AgentGuardrailController` tracks daily spend per agent ID, ensuring independent enforcement.
- **Improvement path**: Adding concurrent agent execution within a round, persistent event storage, and agent-specific policy plugins would enable much larger deployments.

## 6. Protocol Interaction

### Current Capabilities

**SOL Transfers with Memo Metadata**:
- Every transfer attaches a memo instruction using the on-chain Memo Program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`).
- Memos include structured metadata: `agentic-wallet round=N target=agent-X`.
- This makes every agent action verifiable and traceable on-chain via Solana Explorer.

**SPL Token Operations**:
- Mint creation, token minting to agent wallets, and inter-agent transfers.
- Proper ATA (Associated Token Account) handling — accounts are created automatically if they don't exist.

**Real Jupiter Swaps (Mainnet-Beta)**:
- The `JupiterSwapProtocol` adapter integrates with the Jupiter v6 API to execute real token swaps.
- Flow: fetch quote (`/v6/quote`) → build swap transaction (`/v6/swap`) → deserialize `VersionedTransaction` → sign with agent keypair → send and confirm.
- Supports any token pair routed by Jupiter (SOL, USDC, USDT, and thousands more).
- Configurable slippage tolerance in basis points.
- CLI command: `npm run swap:real -- --id agent-1 --input SOL --output USDC --amount 1000000`
- The AI decision engine (OpenClaw) can also autonomously choose to swap by outputting a `{"type": "swap", ...}` decision.

**DeFi Harness**:
- Scripted simulation with a shared `defi-pool` wallet acting as a protocol pool.
- Agent roles:
  - `trading_bot`: Signal-driven buy/sell behavior with randomized amounts.
  - `liquidity_provider`: Periodic liquidity-style deposits with jittered sizing.
- Pool reserve floor enforced to prevent draining the protocol wallet.

### Extension Points

The protocol adapter pattern (`SolTransferProtocol`, `SplTokenProtocol`) makes it straightforward to add new DeFi integrations — each adapter translates agent intent into specific Solana instructions.

## 7. Demo Evidence

### Multi-Agent Transfer Demo

**Command:**
```bash
npm run demo -- --agents 3 --rounds 2 --airdrop 1 --transfer 0.001 --retain 0.01 --engine threshold
```

**Agent Wallets:**
| Agent | Public Key |
|---|---|
| agent-1 | `3FztysEFdVLAr5FB9eMJd4azdwQh7rE8gmXnZK3C6nLi` |
| agent-2 | `D4jqDdP84F31AY4VNWkhgnL5SKKxbbXSRcCAYbqGVs5z` |
| agent-3 | `Cs2zM5dVzRcCffSNimKxhCTortBArf7QWMpX76TpH6KJ` |

**Transaction Signatures:**

| Round | Agent | Action | Solana Explorer |
|---|---|---|---|
| 1 | agent-1 | transfer_to_peer | [287nw1a...](https://explorer.solana.com/tx/287nw1anGJVu6pVnCeMpDwfc91g94N8CLYpqZ8LXKddW5UVVrE392nRtm9FtPRmMDZ6HetnSAwhtwzY34Tf2TAbk?cluster=devnet) |
| 1 | agent-2 | transfer_to_peer | [4AYcd5p...](https://explorer.solana.com/tx/4AYcd5px2wgwqKVNDE61oVf8q8QouvN3oM7cdjNnN7tviieEyJPi25S4PLuyicxkhrfzM6Gi8ZYVraSBKCgA2srJ?cluster=devnet) |
| 1 | agent-3 | noop | Insufficient balance (0.001000 SOL) |
| 2 | agent-1 | transfer_to_peer | [spYCgj3...](https://explorer.solana.com/tx/spYCgj3Joes8KFCvGuYv33dxxDwHy64CZp3rXKR1xCDyvMCEPPQBoJqqdHLoAb5zPpsvNJgBYPUWL9fXUczSqKa?cluster=devnet) |
| 2 | agent-2 | transfer_to_peer | [3GymEKs...](https://explorer.solana.com/tx/3GymEKsxZ6aMbhRjjYNHebiRCNeYZnRFDhe4HVcj2CfofiAhYfCweHFTYhxTvkPwkjuQkooeDouc2KyqAc9AbP8y?cluster=devnet) |
| 2 | agent-3 | noop | Insufficient balance (0.002000 SOL) |

**Final Balances:**
| Agent | Balance |
|---|---|
| agent-1 | 4.997062 SOL |
| agent-2 | 4.997842 SOL |
| agent-3 | 0.002000 SOL |

### Scripted DeFi Harness Demo

**Command:**
```bash
npm run defi:harness -- --agents 2 --rounds 2 --trade 0.001
```

**Transaction Signatures:**

| Round | Agent | Role | Action | Solana Explorer |
|---|---|---|---|---|
| 1 | agent-1 | trading_bot | buy 0.000893 SOL | [43dmREo...](https://explorer.solana.com/tx/43dmREoibb48x9WJXkTFuHVLrYrjLa4kWeLsms6zf3wuSpa5QiCfK24v2i7t6i5kxdYRC7R7UdMNDhN7bjvWFtQ8?cluster=devnet) |
| 1 | agent-2 | liquidity_provider | buy 0.000888 SOL | [5Sx1jEw...](https://explorer.solana.com/tx/5Sx1jEwXMemni3zdV39td92HxTpT4tbCk2sigpaNtCjfEAFuoVJ4AzaU2MX9vaQ4x173fVPAX9oVWnQ4F7RsX6P4?cluster=devnet) |
| 2 | agent-1 | trading_bot | noop | Pool reserve floor (0.004781 SOL) |
| 2 | agent-2 | liquidity_provider | buy 0.001221 SOL | [4RQW4ks...](https://explorer.solana.com/tx/4RQW4ksgtn9VJm6yESEW8LXx2j5aXEsLfc85YkkjYhgDyWzZ7QoPGnCU6Bhs5VdgwLPtLhJsoKaG34AENZWYGHq2?cluster=devnet) |

**Final Balances:**
| Wallet | Balance |
|---|---|
| agent-1 | 4.996165 SOL |
| agent-2 | 4.995724 SOL |
| defi-pool | 0.006001 SOL |

## 8. Known Limitations

- **No persistent event store**: Round reports and transaction history exist only in memory during a run. A future version could persist events to a local database or on-chain log.
- **Sequential agent execution**: Agents within a round run sequentially. Concurrent execution would improve throughput for large agent counts.
- **Basic retry logic**: The current system does not implement backoff/retry for failed RPC calls beyond what `@solana/web3.js` provides internally.
- **Jupiter mainnet-only**: The Jupiter v6 API only works on mainnet-beta. Devnet swaps require alternative DEX protocols or mock adapters.
- **Single-host trust model**: The keystore assumes the host machine is trusted. In production, hardware security modules (HSMs) or key management services (KMS/MPC) would be needed.

## 9. Future Work

- **Strategy plugin system**: Typed strategy interfaces with risk budgets, signal inputs, and per-agent policy customization.
- **Better key custody**: HSM, KMS, or MPC-based key management for multi-party or cloud-hosted deployments.
- **Persistent event log**: Store all agent actions and transaction signatures for post-run analytics and debugging.
- **Concurrent agent execution**: Run agents within a round in parallel where there are no ordering dependencies.
- **Richer DeFi adapters**: Protocol adapters for swap aggregators (Jupiter), lending protocols (Marginfi), and liquidity pools.
- **Comprehensive testing**: Deterministic unit tests with mocked connections, integration tests against a local validator, and fuzz testing for transaction construction.
