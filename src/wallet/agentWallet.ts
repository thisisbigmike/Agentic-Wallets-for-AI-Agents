import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction
} from "@solana/web3.js";

import { appConfig } from "../core/config.js";
import { lamportsToSol, solToLamports } from "../core/solana.js";
import { loadOrCreateKeypair } from "../security/keystore.js";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export interface TransferRequest {
  to: PublicKey | string;
  amountSol: number;
  memo?: string;
}

export class AgentWallet {
  private constructor(
    public readonly id: string,
    private readonly connection: Connection,
    private readonly keypair: Keypair
  ) { }

  static async fromKeystore(id: string, connection: Connection): Promise<AgentWallet> {
    const keypair = await loadOrCreateKeypair(id, appConfig.keystoreDir, appConfig.keystorePassphrase);
    return new AgentWallet(id, connection, keypair);
  }

  get publicKey(): PublicKey {
    return this.keypair.publicKey;
  }

  signer(): Keypair {
    return this.keypair;
  }

  getConnection(): Connection {
    return this.connection;
  }

  async balanceSol(): Promise<number> {
    const lamports = await this.connection.getBalance(this.publicKey, appConfig.commitment);
    return lamportsToSol(lamports);
  }

  async requestAirdrop(sol: number): Promise<string> {
    const lamports = solToLamports(sol);
    const signature = await this.connection.requestAirdrop(this.publicKey, lamports);
    await this.connection.confirmTransaction(signature, appConfig.commitment);
    return signature;
  }

  async transferSol(request: TransferRequest): Promise<string> {
    const toPublicKey =
      typeof request.to === "string" ? new PublicKey(request.to) : request.to;

    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: this.publicKey,
        toPubkey: toPublicKey,
        lamports: solToLamports(request.amountSol)
      })
    );

    if (request.memo) {
      tx.add(this.memoInstruction(request.memo));
    }

    return sendAndConfirmTransaction(this.connection, tx, [this.keypair], {
      commitment: appConfig.commitment
    });
  }

  private memoInstruction(memo: string): TransactionInstruction {
    return new TransactionInstruction({
      keys: [{ pubkey: this.publicKey, isSigner: true, isWritable: false }],
      programId: MEMO_PROGRAM_ID,
      data: Buffer.from(memo, "utf8")
    });
  }

  async drainSol(destination: PublicKey): Promise<{ signature: string; amountSol: number }> {
    const balanceLamports = await this.connection.getBalance(this.publicKey, appConfig.commitment);
    if (balanceLamports === 0) {
      throw new Error("Wallet has no SOL to drain");
    }

    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash(
      appConfig.commitment
    );

    const tx = new Transaction({
      recentBlockhash: blockhash,
      feePayer: this.publicKey
    }).add(
      SystemProgram.transfer({
        fromPubkey: this.publicKey,
        toPubkey: destination,
        lamports: balanceLamports
      })
    );

    const fee = await tx.getEstimatedFee(this.connection);
    if (fee === null) {
      throw new Error("Failed to estimate transaction fee for drain");
    }

    if (balanceLamports <= fee) {
      throw new Error(`Balance (${lamportsToSol(balanceLamports)} SOL) is insufficient to cover the network fee`);
    }

    const drainLamports = balanceLamports - fee;

    const drainTx = new Transaction({
      recentBlockhash: blockhash,
      feePayer: this.publicKey
    }).add(
      SystemProgram.transfer({
        fromPubkey: this.publicKey,
        toPubkey: destination,
        lamports: drainLamports
      })
    );

    const signature = await sendAndConfirmTransaction(this.connection, drainTx, [this.keypair], {
      commitment: appConfig.commitment
    });

    return { signature, amountSol: lamportsToSol(drainLamports) };
  }
}
