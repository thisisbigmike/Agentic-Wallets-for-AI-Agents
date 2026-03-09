import { clusterApiUrl, type Commitment } from "@solana/web3.js";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const EnvSchema = z
  .object({
    RPC_URL: z.string().url().optional(),
    KEYSTORE_DIR: z.string().default(".keystore"),
    DEFAULT_AIRDROP_SOL: z.coerce.number().positive().default(1),
    DEFAULT_TRANSFER_SOL: z.coerce.number().positive().default(0.001),
    MIN_BALANCE_FLOOR_SOL: z.coerce.number().nonnegative().default(0.01),
    MAX_DAILY_SPEND_SOL: z.coerce.number().positive().default(0.01),
    ALLOWED_TARGET_AGENT_IDS: z.string().default("*"),
    DECISION_ENGINE: z.enum(["threshold", "openclaw"]).default("openclaw"),
    OPENCLAW_BIN: z.string().default("openclaw"),
    OPENCLAW_TIMEOUT_MS: z.coerce.number().positive().default(45000),
    OPENCLAW_THINKING: z.enum(["off", "minimal", "low", "medium", "high", "xhigh"]).default("low"),
    LLM_PROVIDER: z.string().optional(),
    LLM_MODEL: z.string().optional(),
    GROQ_API_KEY: z.string().optional(),
    AGENT_KEYSTORE_PASSPHRASE: z.string().optional(),
    OWNER_COLD_WALLET_ADDRESS: z.string().optional(),
    COMMITMENT: z.enum(["processed", "confirmed", "finalized"]).default("confirmed")
  })
  .passthrough();

const env = EnvSchema.parse(process.env);

export const appConfig = {
  rpcUrl: env.RPC_URL ?? clusterApiUrl("devnet"),
  keystoreDir: env.KEYSTORE_DIR,
  defaultAirdropSol: env.DEFAULT_AIRDROP_SOL,
  defaultTransferSol: env.DEFAULT_TRANSFER_SOL,
  minBalanceFloorSol: env.MIN_BALANCE_FLOOR_SOL,
  maxDailySpendSol: env.MAX_DAILY_SPEND_SOL,
  allowedTargetAgentIdsRaw: env.ALLOWED_TARGET_AGENT_IDS,
  decisionEngine: env.DECISION_ENGINE,
  openClawBin: env.OPENCLAW_BIN,
  openClawTimeoutMs: env.OPENCLAW_TIMEOUT_MS,
  openClawThinking: env.OPENCLAW_THINKING,
  llmProvider: env.LLM_PROVIDER,
  llmModel: env.LLM_MODEL,
  groqApiKey: env.GROQ_API_KEY,
  keystorePassphrase: env.AGENT_KEYSTORE_PASSPHRASE,
  ownerColdWalletAddress: env.OWNER_COLD_WALLET_ADDRESS,
  commitment: env.COMMITMENT as Commitment
};
