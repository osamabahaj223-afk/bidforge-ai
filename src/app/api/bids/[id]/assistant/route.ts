import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { scanAndFrameUntrustedText } from '@/server/security/injection';
import { recordAuditEvent } from '@/server/services/audit';
import { rankKnowledgeHybrid, tokenizeBilingual } from '@/server/services/hybrid-retrieval';
import { callChatCompletion, normalizeProviderType, resolveLlmTarget } from '@/server/services/llm';
import { getTenantProviderPolicy } from '@/server/services/orchestrator';
import { enforceGrounding } from '@/server/services/grounding';
import { riyadhDate } from '@/server/services/saudi-submission';

const AssistantQuerySchema = z.object({
  question: z.string().trim().min(3).max(2000),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read', {
    name: 'tender_assistant',
    limit: 30,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string; title: string; customer_name: string }>(
    `SELECT id, title, customer_name FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = AssistantQuerySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid question', details: parsed.error.flatten() }, { status: 400 });
  }

  const question = parsed.data.question;
  const qTokens = new Set(tokenizeBilingual(question));

  const today = riyadhDate(new Date())!;
  const canSeeInternalCosts =
    hasPermission(auth.session.role, 'estimate:write') ||
    hasPermission(auth.session.role, 'approve:commercial') ||
    hasPermission(auth.session.role, 'approve:executive') ||
    hasPermission(auth.session.role, 'admin:manage');

  const [reqs, sources, knowledgeRows, boqRows] = await Promise.all([
    db.query<{ stable_code: string; text: string; source_file_id: string; location_page: number }>(
      `SELECT stable_code, text, source_file_id, location_page FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`,
      [auth.session.tenantId, bidId]
    ),
    db.query<{ id: string; original_name: string; extracted_pages_json: string | null }>(
      `SELECT id, original_name, extracted_pages_json FROM source_files
       WHERE tenant_id = ? AND bid_id = ? AND superseded_by IS NULL AND parse_status != 'failed'`,
      [auth.session.tenantId, bidId]
    ),
    db.query<{
      id: string;
      current_version_id: string;
      title: string;
      category: string;
      tags_json: string;
      content: string;
      source_provenance: string;
      expiry_date: string | null;
    }>(
      `SELECT ka.id, ka.current_version_id, ka.title, ka.category, ka.tags_json, av.content, av.source_provenance, ka.expiry_date
       FROM knowledge_assets ka
       JOIN asset_versions av ON av.id = ka.current_version_id AND av.tenant_id = ka.tenant_id
       LEFT JOIN bid_disabled_assets bda ON bda.bid_id = ? AND bda.asset_id = ka.id AND bda.tenant_id = ka.tenant_id
       WHERE ka.tenant_id = ?
         AND ka.lifecycle_status = 'approved'
         AND (ka.expiry_date IS NULL OR ka.expiry_date >= ?)
         AND bda.asset_id IS NULL`,
      [bidId, auth.session.tenantId, today]
    ),
    db.query<{
      item_number: string;
      section: string;
      description: string;
      unit: string;
      revised_quantity: string;
      source_page: number | null;
      source_sheet: string | null;
      source_cell: string | null;
    }>(
      `SELECT item_number, section, description, unit, revised_quantity, source_page, source_sheet, source_cell
       FROM boq_items
       WHERE tenant_id = ? AND bid_id = ?
       ORDER BY sort_order ASC LIMIT 200`,
      [auth.session.tenantId, bidId]
    ),
  ]);

  const matchingBoq = boqRows
    .map((b) => {
      const hits = tokenizeBilingual(`${b.item_number} ${b.section} ${b.description}`).filter((t) =>
        qTokens.has(t)
      ).length;
      return { ...b, hits };
    })
    .filter((b) => b.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 4);

  const validAssets = knowledgeRows
    .map((k) => ({
      id: k.id,
      versionId: k.current_version_id,
      title: k.title,
      category: k.category,
      tags: k.tags_json,
      content: k.content,
      sourceProvenance: k.source_provenance,
    }));

  const rankedKnowledge = rankKnowledgeHybrid(question, validAssets).slice(0, 3);

  const matchingReqs = reqs
    .map((r) => {
      const hits = tokenizeBilingual(r.text).filter((t) => qTokens.has(t)).length;
      return { ...r, hits };
    })
    .filter((r) => r.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 4);

  const matchingSnippets: Array<{ citation: string; excerpt: string }> = [];
  for (const sf of sources) {
    if (!sf.extracted_pages_json) continue;
    try {
      const pages = JSON.parse(sf.extracted_pages_json) as Array<{ page: number; text: string }>;
      for (const p of pages) {
        const lines = p.text.split('\n').map((l) => l.trim()).filter((l) => l.length > 15);
        for (const line of lines) {
          const hits = tokenizeBilingual(line).filter((t) => qTokens.has(t)).length;
          if (hits > 0) {
            matchingSnippets.push({
              citation: `[Source: ${sf.id}, p.${p.page}]`,
              excerpt: line.slice(0, 260),
            });
            if (matchingSnippets.length >= 4) break;
          }
        }
        if (matchingSnippets.length >= 4) break;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const policy = await getTenantProviderPolicy(db, auth.session.tenantId);
  const providerType = normalizeProviderType(policy.providerType);
  const target = resolveLlmTarget({
    providerType,
    modelName: policy.modelName,
    endpointUrl: policy.endpointUrl,
    allowExternalInference: policy.allowExternalInference,
    maxTokensPerRun: policy.maxTokensPerRun,
    workspaceKey: policy.workspaceKey,
  });

  const framedContext = scanAndFrameUntrustedText(
    [
      ...matchingReqs.map((r) => `${r.stable_code} [Source: ${r.source_file_id}, p.${r.location_page}]: ${r.text}`),
      ...matchingSnippets.map((s) => `${s.citation}: ${s.excerpt}`),
    ].join('\n'),
    'tender_assistant_context'
  );

  let answer = '';
  let mode: 'llm' | 'deterministic_grounded' = 'deterministic_grounded';

  // resolveLlmTarget already refuses external providers without consent, so a
  // local model can answer even when external inference is switched off.
  if (!policy.killSwitch && target.kind !== 'none') {
    const framedKnowledge = scanAndFrameUntrustedText(
      rankedKnowledge.map((k) => `[${k.id}] ${k.title}: ${k.content.slice(0, 300)}`).join('\n'),
      'tender_assistant_knowledge'
    );
    const llmRes = await callChatCompletion({
      target,
      maxTokens: 600,
      system:
        'You are a read-only Tender Assistant. Answer strictly using the provided tender excerpts and approved knowledge. Include citations. Never invent prices, certifications, or facts; state [NEEDS CONFIRMATION] if evidence is missing.',
      user: `Tender: ${bid.title} (${bid.customer_name})\nQuestion: ${question}\n\nEvidence:\n${framedContext.sanitizedText}\n\nApproved Knowledge:\n${framedKnowledge.sanitizedText}`,
    });
    if (llmRes.ok && llmRes.text.trim()) {
      // The model's answer must only cite evidence it was given and must not
      // carry prices; otherwise fall back to the deterministic answer.
      const grounded = enforceGrounding(llmRes.text.trim(), {
        accessibleAssetIds: new Set(rankedKnowledge.map((k) => k.id)),
        accessibleSourceFileIds: new Set([
          ...matchingReqs.map((r) => r.source_file_id),
          ...sources.map((sf) => sf.id),
        ]),
        allowPricing: false,
      });
      if (grounded.ok) {
        answer = grounded.content;
        mode = 'llm';
      }
    }
  }

  if (!answer) {
    if (
      matchingReqs.length === 0 &&
      matchingSnippets.length === 0 &&
      matchingBoq.length === 0 &&
      rankedKnowledge.every((k) => k.hybridScore === 0)
    ) {
      answer =
        '[NEEDS CONFIRMATION] No matching evidence was found in the uploaded tender files, BOQ items, or approved tenant knowledge library for this question.';
    } else {
      const parts: string[] = [];
      if (matchingReqs.length > 0) {
        parts.push(
          'Matching Tender Requirements:\n' +
            matchingReqs.map((r) => `- ${r.stable_code} [Source: ${r.source_file_id}, p.${r.location_page}]: ${r.text}`).join('\n')
        );
      }
      if (matchingBoq.length > 0) {
        parts.push(
          'Matching BOQ Items:\n' +
            matchingBoq
              .map(
                (b) =>
                  `- [BOQ: ${b.item_number}, ${b.source_sheet ?? 'BOQ'}, ${b.source_cell ?? `p.${b.source_page ?? 1}`}] ${b.description} (${b.revised_quantity} ${b.unit})`
              )
              .join('\n')
        );
      }
      if (matchingSnippets.length > 0) {
        parts.push(
          'Matching Source Excerpts:\n' + matchingSnippets.map((s) => `- ${s.citation} ${s.excerpt}`).join('\n')
        );
      }
      if (rankedKnowledge.some((k) => k.hybridScore > 0)) {
        parts.push(
          'Approved Knowledge Matches:\n' +
            rankedKnowledge
              .filter((k) => k.hybridScore > 0)
              .map((k) => `- [${k.id}] ${k.title}: ${k.content.slice(0, 220)}`)
              .join('\n')
        );
      }
      answer = parts.join('\n\n');
    }
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'ai.tender_assistant_queried',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { mode, citationCount: matchingReqs.length + matchingSnippets.length + matchingBoq.length, internalCostsExposed: false },
  });

  return NextResponse.json({
    mode,
    internalCostsRedacted: !canSeeInternalCosts,
    answer,
    citations: [
      ...matchingReqs.map((r) => `${r.stable_code} [Source: ${r.source_file_id}, p.${r.location_page}]`),
      ...matchingBoq.map((b) => `[BOQ: ${b.item_number}, ${b.source_sheet ?? 'BOQ'}, ${b.source_cell ?? `p.${b.source_page ?? 1}`}]`),
      ...matchingSnippets.map((s) => s.citation),
      ...rankedKnowledge.filter((k) => k.hybridScore > 0).map((k) => `[${k.id}] ${k.title}`),
    ],
  });
}
