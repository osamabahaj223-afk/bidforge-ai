import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { remapOrphanedRequirements } from './confirmation-details';
import { snapshotBidAndInvalidateApprovals } from './versioning';
import { extractPendingConfirmations } from '@/lib/confirmations';
import { proposalStructure, structureForBuyer, structureOfBid, type DocumentKind, type StructureEntry, type StructureKey } from '@/lib/proposal-templates/structures';
import { buildRequirementResponses, type SixStepRequirement } from '@/lib/proposal-templates/six-step';
import { bidBuyer, type BuyerChoice } from '@/lib/bid-sector/sectors';

export interface StructureView {
  structure: StructureKey;
  /** Picked from the buyer type and the sections the bid already has. */
  suggested: StructureKey;
  documentType: DocumentKind;
  language: 'en' | 'ar' | 'bilingual';
  entries: Array<StructureEntry & { present: boolean }>;
  /** Sections of the bid that are not in this format: empty ones, and ones with text or a tender lock. */
  extraEmpty: number;
  extraWritten: number;
  /** The bid's buyer type (government, private company, oil and gas), and the format that goes with it. */
  buyer: BuyerChoice;
  buyerStructure: StructureKey;
}

export async function documentLanguage(db: DatabaseAdapter, tenantId: string, bidId: string, kind: DocumentKind): Promise<'en' | 'ar' | 'bilingual'> {
  const bid = await db.queryOne<{ response_language: string | null; technical_output_language: string | null; commercial_output_language: string | null }>(
    `SELECT response_language, technical_output_language, commercial_output_language FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  const v = (kind === 'commercial' ? bid?.commercial_output_language : bid?.technical_output_language) ?? bid?.response_language;
  return v === 'ar' || v === 'bilingual' ? v : 'en';
}

const isSet = (v: unknown) => v === true || v === 1 || v === '1' || v === 't';

async function existingKeys(db: DatabaseAdapter, tenantId: string, bidId: string, kind: DocumentKind) {
  return db.query<{ id: string; section_key: string; sort_order: number; current_version_id: string | null; is_locked: unknown }>(
    `SELECT id, section_key, sort_order, current_version_id, is_locked FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = ?`,
    [tenantId, bidId, kind]
  );
}

export async function loadStructureView(db: DatabaseAdapter, tenantId: string, bidId: string, kind: DocumentKind, chosen?: StructureKey): Promise<StructureView> {
  const bid = await db.queryOne<{ customer_name: string; buyer_sector: string | null; oil_gas_buyer: string | null }>(
    `SELECT customer_name, buyer_sector, oil_gas_buyer FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  const allKeys = await db.query<{ section_key: string }>(`SELECT section_key FROM draft_sections WHERE tenant_id = ? AND bid_id = ?`, [tenantId, bidId]);
  const buyer = bidBuyer(bid ?? {});
  const suggested = structureOfBid(bid?.customer_name, allKeys.map((r) => r.section_key), bid ? buyer : null);
  const structure = chosen ?? suggested;
  const rows = await existingKeys(db, tenantId, bidId, kind);
  const keys = new Set(rows.map((r) => r.section_key));
  const inFormat = new Set(proposalStructure(structure, kind).map((e) => e.key));
  return {
    structure,
    suggested,
    documentType: kind,
    language: await documentLanguage(db, tenantId, bidId, kind),
    entries: proposalStructure(structure, kind).map((e) => ({ ...e, present: e.level === 'generated' || keys.has(e.key) })),
    extraEmpty: rows.filter((r) => !inFormat.has(r.section_key) && !r.current_version_id && !isSet(r.is_locked)).length,
    extraWritten: rows.filter((r) => !inFormat.has(r.section_key) && (r.current_version_id || isSet(r.is_locked))).length,
    buyer,
    buyerStructure: structureForBuyer(buyer),
  };
}

/**
 * Adds the sections a person picked from a structure, in the structure's order, after the sections the
 * bid already has. Existing sections are never renamed, moved or deleted, so written text stays.
 */
export async function addStructureSections(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  kind: DocumentKind;
  structure: StructureKey;
  keys: string[];
}): Promise<{ ok: true; added: Array<{ sectionId: string; sectionKey: string; title: string }> } | { ok: false; status: number; error: string }> {
  const { db, tenantId, bidId, actorId, kind, structure } = params;
  const entries = proposalStructure(structure, kind);
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const bad = params.keys.filter((k) => !byKey.has(k) || byKey.get(k)!.level === 'generated');
  if (bad.length) return { ok: false, status: 400, error: `Not a section of this structure: ${bad.join(', ')}` };
  const language = await documentLanguage(db, tenantId, bidId, kind);
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    const existing = await existingKeys(tx, tenantId, bidId, kind);
    const have = new Set(existing.map((r) => r.section_key));
    const wanted = new Set(params.keys);
    let order = existing.reduce((m, s) => Math.max(m, Number(s.sort_order) || 0), 0);
    const added: Array<{ sectionId: string; sectionKey: string; title: string }> = [];
    for (const e of entries) {
      if (!wanted.has(e.key) || have.has(e.key)) continue;
      order += 1;
      const sectionId = randomId('sec');
      const title = language === 'ar' ? e.titleAr : e.titleEn;
      await tx.execute(
        `INSERT INTO draft_sections
         (id, tenant_id, bid_id, document_type, section_key, title, title_ar, description, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sectionId, tenantId, bidId, kind, e.key, title, e.titleAr, '', `${order}.`, order, null, 1, e.level === 'if_applicable' ? 1 : 0, language === 'ar' ? 'rtl' : 'ltr', now]
      );
      added.push({ sectionId, sectionKey: e.key, title });
    }
    if (added.length > 0) {
      // New sections can take requirements that had no section, or whose section was removed.
      await remapOrphanedRequirements(tx, tenantId, bidId);
      await recordAuditEvent(tx, {
        tenantId,
        actorId,
        eventType: 'section.structure_added',
        resourceType: 'bid',
        resourceId: bidId,
        metadata: { documentType: kind, structure, sectionKeys: added.map((a) => a.sectionKey) },
      });
      await snapshotBidAndInvalidateApprovals({ db: tx, tenantId, bidId, documentType: kind, actorId, summaryNote: `Added ${added.length} ${structure} ${kind} section(s)` });
    }
    return { ok: true as const, added };
  }, tenantId);
}

/**
 * Makes one document follow a format: adds its missing required sections, puts the format's sections in
 * order under their official headings, and removes sections that are not in the format when they are
 * empty. A section with written text, or one locked by the tender, always stays, after the format's own.
 */
export async function applyStructure(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  kind: DocumentKind;
  structure: StructureKey;
}): Promise<{ added: number; removed: number; kept: number }> {
  const { db, tenantId, bidId, actorId, kind, structure } = params;
  const entries = proposalStructure(structure, kind).filter((e) => e.level !== 'generated');
  const language = await documentLanguage(db, tenantId, bidId, kind);
  const now = new Date().toISOString();
  return db.transaction(async (tx) => {
    const existing = await existingKeys(tx, tenantId, bidId, kind);
    const byKey = new Map(existing.map((r) => [r.section_key, r]));
    const inFormat = new Set(entries.map((e) => e.key));
    let order = 0;
    let added = 0;
    let removed = 0;
    let kept = 0;
    for (const e of entries) {
      const row = byKey.get(e.key);
      if (!row && e.level !== 'required') continue;
      order += 1;
      const title = language === 'ar' ? e.titleAr : e.titleEn;
      if (row) {
        await tx.execute(`UPDATE draft_sections SET title = ?, title_ar = ?, section_number = ?, sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [title, e.titleAr, `${order}.`, order, now, row.id, tenantId]);
        // An unwritten section takes the document's language; written text keeps its own direction.
        if (!row.current_version_id) {
          await tx.execute(`UPDATE draft_sections SET rtl_direction = ? WHERE id = ? AND tenant_id = ?`, [language === 'ar' ? 'rtl' : 'ltr', row.id, tenantId]);
        }
      } else {
        added += 1;
        await tx.execute(
          `INSERT INTO draft_sections
           (id, tenant_id, bid_id, document_type, section_key, title, title_ar, description, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, NULL, ?, ?, ?, ?)`,
          [randomId('sec'), tenantId, bidId, kind, e.key, title, e.titleAr, `${order}.`, order, 1, 0, language === 'ar' ? 'rtl' : 'ltr', now]
        );
      }
    }
    for (const row of existing) {
      if (inFormat.has(row.section_key)) continue;
      if (!row.current_version_id && !isSet(row.is_locked)) {
        removed += 1;
        await tx.execute(`DELETE FROM draft_sections WHERE id = ? AND tenant_id = ? AND current_version_id IS NULL`, [row.id, tenantId]);
        continue;
      }
      kept += 1;
      order += 1;
      await tx.execute(`UPDATE draft_sections SET section_number = ?, sort_order = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [`${order}.`, order, now, row.id, tenantId]);
    }
    // Requirements linked to a section this format removed, or to none, are linked to the new sections.
    await remapOrphanedRequirements(tx, tenantId, bidId);
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'section.structure_applied',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { documentType: kind, structure, added, removed, kept },
    });
    await snapshotBidAndInvalidateApprovals({ db: tx, tenantId, bidId, documentType: kind, actorId, summaryNote: `Applied the ${structure} format to the ${kind} document` });
    return { added, removed, kept };
  }, tenantId);
}

/**
 * Writes the "Responses to Tender Requirements" section of the technical proposal with the six-step
 * method, one block per technical requirement, as a new version of that section. Gaps are left as
 * confirmation markers, which hold final export until a person fills them.
 */
export async function writeRequirementResponses(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
}): Promise<{ sectionId: string; versionNumber: number; requirements: number; openMarkers: number }> {
  const { db, tenantId, bidId, actorId } = params;
  const language = await documentLanguage(db, tenantId, bidId, 'technical');
  const lang = language === 'ar' ? 'ar' : 'en';
  const rows = await db.query<{
    stable_code: string;
    trace_code: string | null;
    requirement_type: string | null;
    responsible_agent: string | null;
    text: string;
    mandatory: unknown;
    response_text: string | null;
    interpretation: string | null;
    evidence_text: string | null;
    clause_ref: string | null;
    location_page: number | null;
    original_name: string | null;
    stale: unknown;
  }>(
    `SELECT r.stable_code, r.trace_code, r.requirement_type, r.responsible_agent, r.text, r.mandatory, r.response_text, r.interpretation, r.evidence_text,
            r.clause_ref, r.location_page, sf.original_name, r.stale
     FROM extracted_requirements r LEFT JOIN source_files sf ON sf.id = r.source_file_id
     WHERE r.tenant_id = ? AND r.bid_id = ? ORDER BY COALESCE(r.trace_code, r.stable_code)`,
    [tenantId, bidId]
  );
  const yes = (v: unknown) => v === true || v === 1 || v === '1' || v === 't';
  const live = rows.filter((r) => !yes(r.stale));
  // Typed requirements: technical ones only. A bid read before typing existed keeps all of them.
  const typed = live.some((r) => r.requirement_type);
  const technical = live.filter((r) => !typed || r.requirement_type === 'technical' || r.responsible_agent === 'technical');
  const reqs: SixStepRequirement[] = technical.map((r) => ({
    code: r.trace_code ?? r.stable_code,
    text: r.text,
    source: { fileName: r.original_name, page: r.location_page, clause: r.clause_ref },
    interpretation: r.interpretation ?? '',
    response: r.response_text ?? '',
    evidence: r.evidence_text ?? '',
    mandatory: yes(r.mandatory),
  }));
  const content = buildRequirementResponses(reqs, lang);
  const openMarkers = extractPendingConfirmations(content).length;
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    let section = await tx.queryOne<{ id: string }>(
      `SELECT id FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = 'technical' AND section_key = 'requirement_responses'`,
      [tenantId, bidId]
    );
    if (!section) {
      const added = await addStructureSectionsInTx(tx, tenantId, bidId, language, now);
      section = { id: added };
    }
    const max = await tx.queryOne<{ v: number | null }>(`SELECT MAX(version_number) AS v FROM draft_versions WHERE tenant_id = ? AND section_id = ?`, [tenantId, section.id]);
    const versionNumber = Number(max?.v ?? 0) + 1;
    const versionId = randomId('dv');
    await tx.execute(
      `INSERT INTO draft_versions (id, tenant_id, section_id, version_number, content, citations_json, needs_confirmation_count, model_provider, model_name, prompt_version, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, '[]', ?, 'rules', 'six-step', 'six-step-v1', ?, ?)`,
      [versionId, tenantId, section.id, versionNumber, content, openMarkers, actorId, now]
    );
    await tx.execute(`UPDATE draft_sections SET current_version_id = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`, [versionId, now, section.id, tenantId]);
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'section.requirement_responses_written',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { sectionId: section.id, versionNumber, requirements: reqs.length, openMarkers },
    });
    await snapshotBidAndInvalidateApprovals({ db: tx, tenantId, bidId, documentType: 'technical', actorId, summaryNote: 'Requirement responses written with the six-step method' });
    return { sectionId: section.id, versionNumber, requirements: reqs.length, openMarkers };
  }, tenantId);
}

async function addStructureSectionsInTx(tx: DatabaseAdapter, tenantId: string, bidId: string, language: 'en' | 'ar' | 'bilingual', now: string): Promise<string> {
  const e = proposalStructure('government', 'technical').find((x) => x.key === 'requirement_responses')!;
  const max = await tx.queryOne<{ m: number | null }>(
    `SELECT MAX(sort_order) AS m FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = 'technical'`,
    [tenantId, bidId]
  );
  const order = Number(max?.m ?? 0) + 1;
  const id = randomId('sec');
  await tx.execute(
    `INSERT INTO draft_sections
     (id, tenant_id, bid_id, document_type, section_key, title, title_ar, description, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at)
     VALUES (?, ?, ?, 'technical', 'requirement_responses', ?, ?, '', ?, ?, NULL, TRUE, FALSE, ?, ?)`,
    [id, tenantId, bidId, language === 'ar' ? e.titleAr : e.titleEn, e.titleAr, `${order}.`, order, language === 'ar' ? 'rtl' : 'ltr', now]
  );
  return id;
}
