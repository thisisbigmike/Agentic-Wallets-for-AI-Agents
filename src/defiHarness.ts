import { appConfig } from "./core/config.js";
import { createConnection } from "./core/solana.js";
import { AgentWallet } from "./wallet/agentWallet.js";

export type AgentRole = "trading_bot" | "liquidity_provider";

export interface DefiHarnessOptions {
  agents: number;
  rounds: number;
  baseTradeSol: number;
  skipAirdrop: boolean;
  airdropSol: number;
  poolWalletId: string;
  minBalanceFloorSol: number;
  poolReserveFloorSol: number;
}

export interface DefiLogEvent {
  level: "info" | "warn" | "error";
  message: string;
  timestamp: string;
}

export type DefiEventSink = (event: DefiLogEvent) => void;

interface SimulatedTradeDecision {
  side: "buy" | "sell";
  amountSol: number;
  confidence: number;
  rationale: string;
}

interface HarnessAgent {
  wallet: AgentWallet;
  role: AgentRole;
  model: LocalAgentModel;
}

function emit(sink: DefiEventSink | undefined, level: DefiLogEvent["level"], message: string): void {
  if (!sink) {
    return;
  }

  sink({
    level,
    message,
    timestamp: new Date().toISOString()
  });
}

function explorer(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

function seedFromId(id: string): number {
  return Array.from(id).reduce((acc, char, idx) => acc + char.charCodeAt(0) * (idx + 1), 0);
}

class LocalAgentModel {
  constructor(private readonly seed: number, private readonly role: AgentRole) {}

  decide(round: number, balanceSol: number, baseTradeSol: number): SimulatedTradeDecision {
    const oscillation = Math.sin(round * 0.77 + this.seed * 0.001);
    const confidence = Math.abs(oscillation);
    const multiplier = 0.8 + confidence * 0.7;

    let side: "buy" | "sell";
    if (this.role === "liquidity_provider") {
      side = round % 3 === 0 ? "sell" : "buy";
    } else {
      side = oscillation >= 0 ? "buy" : "sell";
    }

    const maxAffordable = Math.max(0, balanceSol - appConfig.minBalanceFloorSol);
    const amountSol = Math.max(0.0001, Math.min(baseTradeSol * multiplier, maxAffordable));

    return {
      side,
      amountSol,
      confidence,
      rationale: `${this.role} signal=${oscillation.toFixed(3)}`
    };
  }
}

export async function runDefiHarness(options: DefiHarnessOptions, sink?: DefiEventSink): Promise<void> {
  const connection = createConnection();

  emit(sink, "info", `defi_harness start agents=${options.agents} rounds=${options.rounds}`);
  emit(sink, "info", `rpc=${appConfig.rpcUrl}`);

  const poolWallet = await AgentWallet.fromKeystore(options.poolWalletId, connection);
  emit(sink, "info", `pool_wallet=${poolWallet.id} ${poolWallet.publicKey.toBase58()}`);

  const agents: HarnessAgent[] = [];
  for (let index = 1; index <= options.agents; index += 1) {
    const wallet = await AgentWallet.fromKeystore(`agent-${index}`, connection);
    const role: AgentRole = index % 2 === 0 ? "liquidity_provider" : "trading_bot";
    const model = new LocalAgentModel(seedFromId(wallet.id), role);
    agents.push({ wallet, role, model });
    emit(sink, "info", `loaded ${wallet.id} role=${role} pubkey=${wallet.publicKey.toBase58()}`);
  }

  if (!options.skipAirdrop) {
    for (const agent of agents) {
      try {
        const signature = await agent.wallet.requestAirdrop(options.airdropSol);
        emit(sink, "info", `airdrop ${agent.wallet.id} sig=${signature}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit(sink, "warn", `airdrop failed ${agent.wallet.id}: ${message}`);
      }
    }

    try {
      const poolSignature = await poolWallet.requestAirdrop(options.airdropSol);
      emit(sink, "info", `airdrop pool sig=${poolSignature}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit(sink, "warn", `airdrop failed pool: ${message}`);
    }
  }

  for (let round = 1; round <= options.rounds; round += 1) {
    emit(sink, "info", `round=${round}`);

    for (const agent of agents) {
      const balanceSol = await agent.wallet.balanceSol();
      const decision = agent.model.decide(round, balanceSol, options.baseTradeSol);

      if (decision.amountSol <= 0) {
        emit(sink, "info", `agent=${agent.wallet.id} action=noop reason=insufficient_balance`);
        continue;
      }

      if (decision.side === "buy") {
        const postTradeBalance = balanceSol - decision.amountSol;
        if (postTradeBalance < options.minBalanceFloorSol) {
          emit(
            sink,
            "info",
            `agent=${agent.wallet.id} action=noop reason=min_balance_floor(after=${postTradeBalance.toFixed(6)})`
          );
          continue;
        }

        try {
          const signature = await agent.wallet.transferSol({
            to: poolWallet.publicKey,
            amountSol: decision.amountSol,
            memo: `defi_buy round=${round} role=${agent.role} conf=${decision.confidence.toFixed(3)}`
          });
          emit(
            sink,
            "info",
            `agent=${agent.wallet.id} role=${agent.role} trade=buy amount=${decision.amountSol.toFixed(6)} sig=${signature} explorer=${explorer(signature)}`
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          emit(sink, "warn", `agent=${agent.wallet.id} buy_failed error=${message}`);
        }

        continue;
      }

      const poolBalance = await poolWallet.balanceSol();
      if (poolBalance - decision.amountSol < options.poolReserveFloorSol) {
        emit(
          sink,
          "info",
          `agent=${agent.wallet.id} action=noop reason=pool_reserve_floor(pool=${poolBalance.toFixed(6)})`
        );
        continue;
      }

      try {
        const signature = await poolWallet.transferSol({
          to: agent.wallet.publicKey,
          amountSol: decision.amountSol,
          memo: `defi_sell round=${round} role=${agent.role} conf=${decision.confidence.toFixed(3)}`
        });
        emit(
          sink,
          "info",
          `agent=${agent.wallet.id} role=${agent.role} trade=sell amount=${decision.amountSol.toFixed(6)} sig=${signature} explorer=${explorer(signature)}`
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit(sink, "warn", `agent=${agent.wallet.id} sell_failed error=${message}`);
      }
    }
  }

  for (const agent of agents) {
    const balance = await agent.wallet.balanceSol();
    emit(sink, "info", `final_balance ${agent.wallet.id}=${balance.toFixed(6)} SOL`);
  }

  const poolBalance = await poolWallet.balanceSol();
  emit(sink, "info", `final_balance ${poolWallet.id}=${poolBalance.toFixed(6)} SOL`);
  emit(sink, "info", "defi_harness completed");
}
