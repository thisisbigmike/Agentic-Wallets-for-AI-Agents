export interface AgentWalletRecord {
  id: string;
  publicKey: string;
}

export type AgentDecision =
  | {
      type: "noop";
      reason: string;
    }
  | {
      type: "transfer_to_peer";
      amountSol: number;
      memo: string;
    }
  | {
      type: "swap";
      inputMint: string;
      outputMint: string;
      amountLamports: number;
      memo: string;
    };
