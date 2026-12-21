import { z } from 'zod';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { snapshotBidAndInvalidateApprovals } from './versioning';
import { loadLatestTenderIntelligenceReport } from './tender-intelligence';
import { PARTY_ROLES, RELATED_PARTY_RELATIONSHIPS, RELATIONSHIPS, codesOf } from '@/lib/configuration/catalogue';
import {
  ProjectConfigurationSchema,
  changedSections,
  emptyConfiguration,
  normaliseConfiguration,
  outputLanguageOf,
  validateConfiguration,
  type ConfigurationIssue,
  type ProjectConfiguration,
} from '@/lib/configuration/schema';
import {
  configurationQuestions,
  suggestionsFromReport,
  type ConfigurationQuestion,
  type DetectedSuggestion,
  type PartyView,
} from '@/lib/configuration/questions';

export interface ConfigurationVersionSummary {
  version: number;
  changedSections: string[];
  changeNote: string;
  changedBy: string | null;
  changedByName: string | null;
  createdAt: string;
}

export interface PartyRow extends PartyView {
  companyProfileId: string | null;
  customRoles: string[];
  customRelationship: string | null;
  evidenceNote: string;
  credentialBasis: string;
  responsibilities: string;
}

export interface ConfigurationView {
  configuration: ProjectConfiguration;
  version: number | null;
  history: ConfigurationVersionSummary[];
  parties: PartyRow[];
  questions: ConfigurationQuestion[];
  suggestions: DetectedSuggestion[];
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadCurrentConfiguration(
  db: DatabaseAdapter,
  tenantId: string,
  bidId: string
): Promise<{ configuration: ProjectConfiguration; version: number | null }> {
  const row = await db.queryOne<{ version: number; config_json: string }>(
    `SELECT version, config_json FROM bid_configurations WHERE tenant_id = ? AND bid_id = ? ORDER BY version DESC LIMIT 1`,
    [tenantId, bidId]
  );
  if (!row) return { configuration: emptyConfiguration(), version: null };
  const parsed = ProjectConfigurationSchema.safeParse(parseJson(row.config_json, {}));
  return { configuration: parsed.success ? parsed.data : emptyConfiguration(), version: Number(row.version) };
}

export async function listParties(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<PartyRow[]> {
  const rows = await db.query<{
    id: string;
    name: string;
    company_profile_id: string | null;
    roles_json: string;
    custom_roles_json: string;
    relationship: string | null;
    custom_relationship: string | null;
    relationship_status: 'unconfirmed' | 'stated' | 'evidenced';
    evidence_note: string;
    credential_basis: string;
    responsibilities: string;
  }>(
    `SELECT id, name, company_profile_id, roles_json, custom_roles_json, relationship, custom_relationship, relationship_status,
            evidence_note, credential_basis, responsibilities
     FROM bid_parties WHERE tenant_id = ? AND bid_id = ? ORDER BY sort_order ASC, created_at ASC`,
    [tenantId, bidId]
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    companyProfileId: r.company_profile_id,
    roles: parseJson<string[]>(r.roles_json, []),
    customRoles: parseJson<string[]>(r.custom_roles_json, []),
    relationship: r.relationship,
    customRelationship: r.custom_relationship,
    relationshipStatus: r.relationship_status,
    evidenceNote: r.evidence_note,
    credentialBasis: r.credential_basis,
    responsibilities: r.responsibilities,
  }));
}

export async function buildConfigurationView(db: DatabaseAdapter, tenantId: string, bidId: string): Promise<ConfigurationView> {
  const { configuration, version } = await loadCurrentConfiguration(db, tenantId, bidId);
  const historyRows = await db.query<{
    version: number;
    changed_sections_json: string;
    change_note: string;
    changed_by: string | null;
    display_name: string | null;
    created_at: string;
  }>(
    `SELECT c.version, c.changed_sections_json, c.change_note, c.changed_by, u.name AS display_name, c.created_at
     FROM bid_configurations c LEFT JOIN users u ON u.id = c.changed_by
     WHERE c.tenant_id = ? AND c.bid_id = ? ORDER BY c.version DESC LIMIT 50`,
    [tenantId, bidId]
  );
  const parties = await listParties(db, tenantId, bidId);
  const report = (await loadLatestTenderIntelligenceReport(db, tenantId, bidId))?.report ?? null;
  return {
    configuration,
    version,
    history: historyRows.map((h) => ({
      version: Number(h.version),
      changedSections: parseJson<string[]>(h.changed_sections_json, []),
      changeNote: h.change_note,
      changedBy: h.changed_by,
      changedByName: h.display_name,
      createdAt: String(h.created_at),
    })),
    parties,
    questions: configurationQuestions(configuration, parties, report),
    suggestions: suggestionsFromReport(report),
  };
}

export type SaveConfigurationResult =
  | { ok: true; version: number; changed: string[]; invalidatedApprovals: number }
  | { ok: false; status: 400; issues: ConfigurationIssue[] }
  | { ok: false; status: 409; code: 'language_change_needs_confirmation'; documents: Array<'technical' | 'commercial'> };

/**
 * Saves a new configuration version. A save that changes nothing keeps the current version.
 * Changing the output language of a document that already has approvals needs the person's
 * confirmation; once confirmed, a new document version is taken and those approvals are invalidated
 * (the language is part of the document's content hash).
 */
export async function saveConfiguration(params: {
  db: DatabaseAdapter;
  tenantId: string;
  bidId: string;
  actorId: string;
  input: unknown;
  changeNote: string;
  confirmLanguageChange: boolean;
}): Promise<SaveConfigurationResult> {
  const { db, tenantId, bidId, actorId } = params;
  const parsed = ProjectConfigurationSchema.safeParse(params.input);
  if (!parsed.success) {
    return { ok: false, status: 400, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: 'unknown_code' as const })) };
  }
  const next = normaliseConfiguration(parsed.data);
  const issues = validateConfiguration(next);
  if (issues.length > 0) return { ok: false, status: 400, issues };

  const current = await loadCurrentConfiguration(db, tenantId, bidId);
  const changed = changedSections(current.version === null ? null : current.configuration, next);
  if (current.version !== null && changed.length === 0) {
    return { ok: true, version: current.version, changed: [], invalidatedApprovals: 0 };
  }

  const bid = await db.queryOne<{ technical_output_language: string | null; commercial_output_language: string | null }>(
    `SELECT technical_output_language, commercial_output_language FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
  const languageChanges: Array<'technical' | 'commercial'> = [];
  for (const doc of ['technical', 'commercial'] as const) {
    const before = doc === 'technical' ? bid?.technical_output_language ?? null : bid?.commercial_output_language ?? null;
    if ((outputLanguageOf(next, doc) ?? null) !== before) languageChanges.push(doc);
  }
  if (languageChanges.length > 0 && !params.confirmLanguageChange) {
    const approved = await db.query<{ document_type: 'technical' | 'commercial' }>(
      `SELECT DISTINCT document_type FROM approvals WHERE tenant_id = ? AND bid_id = ? AND decision = 'approved'`,
      [tenantId, bidId]
    );
    const affected = languageChanges.filter((d) => approved.some((a) => a.document_type === d));
    if (affected.length > 0) return { ok: false, status: 409, code: 'language_change_needs_confirmation', documents: affected };
  }

  return db.transaction(async (tx) => {
    const last = await tx.queryOne<{ version: number | null }>(
      `SELECT MAX(version) AS version FROM bid_configurations WHERE tenant_id = ? AND bid_id = ?`,
      [tenantId, bidId]
    );
    const version = Number(last?.version ?? 0) + 1;
    const now = new Date().toISOString();
    await tx.execute(
      `INSERT INTO bid_configurations (id, tenant_id, bid_id, version, config_json, changed_sections_json, change_note, changed_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomId('cfg'), tenantId, bidId, version, JSON.stringify(next), JSON.stringify(changed), params.changeNote.slice(0, 500), actorId, now]
    );
    await tx.execute(
      `UPDATE bids SET configuration_version = ?, technical_output_language = ?, commercial_output_language = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [version, outputLanguageOf(next, 'technical'), outputLanguageOf(next, 'commercial'), now, bidId, tenantId]
    );
    await recordAuditEvent(tx, {
      tenantId,
      actorId,
      eventType: 'bid.configuration_changed',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { version, changedSections: changed, changeNote: params.changeNote.slice(0, 200), languageChanges },
    });
    let invalidated = 0;
    for (const doc of languageChanges) {
      const snap = await snapshotBidAndInvalidateApprovals({
        db: tx,
        tenantId,
        bidId,
        documentType: doc,
        actorId,
        summaryNote: `Output language of the ${doc} proposal changed in project setup`,
      });
      invalidated += snap.invalidatedApprovals;
    }
    return { ok: true as const, version, changed, invalidatedApprovals: invalidated };
  }, tenantId);
}

const ROLE_CODES = codesOf(PARTY_ROLES);
const RELATIONSHIP_CODES = codesOf(RELATIONSHIPS);

export const PartyInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  companyProfileId: z.string().max(80).nullable().optional(),
  roles: z.array(z.string().max(60)).max(14).default([]),
  customRoles: z.array(z.string().trim().min(2).max(80)).max(5).default([]),
  relationship: z.string().max(60).nullable().optional(),
  customRelationship: z.string().trim().max(120).nullable().optional(),
  relationshipStatus: z.enum(['unconfirmed', 'stated', 'evidenced']).optional(),
  evidenceNote: z.string().max(2000).default(''),
  credentialBasis: z.string().max(2000).default(''),
  responsibilities: z.string().max(4000).default(''),
});
export type PartyInput = z.infer<typeof PartyInputSchema>;

export type PartyCheck = { ok: true } | { ok: false; error: string; code: string };

/**
 * Party rules: roles and relationships come from their lists (or a custom entry); a company
 * profile must be one of this workspace's; "evidenced" needs the evidence written down. Related-party
 * status is never set by the system: a person states it.
 */
export async function checkPartyInput(db: DatabaseAdapter, tenantId: string, input: PartyInput): Promise<PartyCheck> {
  const badRole = input.roles.find((r) => !ROLE_CODES.has(r));
  if (badRole) return { ok: false, code: 'unknown_role', error: `Unknown role: ${badRole}` };
  if (input.relationship && input.relationship !== 'custom' && !RELATIONSHIP_CODES.has(input.relationship)) {
    return { ok: false, code: 'unknown_relationship', error: `Unknown relationship: ${input.relationship}` };
  }
  if (input.relationship === 'custom' && !input.customRelationship) {
    return { ok: false, code: 'custom_relationship_missing', error: 'Describe the relationship.' };
  }
  if (input.relationshipStatus === 'evidenced' && !input.evidenceNote.trim()) {
    return { ok: false, code: 'evidence_missing', error: 'Say what shows the relationship (for example the CR extract or the JV agreement).' };
  }
  if (input.companyProfileId) {
    const profile = await db.queryOne<{ id: string }>(`SELECT id FROM company_profiles WHERE id = ? AND tenant_id = ?`, [
      input.companyProfileId,
      tenantId,
    ]);
    if (!profile) return { ok: false, code: 'unknown_company_profile', error: 'That company profile is not in this workspace.' };
  }
  return { ok: true };
}

/** A related party is "unconfirmed" unless the person says otherwise in the same request. */
export function initialRelationshipStatus(input: PartyInput): 'unconfirmed' | 'stated' | 'evidenced' {
  if (input.relationshipStatus) return input.relationshipStatus;
  if (input.relationship && RELATED_PARTY_RELATIONSHIPS.has(input.relationship)) return 'unconfirmed';
  return input.relationship ? 'stated' : 'unconfirmed';
}
