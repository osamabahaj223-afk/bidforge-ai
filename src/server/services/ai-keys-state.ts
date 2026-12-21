import type { DatabaseAdapter } from '../db/adapter';
import { getAiGateStatus, getAiKeyAssignment, listAiKeys } from './ai-credentials';
import { listModelOptions } from './bid-pipeline';
import type { AgentModelInfo, AiGateStatus, AiKeyAssignment, AiKeyView } from '@/lib/ai/providers';

/** Everything the AI dashboard shows about keys: the keys, which agent uses which, the checks, and each agent's model. */
export interface AiKeysState {
  keys: AiKeyView[];
  assignment: AiKeyAssignment;
  gate: AiGateStatus;
  agents: AgentModelInfo[];
}

export async function loadAiKeysState(db: DatabaseAdapter, tenantId: string, options: { isAdmin: boolean }): Promise<AiKeysState> {
  const [keys, assignment, gate, models] = await Promise.all([
    listAiKeys(db, tenantId, options),
    getAiKeyAssignment(db, tenantId),
    getAiGateStatus(db, tenantId),
    listModelOptions(db, tenantId),
  ]);
  return { keys, assignment, gate, agents: models.agents };
}
