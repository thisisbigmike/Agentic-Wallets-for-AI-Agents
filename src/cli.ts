import { Command } from "commander";

import { parseAllowedTargetAgentIds } from "./agents/guardrails.js";
import { runDemoSimulation, txExplorerUrl, type DecisionEngineType } from "./agentRuntime.js";
import { appConfig } from "./core/config.js";
import { logger } from "./core/logger.js";
import { createConnection } from "./core/solana.js";
import { runDefiHarness } from "./defiHarness.js";
import { JupiterSwapProtocol, TOKEN_MINTS } from "./protocols/jupiterSwapProtocol.js";
import { AgentWallet } from "./wallet/agentWallet.js";

function parsePositiveNumber(value: string, flagName: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${flagName}: ${value}`);
  }
  return parsed;
}

function parsePositiveInt(value: string, flagName: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${flagName}: ${value}`);
  }
  return parsed;
}

function parseNonNegativeNumber(value: string, flagName: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid ${flagName}: ${value}`);
  }
  return parsed;
}

const program = new Command();
program
  .name("agentic-wallet-cli")
  .description("Scaffold CLI for autonomous Solana agent wallets on devnet")
  .version("0.1.0");

program
  .command("wallet:create")
  .description("Create or load an agent wallet")
  .requiredOption("-i, --id <agentId>", "Agent identifier")
  .action(async (options: { id: string }) => {
    const connection = createConnection();
    const wallet = await AgentWallet.fromKeystore(options.id, connection);
    logger.info(`agent=${wallet.id}`);
    logger.info(`publicKey=${wallet.publicKey.toBase58()}`);
  });

program
  .command("wallet:balance")
  .description("Check SOL balance for an agent wallet")
  .requiredOption("-i, --id <agentId>", "Agent identifier")
  .action(async (options: { id: string }) => {
    const connection = createConnection();
    const wallet = await AgentWallet.fromKeystore(options.id, connection);
    const balance = await wallet.balanceSol();
    logger.info(`agent=${wallet.id} balance=${balance.toFixed(6)} SOL`);
  });

program
  .command("wallet:airdrop")
  .description("Request a devnet airdrop for an agent wallet")
  .requiredOption("-i, --id <agentId>", "Agent identifier")
  .option("-s, --sol <amount>", "Airdrop amount in SOL", String(appConfig.defaultAirdropSol))
  .action(async (options: { id: string; sol: string }) => {
    const amountSol = parsePositiveNumber(options.sol, "--sol");
    const connection = createConnection();
    const wallet = await AgentWallet.fromKeystore(options.id, connection);
    const signature = await wallet.requestAirdrop(amountSol);

    logger.info(`airdrop_signature=${signature}`);
    logger.info(`explorer=${txExplorerUrl(signature)}`);
  });

program
  .command("demo")
  .description("Run a multi-agent autonomous transfer simulation")
  .option("-a, --agents <count>", "Number of agents", "3")
  .option("-r, --rounds <count>", "Simulation rounds", "3")
  .option("--airdrop <amount>", "Airdrop amount in SOL for each agent", String(appConfig.defaultAirdropSol))
  .option("--transfer <amount>", "Transfer amount in SOL when an agent acts", String(appConfig.defaultTransferSol))
  .option("--retain <amount>", "Minimum SOL each agent should retain", "0.01")
  .option("--min-floor <amount>", "Minimum post-trade SOL balance floor", String(appConfig.minBalanceFloorSol))
  .option("--max-daily-spend <amount>", "Max SOL an agent can spend per UTC day", String(appConfig.maxDailySpendSol))
  .option("--allow-targets <csv>", "Allowed target agent IDs (comma-separated or '*')", appConfig.allowedTargetAgentIdsRaw)
  .option("--agent-prompt <text>", "Operator prompt to guide OpenClaw decisions")
  .option("--engine <engine>", "Decision engine: openclaw | threshold", appConfig.decisionEngine)
  .option("--skip-airdrop", "Skip airdrops and use existing balances", false)
  .action(
    async (options: {
      agents: string;
      rounds: string;
      airdrop: string;
      transfer: string;
      retain: string;
      minFloor: string;
      maxDailySpend: string;
      allowTargets: string;
      agentPrompt?: string;
      engine: string;
      skipAirdrop: boolean;
    }) => {
      const count = parsePositiveInt(options.agents, "--agents");
      const rounds = parsePositiveInt(options.rounds, "--rounds");
      if (count < 2) {
        throw new Error("--agents must be >= 2");
      }

      const airdropSol = parsePositiveNumber(options.airdrop, "--airdrop");
      const transferSol = parsePositiveNumber(options.transfer, "--transfer");
      const retainSol = parsePositiveNumber(options.retain, "--retain");
      const minBalanceFloorSol = parseNonNegativeNumber(options.minFloor, "--min-floor");
      const maxDailySpendSol = parsePositiveNumber(options.maxDailySpend, "--max-daily-spend");
      const allowedTargetAgentIds = parseAllowedTargetAgentIds(options.allowTargets);
      if (!["threshold", "openclaw"].includes(options.engine)) {
        throw new Error("--engine must be threshold or openclaw");
      }

      await runDemoSimulation(
        {
          agents: count,
          rounds,
          airdropSol,
          transferSol,
          retainSol,
          minBalanceFloorSol,
          maxDailySpendSol,
          allowedTargetAgentIds,
          agentPrompt: options.agentPrompt,
          engine: options.engine as DecisionEngineType,
          skipAirdrop: options.skipAirdrop
        },
        (event) => {
          if (event.level === "warn") {
            logger.warn(event.message);
            return;
          }
          if (event.level === "error") {
            logger.error(event.message);
            return;
          }
          logger.info(event.message);
        }
      );
    }
  );

program
  .command("defi:harness")
  .description("Run scripted DeFi trades with local AI role simulation across multiple agent wallets")
  .option("-a, --agents <count>", "Number of agents", "3")
  .option("-r, --rounds <count>", "Simulation rounds", "3")
  .option("--trade <amount>", "Base trade amount in SOL", String(appConfig.defaultTransferSol))
  .option("--airdrop <amount>", "Airdrop amount if --with-airdrop is used", String(appConfig.defaultAirdropSol))
  .option("--pool-wallet-id <id>", "Keystore wallet id used as protocol pool", "defi-pool")
  .option("--min-floor <amount>", "Minimum post-trade wallet balance floor", String(appConfig.minBalanceFloorSol))
  .option("--pool-reserve-floor <amount>", "Minimum SOL reserve to keep in pool wallet", "0.1")
  .option("--with-airdrop", "Request devnet airdrops before running", false)
  .action(
    async (options: {
      agents: string;
      rounds: string;
      trade: string;
      airdrop: string;
      poolWalletId: string;
      minFloor: string;
      poolReserveFloor: string;
      withAirdrop: boolean;
    }) => {
      const agents = parsePositiveInt(options.agents, "--agents");
      const rounds = parsePositiveInt(options.rounds, "--rounds");
      const baseTradeSol = parsePositiveNumber(options.trade, "--trade");
      const airdropSol = parsePositiveNumber(options.airdrop, "--airdrop");
      const minBalanceFloorSol = parseNonNegativeNumber(options.minFloor, "--min-floor");
      const poolReserveFloorSol = parseNonNegativeNumber(
        options.poolReserveFloor,
        "--pool-reserve-floor"
      );

      await runDefiHarness(
        {
          agents,
          rounds,
          baseTradeSol,
          skipAirdrop: !options.withAirdrop,
          airdropSol,
          poolWalletId: options.poolWalletId,
          minBalanceFloorSol,
          poolReserveFloorSol
        },
        (event) => {
          if (event.level === "warn") {
            logger.warn(event.message);
            return;
          }
          if (event.level === "error") {
            logger.error(event.message);
            return;
          }
          logger.info(event.message);
        }
      );
    }
  );

program
  .command("swap:real")
  .description("Execute a real Jupiter swap on Solana mainnet-beta")
  .requiredOption("-i, --id <agentId>", "Agent wallet identifier")
  .option("--input <mint>", "Input token mint or symbol (SOL, USDC, USDT)", "SOL")
  .option("--output <mint>", "Output token mint or symbol (SOL, USDC, USDT)", "USDC")
  .option("--amount <lamports>", "Amount in smallest units (lamports for SOL)", "1000000")
  .option("--slippage <bps>", "Slippage tolerance in basis points", "50")
  .option("--rpc <url>", "RPC URL override (must be mainnet-beta for Jupiter)")
  .action(
    async (options: {
      id: string;
      input: string;
      output: string;
      amount: string;
      slippage: string;
      rpc?: string;
    }) => {
      const resolveMint = (value: string): string => {
        const upper = value.toUpperCase();
        return TOKEN_MINTS[upper] ?? value;
      };

      const inputMint = resolveMint(options.input);
      const outputMint = resolveMint(options.output);
      const amountLamports = parsePositiveInt(options.amount, "--amount");
      const slippageBps = parsePositiveInt(options.slippage, "--slippage");

      const rpcUrl = options.rpc ?? appConfig.rpcUrl;

      logger.info("=== REAL JUPITER SWAP ===");
      logger.info(`rpc=${rpcUrl}`);
      logger.info(`input_mint=${inputMint}`);
      logger.info(`output_mint=${outputMint}`);
      logger.info(`amount_lamports=${amountLamports}`);
      logger.info(`slippage_bps=${slippageBps}`);
      logger.info("WARNING: This executes a REAL swap with REAL funds.");

      const { Connection } = await import("@solana/web3.js");
      const connection = new Connection(rpcUrl, appConfig.commitment);
      const wallet = await AgentWallet.fromKeystore(options.id, connection);

      logger.info(`agent=${wallet.id} pubkey=${wallet.publicKey.toBase58()}`);

      const balanceSol = await wallet.balanceSol();
      logger.info(`balance=${balanceSol.toFixed(6)} SOL`);

      const jupiter = new JupiterSwapProtocol(connection, slippageBps);

      // Fetch quote first
      const quote = await jupiter.getQuote({
        inputMint,
        outputMint,
        amountLamports,
        slippageBps
      });

      logger.info(`quote: in=${quote.inAmount} out=${quote.outAmount} routes=${quote.routePlan.length}`);

      // Execute the swap
      const result = await jupiter.executeSwap(wallet.signer(), {
        inputMint,
        outputMint,
        amountLamports,
        slippageBps
      });

      logger.info(`swap_signature=${result.signature}`);
      logger.info(`explorer=https://explorer.solana.com/tx/${result.signature}`);
      logger.info(`in=${result.inAmount} out=${result.outAmount}`);

      const newBalance = await wallet.balanceSol();
      logger.info(`new_balance=${newBalance.toFixed(6)} SOL`);
      logger.info("swap completed successfully");
    }
  );

program
  .command("wallet:drain")
  .description("Securely withdraw all SOL from an agent to the configured OWNER_COLD_WALLET_ADDRESS")
  .requiredOption("-i, --id <agentId>", "Agent identifier")
  .option("--confirm", "Acknowledge that this will drain all funds to the cold wallet")
  .action(async (options: { id: string; confirm?: boolean }) => {
    if (!appConfig.ownerColdWalletAddress) {
      throw new Error("OWNER_COLD_WALLET_ADDRESS is not configured in the environment");
    }

    if (!options.confirm) {
      throw new Error("You must pass the --confirm flag to execute a wallet drain");
    }

    const { Connection, PublicKey } = await import("@solana/web3.js");
    const connection = new Connection(appConfig.rpcUrl, appConfig.commitment);
    const wallet = await AgentWallet.fromKeystore(options.id, connection);
    const coldWalletPubKey = new PublicKey(appConfig.ownerColdWalletAddress);

    logger.info("=== SECURE WALLET DRAIN ===");
    logger.info(`Source Agent:       ${wallet.id} (${wallet.publicKey.toBase58()})`);
    logger.info(`Destination Wallet: ${coldWalletPubKey.toBase58()}`);

    const result = await wallet.drainSol(coldWalletPubKey);

    logger.info("Drain completed successfully.");
    logger.info(`Amount Sent:        ${result.amountSol.toFixed(6)} SOL`);
    logger.info(`Transaction Sig:    ${result.signature}`);
    logger.info(`Explorer Link:      https://explorer.solana.com/tx/${result.signature}`);
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  logger.error(message);
  process.exitCode = 1;
});
