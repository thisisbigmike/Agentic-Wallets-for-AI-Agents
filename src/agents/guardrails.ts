export interface GuardrailOptions {
  minBalanceFloorSol: number;
  maxDailySpendSol: number;
  allowedTargetAgentIds: string[];
  now?: () => Date;
}

export interface GuardrailContext {
  agentId: string;
  targetAgentId: string;
  currentBalanceSol: number;
  proposedAmountSol: number;
}

export interface GuardrailCheckResult {
  allowed: boolean;
  reason?: string;
}

interface DailySpendRecord {
  dateKey: string;
  spentSol: number;
}

const ALLOW_ALL_TARGETS = "*";

function dateKeyFor(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseAllowedTargetAgentIds(value: string): string[] {
  const normalized = value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (normalized.length === 0) {
    return [ALLOW_ALL_TARGETS];
  }

  const unique = [...new Set(normalized)];
  if (unique.includes(ALLOW_ALL_TARGETS)) {
    return [ALLOW_ALL_TARGETS];
  }

  return unique;
}

export class AgentGuardrailController {
  private readonly allowAllTargets: boolean;
  private readonly allowedTargetSet: Set<string>;
  private readonly spendByAgent = new Map<string, DailySpendRecord>();

  constructor(private readonly options: GuardrailOptions) {
    this.allowAllTargets = options.allowedTargetAgentIds.includes(ALLOW_ALL_TARGETS);
    this.allowedTargetSet = new Set(options.allowedTargetAgentIds);
  }

  evaluate(context: GuardrailContext): GuardrailCheckResult {
    if (!this.allowAllTargets && !this.allowedTargetSet.has(context.targetAgentId)) {
      return {
        allowed: false,
        reason: `target_not_allowlisted(${context.targetAgentId})`
      };
    }

    const remainingBalance = context.currentBalanceSol - context.proposedAmountSol;
    if (remainingBalance < this.options.minBalanceFloorSol) {
      return {
        allowed: false,
        reason: `min_balance_floor_violation(after=${remainingBalance.toFixed(6)} floor=${this.options.minBalanceFloorSol.toFixed(6)})`
      };
    }

    const dailySpend = this.currentDailySpend(context.agentId);
    if (dailySpend + context.proposedAmountSol > this.options.maxDailySpendSol) {
      return {
        allowed: false,
        reason: `daily_spend_cap_exceeded(spent=${dailySpend.toFixed(6)} cap=${this.options.maxDailySpendSol.toFixed(6)})`
      };
    }

    return { allowed: true };
  }

  recordSpend(agentId: string, amountSol: number): void {
    const now = this.currentTime();
    const key = dateKeyFor(now);
    const existing = this.spendByAgent.get(agentId);
    if (!existing || existing.dateKey !== key) {
      this.spendByAgent.set(agentId, {
        dateKey: key,
        spentSol: amountSol
      });
      return;
    }

    existing.spentSol += amountSol;
  }

  private currentDailySpend(agentId: string): number {
    const now = this.currentTime();
    const key = dateKeyFor(now);
    const existing = this.spendByAgent.get(agentId);
    if (!existing || existing.dateKey !== key) {
      this.spendByAgent.set(agentId, { dateKey: key, spentSol: 0 });
      return 0;
    }

    return existing.spentSol;
  }

  private currentTime(): Date {
    return this.options.now ? this.options.now() : new Date();
  }
}
