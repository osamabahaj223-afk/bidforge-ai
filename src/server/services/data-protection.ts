import type { DatabaseAdapter } from '../db/adapter';
import { getConfig } from '../config';
import { AI_PROVIDER_PRESETS, type AiKeyProvider } from '@/lib/ai/providers';
import { recordAuditEvent } from './audit';
export { BREACH_NOTICE_HOURS, DSR_REPLY_DAYS, breachNoticeDueAt, dsrDueAt, recordDeadline, type DeadlineInfo } from '@/lib/privacy/deadlines';

/**
 * Workspace controls for personal data under Saudi rules (PDPL and its regulations), as far as software
 * can carry them: where data may be processed, the notice an admin confirms before tender text goes to an
 * AI provider outside the Kingdom, the contact for privacy questions, and the reply and notification dates
 * that requests and breaches are tracked against.
 *
 * Nothing here establishes compliance. The periods below are the ones published at the time of writing
 * (requests: 30 days, extendable by 30; breach notice to SDAIA: 72 hours) and Require Authorized Review.
 * See docs/saudi-legal-register.md for the sources.
 */

/** Change this when the wording of the external AI notice changes; admins then confirm it again. */
export const EXTERNAL_AI_NOTICE_VERSION = '2026-12-29';

export const EXTERNAL_AI_NOTICE_POINTS = [
  'The AI providers you can add here (OpenAI, Anthropic Claude and Google Gemini) process requests on servers outside Saudi Arabia, for example in the United States.',
  'For each AI step, BidForge sends the tender text that step needs: requirement wording, your answers, matching approved library text, the bid title and the customer name. Tender files can contain personal data, such as names and CVs.',
  'Prices, rates, margins, supplier costs, user accounts and passwords are never sent.',
  'Under the Saudi Personal Data Protection Law, sending personal data outside the Kingdom needs a lawful basis, such as standard contractual clauses with the provider, and in some cases a risk assessment. Your company is responsible for that.',
  'Keep tender files that the customer classifies as government or confidential data inside the Kingdom: choose "Saudi Arabia only" below.',
] as const;

export type DataLocation = 'consent_required' | 'ksa_only';
export const DATA_LOCATIONS: readonly DataLocation[] = ['consent_required', 'ksa_only'];

export interface PrivacySettings {
  dataLocation: DataLocation;
  controllerName: string;
  privacyContactEmail: string;
  dpoName: string;
  dpoEmail: string;
  externalAi: {
    /** The notice version the admin confirmed, or null when nobody has confirmed one yet. */
    noticeVersion: string | null;
    confirmedBy: string | null;
    confirmedAt: string | null;
    /** True when the confirmed notice is the current one. */
    current: boolean;
  };
  updatedAt: string | null;
}

interface PrivacyRow {
  data_location: string;
  controller_name: string;
  privacy_contact_email: string;
  dpo_name: string;
  dpo_email: string;
  external_ai_notice_version: string | null;
  external_ai_ack_by: string | null;
  external_ai_ack_at: string | null;
  updated_at: string | null;
}

export async function getPrivacySettings(db: DatabaseAdapter, tenantId: string): Promise<PrivacySettings> {
  const row = await db.queryOne<PrivacyRow>(`SELECT * FROM privacy_settings WHERE tenant_id = ?`, [tenantId]);
  const version = row?.external_ai_notice_version ?? null;
  return {
    dataLocation: row?.data_location === 'ksa_only' ? 'ksa_only' : 'consent_required',
    controllerName: row?.controller_name ?? '',
    privacyContactEmail: row?.privacy_contact_email ?? '',
    dpoName: row?.dpo_name ?? '',
    dpoEmail: row?.dpo_email ?? '',
    externalAi: {
      noticeVersion: version,
      confirmedBy: row?.external_ai_ack_by ?? null,
      confirmedAt: row?.external_ai_ack_at ? String(row.external_ai_ack_at) : null,
      current: version === EXTERNAL_AI_NOTICE_VERSION,
    },
    updatedAt: row?.updated_at ? String(row.updated_at) : null,
  };
}

async function ensureRow(db: DatabaseAdapter, tenantId: string, userId: string | null, now: string): Promise<void> {
  const existing = await db.queryOne<{ tenant_id: string }>(`SELECT tenant_id FROM privacy_settings WHERE tenant_id = ?`, [tenantId]);
  if (!existing) {
    await db.execute(`INSERT INTO privacy_settings (tenant_id, updated_by, updated_at) VALUES (?, ?, ?)`, [tenantId, userId, now]);
  }
}

/**
 * Why tender text may not go to an AI provider outside the Kingdom for this workspace, or null when it may.
 * The admin's own switch (provider_configs.allow_external_inference) is checked separately.
 */
export function externalTransferBlock(settings: PrivacySettings): string | null {
  if (settings.dataLocation === 'ksa_only') {
    return 'This workspace keeps its data in Saudi Arabia only, so external AI providers are not used';
  }
  if (!settings.externalAi.current) {
    return 'An admin needs to confirm the notice about sending data outside Saudi Arabia before external AI is used';
  }
  return null;
}

/**
 * Records that an admin turned external AI on while the notice was shown to them. Called whenever the
 * workspace switch is turned on, so the switch and the confirmation cannot drift apart.
 */
export async function confirmExternalAiNotice(db: DatabaseAdapter, tenantId: string, userId: string): Promise<void> {
  const now = new Date().toISOString();
  await ensureRow(db, tenantId, userId, now);
  await db.execute(
    `UPDATE privacy_settings SET external_ai_notice_version = ?, external_ai_ack_by = ?, external_ai_ack_at = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ?`,
    [EXTERNAL_AI_NOTICE_VERSION, userId, now, userId, now, tenantId]
  );
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'privacy.external_ai_notice_confirmed',
    resourceType: 'tenant',
    resourceId: tenantId,
    metadata: { noticeVersion: EXTERNAL_AI_NOTICE_VERSION },
  });
}

/** Turns a ksa_only refusal into the error the screens show when an admin tries to switch external AI on. */
export async function refuseExternalAiIfKsaOnly(db: DatabaseAdapter, tenantId: string): Promise<string | null> {
  const s = await getPrivacySettings(db, tenantId);
  return s.dataLocation === 'ksa_only'
    ? 'This workspace keeps its data in Saudi Arabia only. Change Data location in Administration before allowing external AI.'
    : null;
}

export interface PrivacySettingsInput {
  dataLocation?: DataLocation;
  controllerName?: string;
  privacyContactEmail?: string;
  dpoName?: string;
  dpoEmail?: string;
}

export async function savePrivacySettings(
  db: DatabaseAdapter,
  tenantId: string,
  userId: string,
  input: PrivacySettingsInput
): Promise<PrivacySettings> {
  const now = new Date().toISOString();
  await ensureRow(db, tenantId, userId, now);
  const before = await getPrivacySettings(db, tenantId);
  const next = {
    dataLocation: input.dataLocation ?? before.dataLocation,
    controllerName: input.controllerName ?? before.controllerName,
    privacyContactEmail: input.privacyContactEmail ?? before.privacyContactEmail,
    dpoName: input.dpoName ?? before.dpoName,
    dpoEmail: input.dpoEmail ?? before.dpoEmail,
  };
  await db.execute(
    `UPDATE privacy_settings SET data_location = ?, controller_name = ?, privacy_contact_email = ?, dpo_name = ?, dpo_email = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ?`,
    [next.dataLocation, next.controllerName, next.privacyContactEmail, next.dpoName, next.dpoEmail, userId, now, tenantId]
  );
  if (next.dataLocation === 'ksa_only' && before.dataLocation !== 'ksa_only') {
    // Saudi Arabia only also turns the workspace's external AI switch off, so the screens tell the truth.
    await db.execute(`UPDATE provider_configs SET allow_external_inference = ?, updated_at = ? WHERE tenant_id = ?`, [0, now, tenantId]);
  }
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'privacy.settings_updated',
    resourceType: 'tenant',
    resourceId: tenantId,
    metadata: {
      dataLocation: next.dataLocation,
      changedDataLocation: next.dataLocation !== before.dataLocation,
      contactSet: Boolean(next.privacyContactEmail),
      dpoSet: Boolean(next.dpoName || next.dpoEmail),
    },
  });
  return getPrivacySettings(db, tenantId);
}

// ---------------------------------------------------------------------------------------------------------
// Record of processing activities

/**
 * A first draft of the workspace's record of processing (Implementing Regulation, Article 33 at the time
 * of writing), built from what the app knows. Values the app cannot know are left as owner placeholders.
 */
export async function buildProcessingRecord(db: DatabaseAdapter, tenantId: string) {
  const [tenant, settings, retention, provider, keys, counts] = await Promise.all([
    db.queryOne<{ name: string }>(`SELECT name FROM tenants WHERE id = ?`, [tenantId]),
    getPrivacySettings(db, tenantId),
    db.queryOne<{ source_days: number; derived_days: number; export_days: number; legal_hold: number | boolean }>(
      `SELECT source_days, derived_days, export_days, legal_hold FROM retention_policies WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [tenantId]
    ),
    db.queryOne<{ allow_external_inference: number | boolean; data_region: string }>(
      `SELECT allow_external_inference, data_region FROM provider_configs WHERE tenant_id = ?`,
      [tenantId]
    ),
    db.query<{ provider: string }>(`SELECT DISTINCT provider FROM ai_provider_keys WHERE tenant_id = ?`, [tenantId]),
    db.queryOne<{ users: number }>(`SELECT COUNT(*) AS users FROM memberships WHERE tenant_id = ?`, [tenantId]),
  ]);
  const cfg = getConfig();
  const placeholder = (what: string) => `[OWNER TO PROVIDE: ${what}]`;
  const externalOn =
    cfg.aiAllowExternalInference && Boolean(provider?.allow_external_inference) && externalTransferBlock(settings) === null;

  return {
    generatedAt: new Date().toISOString(),
    status: 'Draft built by BidForge AI. Requires Authorized Review before use; it is not a legal document.',
    controller: {
      name: settings.controllerName || tenant?.name || placeholder('company legal name'),
      privacyContact: settings.privacyContactEmail || placeholder('privacy contact email'),
      dataProtectionOfficer: settings.dpoName || settings.dpoEmail ? `${settings.dpoName} ${settings.dpoEmail}`.trim() : placeholder('DPO, if one is required'),
    },
    activities: [
      {
        purpose: 'Preparing tender and bid documents for the company',
        dataSubjects: ['Company staff who use BidForge', 'People named in tender files, CVs and company documents'],
        personalData: ['Names, work emails and roles of users', 'Names, roles, qualifications and CVs that appear inside uploaded files'],
        sensitiveData: 'Not collected on purpose. Uploaded files may contain it; the company decides what to upload.',
        legalBasis: placeholder('legal basis chosen by counsel (for example contract or legitimate interest)'),
        retention: retention
          ? `Source files ${retention.source_days} days after being replaced, derived data ${retention.derived_days} days (setting stored, not yet enforced), exports ${retention.export_days} days${Boolean(retention.legal_hold) ? '; legal hold is on' : ''}`
          : placeholder('retention periods'),
      },
      {
        purpose: 'Running user accounts and keeping a security audit trail',
        dataSubjects: ['Company staff who use BidForge'],
        personalData: ['Name, work email, role, password hash, sign-in and MFA state, actions taken in the app'],
        sensitiveData: 'None',
        legalBasis: placeholder('legal basis chosen by counsel'),
        retention: 'Accounts until deleted or erased on request; audit records are kept and do not contain document text',
        users: Number(counts?.users ?? 0),
      },
    ],
    recipients: [
      ...(externalOn
        ? [
            {
              recipient: `External AI providers (${keys.map((k) => AI_PROVIDER_PRESETS[k.provider as AiKeyProvider]?.label ?? k.provider).join(', ') || 'deployment provider'})`,
              location: 'Outside Saudi Arabia',
              safeguard: placeholder('transfer basis, such as SDAIA standard contractual clauses, and any risk assessment'),
            },
          ]
        : []),
      { recipient: 'Hosting provider', location: placeholder('hosting provider and region'), safeguard: placeholder('contract and safeguards') },
    ],
    transfersOutsideKingdom: settings.dataLocation === 'ksa_only' ? 'None allowed by the workspace setting' : externalOn ? 'Yes, to the AI providers above' : 'None at present',
    externalAiNotice: settings.externalAi,
    securityMeasures: [
      'Role-based access enforced on the server',
      'Separation between companies (row-level security on PostgreSQL)',
      'Hash-chained audit trail',
      'Multi-factor sign-in and password policy',
      'Upload checks and optional ClamAV virus scanning',
      'Encryption of stored AI keys and MFA secrets',
      placeholder('disk and database encryption, backups and TLS at the hosting provider'),
    ],
  };
}
