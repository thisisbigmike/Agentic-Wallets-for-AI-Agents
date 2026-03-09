import { AgentOrchestrator, type RoundReport } from "./agents/agentOrchestrator.js";
import type { DecisionEngine } from "./agents/decisionEngine.js";
import { ThresholdTransferDecisionEngine } from "./agents/decisionEngine.js";
import { AgentGuardrailController } from "./agents/guardrails.js";
import { OpenClawDecisionEngine } from "./agents/openClawDecisionEngine.js";
import { ScriptedAgent } from "./agents/scriptedAgent.js";
import { appConfig } from "./core/config.js";
import { createConnection } from "./core/solana.js";
import { AgentWallet } from "./wallet/agentWallet.js";

export type DecisionEngineType = "threshold" | "openclaw";

export interface DemoRunOptions {
  agents: number;
  rounds: number;
  airdropSol: number;
  transferSol: number;
  retainSol: number;
  minBalanceFloorSol: number;
  maxDailySpendSol: number;
  allowedTargetAgentIds: string[];
  engine: DecisionEngineType;
  skipAirdrop: boolean;
  agentPrompt?: string;
}

export interface DemoLogEvent {
  level: "info" | "warn" | "error";
  message: string;
  timestamp: string;
}

export interface AgentBalanceSnapshot {
  id: string;
  publicKey: string;
  balanceSol: number;
}

export interface DemoRunResult {
  reports: RoundReport[];
  balances: AgentBalanceSnapshot[];
}

export type DemoEventSink = (event: DemoLogEvent) => void;

function emit(sink: DemoEventSink | undefined, level: DemoLogEvent["level"], message: string): void {
  if (!sink) {
    return;
  }

  sink({
    level,
    message,
    timestamp: new Date().toISOString()
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function txExplorerUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

export function createDecisionEngine(
  engine: DecisionEngineType,
  retainSol: number,
  transferSol: number,
  operatorPrompt?: string
): DecisionEngine {
  const fallback = new ThresholdTransferDecisionEngine(retainSol, transferSol);
  if (engine !== "openclaw") {
    return fallback;
  }

  return new OpenClawDecisionEngine({
    command: appConfig.openClawBin,
    thinking: appConfig.openClawThinking,
    timeoutMs: appConfig.openClawTimeoutMs,
    maxTransferSol: transferSol,
    operatorPrompt,
    fallback,
    llmProvider: appConfig.llmProvider,
    llmModel: appConfig.llmModel,
    groqApiKey: appConfig.groqApiKey
  });
}

export async function runDemoSimulation(
  options: DemoRunOptions,
  sink?: DemoEventSink,
  signal?: AbortSignal
): Promise<DemoRunResult> {
  const connection = createConnection();

  emit(sink, "info", `rpc=${appConfig.rpcUrl}`);
  emit(sink, "info", `agents=${options.agents} rounds=${options.rounds}`);
  emit(sink, "info", `transfer=${options.transferSol} SOL retain=${options.retainSol} SOL`);
  emit(
    sink,
    "info",
    `guardrails floor=${options.minBalanceFloorSol} max_daily_spend=${options.maxDailySpendSol}`
  );
  emit(sink, "info", `guardrails allow_targets=${options.allowedTargetAgentIds.join(",")}`);
  emit(sink, "info", `decision_engine=${options.engine}`);
  if (options.agentPrompt && options.agentPrompt.trim().length > 0) {
    emit(sink, "info", `agent_prompt=${options.agentPrompt.trim()}`);
  }
  if (options.engine === "openclaw") {
    emit(sink, "info", `openclaw_bin=${appConfig.openClawBin}`);
  }

  const wallets: AgentWallet[] = [];
  for (let index = 1; index <= options.agents; index += 1) {
    const wallet = await AgentWallet.fromKeystore(`agent-${index}`, connection);
    wallets.push(wallet);
    emit(sink, "info", `loaded ${wallet.id} ${wallet.publicKey.toBase58()}`);
  }

  if (!options.skipAirdrop) {
    for (const wallet of wallets) {
      if (signal?.aborted) {
        break;
      }

      try {
        const signature = await wallet.requestAirdrop(options.airdropSol);
        emit(sink, "info", `airdrop ${wallet.id} sig=${signature}`);
        await sleep(350);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        emit(sink, "warn", `airdrop failed for ${wallet.id}: ${message}`);
      }
    }
  }

  const guardrails = new AgentGuardrailController({
    minBalanceFloorSol: options.minBalanceFloorSol,
    maxDailySpendSol: options.maxDailySpendSol,
    allowedTargetAgentIds: options.allowedTargetAgentIds
  });

  const agents = wallets.map((wallet) => {
    const decisionEngine = createDecisionEngine(
      options.engine,
      options.retainSol,
      options.transferSol,
      options.agentPrompt
    );
    return new ScriptedAgent(wallet, decisionEngine, guardrails);
  });

  const orchestrator = new AgentOrchestrator(agents);
  const reports = await orchestrator.run(options.rounds, signal);

  for (const report of reports) {
    emit(sink, "info", `round=${report.round}`);
    for (const step of report.steps) {
      if (step.error) {
        emit(sink, "warn", `agent=${step.agentId} action=${step.decision.type} error=${step.error}`);
        continue;
      }

      if (step.signature) {
        emit(
          sink,
          "info",
          `agent=${step.agentId} action=${step.decision.type} sig=${step.signature} explorer=${txExplorerUrl(step.signature)}`
        );
        continue;
      }

      if (step.decision.type === "noop") {
        emit(sink, "info", `agent=${step.agentId} action=noop reason=${step.decision.reason}`);
      } else {
        emit(
          sink,
          "warn",
          `agent=${step.agentId} action=${step.decision.type} completed without signature output`
        );
      }
    }
  }

  const balances: AgentBalanceSnapshot[] = [];
  for (const wallet of wallets) {
    const balanceSol = await wallet.balanceSol();
    balances.push({
      id: wallet.id,
      publicKey: wallet.publicKey.toBase58(),
      balanceSol
    });
    emit(sink, "info", `final_balance ${wallet.id}=${balanceSol.toFixed(6)} SOL`);
  }

  return {
    reports,
    balances
  };
}
