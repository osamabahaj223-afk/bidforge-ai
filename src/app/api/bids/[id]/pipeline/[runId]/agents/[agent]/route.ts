import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { decidePipelineAgent, findPipelineBid, runPipelineAgent } from '@/server/services/bid-pipeline';
import { PIPELINE_AGENT_KEYS, PIPELINE_FACT_KEYS, RULES_MODEL_ID } from '@/lib/bid-agent/pipeline';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('run'), model: z.string().trim().min(1).max(200).default(RULES_MODEL_ID) }),
  z.object({
    action: z.enum(['accept', 'skip']),
    note: z.string().trim().max(1000).default(''),
    applyFacts: z.array(z.enum(PIPELINE_FACT_KEYS)).max(PIPELINE_FACT_KEYS.length).default([]),
    draftSections: z.array(z.string().trim().min(1).max(120)).max(60).default([]),
  }),
]);

/** Runs one agent of a pipeline run, or records the decision on what it proposed. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; runId: string; agent: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid-pipeline-agent', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, runId, agent } = await context.params;
  const agentKey = z.enum(PIPELINE_AGENT_KEYS).safeParse(agent);
  if (!agentKey.success) return NextResponse.json({ error: 'Unknown agent' }, { status: 404 });
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findPipelineBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = ActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', details: parsed.error.flatten() }, { status: 400 });
  const ctx = { db, tenantId: auth.session.tenantId, userId: auth.session.userId, canSeePrices: canSeePrices(auth.session.role) };
  const body = parsed.data;
  const result =
    body.action === 'run'
      ? await runPipelineAgent(ctx, bid, runId, agentKey.data, body.model)
      : await decidePipelineAgent(ctx, bid, runId, agentKey.data, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ run: result.run });
}
