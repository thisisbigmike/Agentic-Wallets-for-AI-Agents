import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { z } from "zod";

import type { AgentDecision } from "../types.js";

import type { DecisionContext, DecisionEngine } from "./decisionEngine.js";

const execFileAsync = promisify(execFile);

const DecisionSchema = z.union([
  z.object({
    type: z.literal("noop"),
    reason: z.string().min(1)
  }),
  z.object({
    type: z.literal("transfer_to_peer"),
    amountSol: z.number().positive(),
    memo: z.string().min(1)
  }),
  z.object({
    type: z.literal("swap"),
    inputMint: z.string().min(1),
    outputMint: z.string().min(1),
    amountLamports: z.number().positive().int(),
    memo: z.string().min(1)
  })
]);

interface OpenClawDecisionEngineOptions {
  command: string;
  thinking: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  timeoutMs: number;
  maxTransferSol: number;
  operatorPrompt?: string;
  fallback: DecisionEngine;
  llmProvider?: string;
  llmModel?: string;
  groqApiKey?: string;
}

function extractJson(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    return trimmed;
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }

  return null;
}

function buildPrompt(context: DecisionContext, maxTransferSol: number, operatorPrompt?: string): string {
  const base = [
    "You are an autonomous DeFi wallet manager monitoring a Solana wallet.",
    "Execute trades or transfers based on the operator's preference and the current network conditions.",
    "Return exactly one JSON object and no other text.",
    "Allowed outputs:",
    '{"type":"noop","reason":"..."}',
    '{"type":"transfer_to_peer","amountSol":NUMBER,"memo":"..."}',
    '{"type":"swap","inputMint":"MINT_ADDRESS","outputMint":"MINT_ADDRESS","amountLamports":INTEGER,"memo":"..."}',
    "Known token mints:",
    "- SOL: So11111111111111111111111111111111111111112",
    "- USDC: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "- USDT: Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    "Constraints:",
    `- target agent id: ${context.targetAgentId}`,
    `- current round: ${context.round}`,
    `- current balance SOL: ${context.balanceSol.toFixed(9)}`,
    `- max amountSol for transfers: ${maxTransferSol}`,
    "- amountSol must be <= max amountSol",
    "- amountLamports for swaps: 1 SOL = 1000000000 lamports",
    "- if balance is too low, output noop",
    "- memo must be short and include round and target id",
    "- prefer swap when the operator prompt suggests trading or DeFi activity"
  ];

  if (operatorPrompt && operatorPrompt.trim().length > 0) {
    base.push("Operator preference (follow this unless it violates constraints):");
    base.push(`- ${operatorPrompt.trim()}`);
  }

  return base.join("\n");
}

export class OpenClawDecisionEngine implements DecisionEngine {
  constructor(private readonly options: OpenClawDecisionEngineOptions) { }

  async decide(context: DecisionContext): Promise<AgentDecision> {
    const prompt = buildPrompt(context, this.options.maxTransferSol, this.options.operatorPrompt);

    try {
      const args = ["agent", "--agent", "default", "--message", prompt, "--thinking", this.options.thinking];

      const env = { ...process.env };
      if (this.options.llmProvider) {
        env.LLM_PROVIDER = this.options.llmProvider;
      }
      if (this.options.llmModel) {
        env.LLM_MODEL = this.options.llmModel;
      }
      if (this.options.groqApiKey) {
        env.GROQ_API_KEY = this.options.groqApiKey;
      }

      const { stdout } = await execFileAsync(
        this.options.command,
        args,
        {
          timeout: this.options.timeoutMs,
          maxBuffer: 1024 * 1024,
          env
        }
      );

      const jsonPayload = extractJson(stdout);
      if (!jsonPayload) {
        throw new Error("OpenClaw output did not contain a JSON object");
      }

      const parsed = JSON.parse(jsonPayload) as unknown;
      const decision = DecisionSchema.parse(parsed);

      if (decision.type === "transfer_to_peer" && decision.amountSol > this.options.maxTransferSol) {
        return {
          type: "noop",
          reason: `openclaw_amount_exceeds_cap(${decision.amountSol})`
        };
      }

      return decision;
    } catch {
      return this.options.fallback.decide(context);
    }
  }
}
