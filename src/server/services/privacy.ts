import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from '../config';
import type { DatabaseAdapter } from '../db/adapter';
import { hashPassword } from '../security/crypto';
import { recordAuditEvent } from './audit';

/**
 * Data-subject request fulfilment and retention enforcement.
 *
 * Scope, stated plainly: a "data subject" here is a person with a user account in the tenant.
 * Personal data that appears INSIDE uploaded tender documents or knowledge assets is not indexed
 * per person; it is removed by deleting those files/assets or by the retention purge below.
 * Nothing in this module is legal advice; request handling must follow the tenant's own
 * authorised privacy process.
 */

export interface SubjectAccount {
  id: string;
  email: string;
  name: string;
  is_active: number | boolean;
  created_at: string;
  role: string;
}

export async function findSubjectAccount(
  root: DatabaseAdapter,
  tenantId: string,
  subjectRef: string
): Promise<SubjectAccount | null> {
  const ref = subjectRef.trim().toLowerCase();
  return root.queryOne<SubjectAccount>(
    `SELECT u.id, u.email, u.name, u.is_active, u.created_at, m.role
     FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE m.tenant_id = ? AND (LOWER(u.email) = ? OR u.id = ?)`,
    [tenantId, ref, subjectRef.trim()]
  );
}

/** Everything the system holds about one account holder, as a portable JSON document. */
export async function exportSubjectData(db: DatabaseAdapter, tenantId: string, subject: SubjectAccount) {
  const [ownedBids, approvals, activity] = await Promise.all([
    db.query(`SELECT id, title, opportunity_code, created_at FROM bids WHERE tenant_id = ? AND owner_id = ?`, [
      tenantId,
      subject.id,
    ]),
    db.query(
      `SELECT id, bid_id, document_type, stage, decision, reason, decided_at
       FROM approvals WHERE tenant_id = ? AND reviewer_id = ? ORDER BY decided_at DESC`,
      [tenantId, subject.id]
    ),
    db.query(
      `SELECT event_type, resource_type, resource_id, created_at
       FROM audit_events WHERE tenant_id = ? AND actor_id = ? ORDER BY created_at DESC LIMIT 2000`,
      [tenantId, subject.id]
    ),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    scope:
      'Account-holder data held by this workspace. Personal data inside uploaded documents is not indexed per person and is not included.',
    account: {
      id: subject.id,
      email: subject.email,
      name: subject.name,
      role: subject.role,
      isActive: Boolean(subject.is_active),
      createdAt: subject.created_at,
    },
    ownedBids,
    approvals,
    activity,
  };
}

/**
 * Erases an account holder by irreversible pseudonymisation: identifying fields are replaced,
 * the password is destroyed and all sessions are revoked. Rows that other records and the
 * tamper-evident audit chain refer to are kept, but they no longer identify the person.
 *
 * The user account is shared by every workspace the person belongs to. An account that also belongs
 * elsewhere is left untouched and reported as 'shared', so one workspace's admin cannot erase it for
 * the others (the same rule as for sign-in status and passwords in user management).
 */
export async function eraseSubjectAccount(
  root: DatabaseAdapter,
  tenantId: string,
  subject: SubjectAccount
): Promise<'erased' | 'shared'> {
  return root.transaction(async (tx) => {
    // The row lock also holds back a membership being added in another workspace at the same moment.
    if (tx.dialect === 'postgres') await tx.query(`SELECT id FROM users WHERE id = ? FOR UPDATE`, [subject.id]);
    const elsewhere = await tx.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM memberships WHERE user_id = ? AND tenant_id <> ?`,
      [subject.id, tenantId]
    );
    if (Number(elsewhere?.count ?? 0) > 0) return 'shared';
    await pseudonymise(tx, subject.id);
    return 'erased';
  });
}

async function pseudonymise(db: DatabaseAdapter, userId: string): Promise<void> {
  const tombstone = crypto.randomBytes(8).toString('hex');
  await db.execute(
    `UPDATE users
     SET email = ?, name = ?, password_hash = ?, is_active = FALSE, mfa_enabled = FALSE,
         mfa_secret_enc = NULL, mfa_pending_secret_enc = NULL, mfa_recovery_hashes_json = NULL,
         failed_login_count = 0, locked_until = NULL, session_version = session_version + 1
     WHERE id = ?`,
    [
      `erased-${tombstone}@erased.invalid`,
      'Erased user',
      hashPassword(crypto.randomBytes(32).toString('hex')),
      userId,
    ]
  );
}

function removeStoredFile(storageKey: string): boolean {
  const root = getConfig().storageRoot;
  const full = path.resolve(root, storageKey);
  // Never follow a stored key outside the private storage root.
  if (!full.startsWith(path.resolve(root) + path.sep)) return false;
  try {
    fs.rmSync(full, { force: true });
    return true;
  } catch {
    return false;
  }
}

export interface RetentionPurgeResult {
  tenantId: string;
  skippedLegalHold: boolean;
  exportsPurged: number;
  supersededSourcesPurged: number;
}

/**
 * Enforces the configured retention periods. Deliberately conservative: it removes generated
 * exports past `export_days` and the stored bytes/extracted text of SUPERSEDED source-file
 * versions past `source_days`. Current source files of a bid are never removed automatically,
 * and nothing is touched while a legal hold is active.
 */
export async function purgeExpiredData(
  root: DatabaseAdapter,
  options: { dryRun: boolean; now?: Date } = { dryRun: true }
): Promise<RetentionPurgeResult[]> {
  const now = options.now ?? new Date();
  const tenants = await root.query<{ id: string }>(`SELECT id FROM tenants`);
  const results: RetentionPurgeResult[] = [];

  for (const tenant of tenants) {
    const db = root.forTenant(tenant.id);
    const policy = await db.queryOne<{ source_days: number; export_days: number; legal_hold: number | boolean }>(
      `SELECT source_days, export_days, legal_hold FROM retention_policies WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [tenant.id]
    );
    if (!policy) continue;
    if (Boolean(policy.legal_hold)) {
      results.push({ tenantId: tenant.id, skippedLegalHold: true, exportsPurged: 0, supersededSourcesPurged: 0 });
      continue;
    }

    const exportCutoff = new Date(now.getTime() - Number(policy.export_days) * 86_400_000).toISOString();
    const sourceCutoff = new Date(now.getTime() - Number(policy.source_days) * 86_400_000).toISOString();

    const expiredExports = await db.query<{ id: string; storage_key: string }>(
      `SELECT id, storage_key FROM export_artifacts WHERE tenant_id = ? AND created_at < ?`,
      [tenant.id, exportCutoff]
    );
    const expiredSources = await db.query<{ id: string; storage_key: string }>(
      `SELECT id, storage_key FROM source_files
       WHERE tenant_id = ? AND superseded_by IS NOT NULL AND created_at < ? AND parse_status <> 'purged'`,
      [tenant.id, sourceCutoff]
    );

    if (!options.dryRun) {
      for (const exp of expiredExports) {
        removeStoredFile(exp.storage_key);
        await db.execute(`DELETE FROM export_artifacts WHERE id = ? AND tenant_id = ?`, [exp.id, tenant.id]);
      }
      for (const src of expiredSources) {
        removeStoredFile(src.storage_key);
        await db.execute(
          `UPDATE source_files SET parse_status = 'purged', extracted_pages_json = NULL WHERE id = ? AND tenant_id = ?`,
          [src.id, tenant.id]
        );
      }
      if (expiredExports.length > 0 || expiredSources.length > 0) {
        await recordAuditEvent(db, {
          tenantId: tenant.id,
          actorId: null,
          eventType: 'retention.purged',
          resourceType: 'tenant',
          resourceId: tenant.id,
          metadata: {
            exportsPurged: expiredExports.length,
            supersededSourcesPurged: expiredSources.length,
            exportCutoff,
            sourceCutoff,
          },
        });
      }
    }

    results.push({
      tenantId: tenant.id,
      skippedLegalHold: false,
      exportsPurged: expiredExports.length,
      supersededSourcesPurged: expiredSources.length,
    });
  }

  return results;
}
