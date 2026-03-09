import { JupiterSwapProtocol } from "../protocols/jupiterSwapProtocol.js";
import { SolTransferProtocol } from "../protocols/solTransferProtocol.js";
import type { AgentDecision } from "../types.js";
import { AgentWallet } from "../wallet/agentWallet.js";

import type { AgentGuardrailController } from "./guardrails.js";
import type { DecisionEngine } from "./decisionEngine.js";

export interface StepResult {
  agentId: string;
  round: number;
  decision: AgentDecision;
  signature?: string;
  error?: string;
}

export class ScriptedAgent {
  private readonly transferProtocol = new SolTransferProtocol();

  constructor(
    public readonly wallet: AgentWallet,
    private readonly decisionEngine: DecisionEngine,
    private readonly guardrails?: AgentGuardrailController
  ) { }

  async runStep(round: number, peer: ScriptedAgent | undefined): Promise<StepResult> {
    const balanceSol = await this.wallet.balanceSol();
    const targetAgentId = peer ? peer.wallet.id : this.wallet.id;

    const decision = await this.decisionEngine.decide({
      round,
      balanceSol,
      targetAgentId
    });

    if (decision.type === "noop") {
      return {
        agentId: this.wallet.id,
        round,
        decision
      };
    }

    if (this.guardrails) {
      const proposedAmountSol = decision.type === "swap"
        ? decision.amountLamports / 1_000_000_000
        : decision.amountSol;

      const check = this.guardrails.evaluate({
        agentId: this.wallet.id,
        targetAgentId,
        currentBalanceSol: balanceSol,
        proposedAmountSol
      });

      if (!check.allowed) {
        return {
          agentId: this.wallet.id,
          round,
          decision: {
            type: "noop",
            reason: check.reason ?? "guardrail_blocked"
          }
        };
      }
    }

    try {
      let signature: string;

      if (decision.type === "swap") {
        const jupiterProtocol = new JupiterSwapProtocol(this.wallet.getConnection());
        const result = await jupiterProtocol.executeSwap(this.wallet.signer(), {
          inputMint: decision.inputMint,
          outputMint: decision.outputMint,
          amountLamports: decision.amountLamports
        });
        signature = result.signature;
      } else {
        if (!peer) {
          throw new Error("Cannot execute transfer without a peer agent (single agent mode)");
        }
        signature = await this.transferProtocol.execute(this.wallet, {
          to: peer.wallet.publicKey,
          amountSol: decision.amountSol,
          memo: decision.memo
        });
      }

      if (this.guardrails) {
        const spendSol = decision.type === "swap"
          ? decision.amountLamports / 1_000_000_000
          : decision.amountSol;
        this.guardrails.recordSpend(this.wallet.id, spendSol);
      }

      return {
        agentId: this.wallet.id,
        round,
        decision,
        signature
      };
    } catch (error) {
      return {
        agentId: this.wallet.id,
        round,
        decision,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
}
