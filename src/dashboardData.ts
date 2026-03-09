import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { PublicKey, type Connection, type Finality } from "@solana/web3.js";
import { z } from "zod";

import { appConfig } from "./core/config.js";
import { lamportsToSol } from "./core/solana.js";

const KeystoreWalletSchema = z.object({
  publicKey: z.string().min(32)
});

export interface AgentWalletDescriptor {
  id: string;
  publicKey: string;
}

export interface AgentTransactionSummary {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
  explorerUrl: string;
}

export interface AgentSnapshot extends AgentWalletDescriptor {
  balanceSol: number;
  recentTransactions: AgentTransactionSummary[];
}

function agentSort(a: AgentWalletDescriptor, b: AgentWalletDescriptor): number {
  const pattern = /^agent-(\d+)$/;
  const aMatch = a.id.match(pattern);
  const bMatch = b.id.match(pattern);
  if (aMatch && bMatch) {
    return Number(aMatch[1]) - Number(bMatch[1]);
  }
  return a.id.localeCompare(b.id);
}

export async function readAgentWalletsFromKeystore(
  keystoreDir = appConfig.keystoreDir
): Promise<AgentWalletDescriptor[]> {
  let entries;
  try {
    entries = await readdir(keystoreDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const wallets: AgentWalletDescriptor[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }

    const filePath = join(keystoreDir, entry.name);
    try {
      const raw = await readFile(filePath, "utf8");
      const data = KeystoreWalletSchema.parse(JSON.parse(raw));
      wallets.push({
        id: entry.name.replace(/\.json$/u, ""),
        publicKey: data.publicKey
      });
    } catch {
      continue;
    }
  }

  return wallets.sort(agentSort);
}

export async function fetchAgentSnapshots(
  connection: Connection,
  wallets: AgentWalletDescriptor[],
  transactionLimit = 8
): Promise<AgentSnapshot[]> {
  const finality: Finality =
    appConfig.commitment === "finalized" || appConfig.commitment === "confirmed"
      ? appConfig.commitment
      : "confirmed";

  return Promise.all(
    wallets.map(async (wallet) => {
      const publicKey = new PublicKey(wallet.publicKey);
      const [balanceLamports, signatures] = await Promise.all([
        connection.getBalance(publicKey, appConfig.commitment),
        connection.getSignaturesForAddress(publicKey, { limit: transactionLimit }, finality)
      ]);

      return {
        ...wallet,
        balanceSol: lamportsToSol(balanceLamports),
        recentTransactions: signatures.map((item) => ({
          signature: item.signature,
          slot: item.slot,
          blockTime: item.blockTime ?? null,
          err: item.err,
          explorerUrl: `https://explorer.solana.com/tx/${item.signature}?cluster=devnet`
        }))
      };
    })
  );
}
