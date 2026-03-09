import { PublicKey } from "@solana/web3.js";

import { AgentWallet } from "../wallet/agentWallet.js";

export interface SolTransferAction {
  to: string | PublicKey;
  amountSol: number;
  memo?: string;
}

export class SolTransferProtocol {
  async execute(wallet: AgentWallet, action: SolTransferAction): Promise<string> {
    return wallet.transferSol({
      to: action.to,
      amountSol: action.amountSol,
      memo: action.memo
    });
  }
}
