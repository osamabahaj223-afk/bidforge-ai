/**
 * Details a person enters against the "needs confirmation" statements of a proposal section.
 *
 * Each row belongs to one section and one statement (by statementKey, see src/lib/confirmations.ts).
 * - status 'provided': the details are saved; the statement still waits for a person's Confirm.
 * - status 'confirmed': a person confirmed the statement, with or without details.
 * Redrafts read these rows, so an answer is never lost when a section is drafted again, and the model
 * prompt gets them as facts from the bid team.
 */
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import {
  CONFIRMATION_DETAILS_MAX,
  statementKey,
  type SavedConfirmationDetail,
} from '@/lib/confirmations';
import {
  computeRequirementSectionMappings,
  REQUIREMENT_MATCH_THRESHOLD,
  scoreRequirementForSection,
} from './template-analyzer';

export interface ConfirmationDetailRow {
  id: string;
  section_id: string;
  statement_key: string;
  statement: string;
  details: string;
  status: 'provided' | 'confirmed';
  confirmed_by: string | null;
  confirmed_at: string | null;
  updated_at: string;
}

export async function listSectionConfirmationDetails(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string,
  sectionId: string
): Promise<ConfirmationDetailRow[]> {
  return db.query<ConfirmationDetailRow>(
    `SELECT id, section_id, statement_key, statement, details, status, confirmed_by, confirmed_at, updated_at
     FROM section_confirmation_details
     WHERE tenant_id = ? AND bid_id = ? AND section_id = ?
     ORDER BY created_at ASC`,
    [tenantId, bidId, sectionId]
  );
}

export function toSavedDetails(rows: ConfirmationDetailRow[]): SavedConfirmationDetail[] {
  return rows.map((r) => ({ id: r.id, statementKey: r.statement_key, details: r.details ?? '', status: r.status }));
}

export interface ConfirmationDetailInput {
  statement: string;
  details: string;
  /** true: a person confirms the statement now. false: only save the details. */
  confirm: boolean;
}

/**
 * Saves details for one or more statements of a section, in one transaction. A row that is already
 * confirmed stays confirmed when its details are saved again. Returns the rows as stored.
 */
export async function saveConfirmationDetails(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  sectionId: string;
  actorId: string;
  items: ConfirmationDetailInput[];
}): Promise<ConfirmationDetailRow[]> {
  const { db, tenantId, bidId, sectionId, actorId } = params;
  const now = new Date().toISOString();
  return db.transaction(async (tx) => {
    const out: ConfirmationDetailRow[] = [];
    for (const item of params.items) {
      const statement = item.statement.trim().slice(0, 2000);
      const details = item.details.trim().slice(0, CONFIRMATION_DETAILS_MAX);
      const key = statementKey(statement);
      const existing = await tx.queryOne<ConfirmationDetailRow>(
        `SELECT id, section_id, statement_key, statement, details, status, confirmed_by, confirmed_at, updated_at
         FROM section_confirmation_details WHERE tenant_id = ? AND section_id = ? AND statement_key = ?`,
        [tenantId, sectionId, key]
      );
      const status: 'provided' | 'confirmed' = item.confirm || existing?.status === 'confirmed' ? 'confirmed' : 'provided';
      const confirmedBy = item.confirm ? actorId : (existing?.confirmed_by ?? null);
      const confirmedAt = item.confirm ? now : (existing?.confirmed_at ?? null);
      if (existing) {
        await tx.execute(
          `UPDATE section_confirmation_details
           SET statement = ?, details = ?, status = ?, confirmed_by = ?, confirmed_at = ?, updated_by = ?, updated_at = ?
           WHERE id = ? AND tenant_id = ?`,
          [statement, details, status, confirmedBy, confirmedAt, actorId, now, existing.id, tenantId]
        );
        out.push({ ...existing, statement, details, status, confirmed_by: confirmedBy, confirmed_at: confirmedAt, updated_at: now });
      } else {
        const id = randomId('cd');
        await tx.execute(
          `INSERT INTO section_confirmation_details
           (id, tenant_id, bid_id, section_id, statement_key, statement, details, status, confirmed_by, confirmed_at, updated_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, bidId, sectionId, key, statement, details, status, confirmedBy, confirmedAt, actorId, now, now]
        );
        out.push({ id, section_id: sectionId, statement_key: key, statement, details, status, confirmed_by: confirmedBy, confirmed_at: confirmedAt, updated_at: now });
      }
    }
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'section.confirmation_details_saved',
      resourceType: 'draft_section',
      resourceId: sectionId,
      metadata: {
        bidId,
        saved: out.length,
        confirmed: params.items.filter((i) => i.confirm).length,
        withDetails: out.filter((r) => r.details.length > 0).length,
      },
    });
    return out;
  }, tenantId);
}

/** Ids of the confirmed details of one section: the only ones a [Team: id] citation may name. */
export async function confirmedDetailIds(db: DatabaseAdapter, tenantId: string, sectionId: string): Promise<Set<string>> {
  const rows = await db.query<{ id: string }>(
    `SELECT id FROM section_confirmation_details WHERE tenant_id = ? AND section_id = ? AND status = 'confirmed'`,
    [tenantId, sectionId]
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * Re-links requirements whose section no longer exists, or that were never linked, to the bid's current
 * sections. Requirements linked to a section that still exists keep that link, so a person's choice on the
 * Requirements step is never overwritten. Run after the section list changes (a format applied, sections
 * added) and before drafting, so a section is not drafted as having "no requirements" only because its
 * requirements still point at a section that was replaced.
 */
export async function remapOrphanedRequirements(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string
): Promise<{ checked: number; relinked: number }> {
  const [reqs, sections] = await Promise.all([
    db.query<{ id: string; text: string; category: string; location_section: string | null; citation_quote: string | null; mapped_section_key: string | null }>(
      `SELECT id, text, category, location_section, citation_quote, mapped_section_key FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`,
      [tenantId, bidId]
    ),
    db.query<{ section_key: string; title: string; document_type: 'technical' | 'commercial' }>(
      `SELECT section_key, title, document_type FROM draft_sections WHERE tenant_id = ? AND bid_id = ? ORDER BY sort_order ASC`,
      [tenantId, bidId]
    ),
  ]);
  if (sections.length === 0) return { checked: 0, relinked: 0 };
  const keys = new Set(sections.map((s) => s.section_key));
  const orphans = reqs.filter((r) => !r.mapped_section_key || !keys.has(r.mapped_section_key));
  if (orphans.length === 0) return { checked: 0, relinked: 0 };

  const mappings = computeRequirementSectionMappings(orphans, sections);
  const now = new Date().toISOString();
  let relinked = 0;
  for (const m of mappings) {
    const before = orphans.find((o) => o.id === m.requirementId)?.mapped_section_key ?? null;
    if (m.mappedSectionKey === before) continue;
    if (m.mappedSectionKey) relinked += 1;
    await db.execute(
      `UPDATE extracted_requirements
       SET mapped_section_key = ?, mapped_document_type = ?, suggested_section_title = ?, unmapped_review_required = ?, updated_at = ?
       WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
      [m.mappedSectionKey, m.mappedDocumentType, m.suggestedSectionTitle, Boolean(m.unmappedReviewRequired), now, m.requirementId, bidId, tenantId]
    );
  }
  return { checked: orphans.length, relinked };
}

/**
 * Requirements that fit a section by wording but are linked elsewhere or nowhere, best first. Used when no
 * requirement is linked to the section, so the draft can show what the tender says about this topic and
 * say plainly that the link still needs a person.
 */
export function relatedRequirementsForSection<
  R extends { text: string; category: string; mapped_section_key: string | null; location_section?: string | null; citation_quote?: string | null },
>(
  reqs: R[],
  section: { section_key: string; title: string },
  opts: { includeCommercial: boolean; limit?: number }
): R[] {
  return reqs
    .filter((r) => opts.includeCommercial || r.category !== 'Commercial')
    .map((r) => ({ r, score: scoreRequirementForSection(r, section) }))
    .filter((x) => x.score >= REQUIREMENT_MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 8)
    .map((x) => x.r);
}

/**
 * The section each requirement belongs to, without writing anything: its saved link when that section
 * still exists, otherwise the best match among the current sections by the tender's own wording. For
 * readers that may not change data, such as the agents, which only propose (D-013).
 */
export function effectiveSectionKeys<
  R extends { id?: string; stable_code: string; text: string; category: string; mapped_section_key: string | null; location_section?: string | null; citation_quote?: string | null },
>(reqs: R[], sections: Array<{ section_key: string; title: string; document_type?: 'technical' | 'commercial' }>): Map<string, string | null> {
  const keys = new Set(sections.map((s) => s.section_key));
  const out = new Map<string, string | null>();
  const orphans: R[] = [];
  for (const r of reqs) {
    if (r.mapped_section_key && keys.has(r.mapped_section_key)) out.set(r.stable_code, r.mapped_section_key);
    else orphans.push(r);
  }
  if (orphans.length > 0 && sections.length > 0) {
    const mappings = computeRequirementSectionMappings(
      orphans.map((r) => ({ ...r, id: r.stable_code })),
      sections
    );
    for (const m of mappings) out.set(m.requirementId, m.mappedSectionKey);
  }
  return out;
}
