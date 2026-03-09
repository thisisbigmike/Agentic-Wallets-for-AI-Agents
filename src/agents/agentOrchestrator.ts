import type { StepResult } from "./scriptedAgent.js";
import { ScriptedAgent } from "./scriptedAgent.js";

export interface RoundReport {
  round: number;
  steps: StepResult[];
}

export class AgentOrchestrator {
  constructor(private readonly agents: ScriptedAgent[]) {
    if (agents.length < 1) {
      throw new Error("AgentOrchestrator requires at least 1 agent.");
    }
  }

  async run(rounds: number, signal?: AbortSignal): Promise<RoundReport[]> {
    const reports: RoundReport[] = [];

    for (let round = 1; round <= rounds; round += 1) {
      if (signal?.aborted) {
        break;
      }

      const steps: StepResult[] = [];

      for (let index = 0; index < this.agents.length; index += 1) {
        if (signal?.aborted) {
          break;
        }

        const agent = this.agents[index];
        const peer = this.agents.length > 1 ? this.agents[(index + 1) % this.agents.length] : undefined;
        const result = await agent.runStep(round, peer);
        steps.push(result);
      }

      reports.push({ round, steps });
    }

    return reports;
  }
}
