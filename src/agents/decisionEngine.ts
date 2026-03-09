import type { AgentDecision } from "../types.js";

export interface DecisionContext {
  round: number;
  balanceSol: number;
  targetAgentId: string;
}

export interface DecisionEngine {
  decide(context: DecisionContext): AgentDecision | Promise<AgentDecision>;
}

export class ThresholdTransferDecisionEngine implements DecisionEngine {
  constructor(
    private readonly minRetainedSol: number,
    private readonly transferSol: number
  ) {}

  decide(context: DecisionContext): AgentDecision {
    const minimumBalanceNeeded = this.minRetainedSol + this.transferSol;

    if (context.balanceSol < minimumBalanceNeeded) {
      return {
        type: "noop",
        reason: `insufficient_balance(${context.balanceSol.toFixed(6)} SOL)`
      };
    }

    return {
      type: "transfer_to_peer",
      amountSol: this.transferSol,
      memo: `agentic-wallet round=${context.round} target=${context.targetAgentId}`
    };
  }
}
