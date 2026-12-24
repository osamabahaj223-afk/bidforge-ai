export interface StageDecision {
  stage: string;
  decision: string;
  reviewer_id: string;
}

/** The current decision at each stage. Expects the decisions on one document version, newest first. */
export function latestDecisions<T extends StageDecision>(newestFirst: T[]): T[] {
  const byStage = new Map<string, T>();
  for (const d of newestFirst) if (!byStage.has(d.stage)) byStage.set(d.stage, d);
  return [...byStage.values()];
}

/**
 * The approvals that count towards an export: the current one at each stage, and only one per person
 * (D-033). If one person holds several, the first they gave counts and the other stages stay open.
 */
export function countedApprovals<T extends StageDecision>(newestFirst: T[]): T[] {
  const people = new Set<string>();
  const approved = latestDecisions(newestFirst).filter((d) => d.decision === 'approved');
  return approved
    .sort((a, b) => newestFirst.indexOf(b) - newestFirst.indexOf(a))
    .filter((d) => !people.has(d.reviewer_id) && Boolean(people.add(d.reviewer_id)));
}
