import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transferChecked
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

import { AgentWallet } from "../wallet/agentWallet.js";

export class SplTokenProtocol {
  constructor(private readonly connection: Connection) {}

  async createDemoMint(authority: Keypair, decimals = 6): Promise<PublicKey> {
    return createMint(this.connection, authority, authority.publicKey, null, decimals);
  }

  async mintToWallet(
    mint: PublicKey,
    mintAuthority: Keypair,
    destinationWallet: AgentWallet,
    amountUi: number,
    decimals = 6
  ): Promise<string> {
    const destinationAta = await getOrCreateAssociatedTokenAccount(
      this.connection,
      mintAuthority,
      mint,
      destinationWallet.publicKey
    );

    const amountBaseUnits = Math.round(amountUi * 10 ** decimals);
    return mintTo(
      this.connection,
      mintAuthority,
      mint,
      destinationAta.address,
      mintAuthority,
      amountBaseUnits
    );
  }

  async transfer(
    mint: PublicKey,
    fromWallet: AgentWallet,
    toWallet: AgentWallet,
    amountUi: number,
    decimals = 6
  ): Promise<string> {
    const signer = fromWallet.signer();

    const sourceAta = await getOrCreateAssociatedTokenAccount(
      this.connection,
      signer,
      mint,
      fromWallet.publicKey
    );

    const destinationAta = await getOrCreateAssociatedTokenAccount(
      this.connection,
      signer,
      mint,
      toWallet.publicKey
    );

    const amountBaseUnits = Math.round(amountUi * 10 ** decimals);
    return transferChecked(
      this.connection,
      signer,
      sourceAta.address,
      mint,
      destinationAta.address,
      signer,
      amountBaseUnits,
      decimals
    );
  }
}
