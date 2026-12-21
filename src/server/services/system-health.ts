import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getConfig } from '../config';
import { ensureDbReady } from '../db';
import type { DatabaseAdapter } from '../db/adapter';
import { PostgresAdapter } from '../db/postgres';
import { inspectRuntimeRole } from '../db/role-guard';
import { verifyAuditChain } from './audit';
import { clamdStatus } from '../security/antivirus';

export type HealthStatus = 'ok' | 'warning' | 'error';

export interface HealthCheck {
  key: 'database' | 'migrations' | 'database_role' | 'storage' | 'audit_chain' | 'malware_scanning' | 'ai_provider' | 'demo_mode';
  status: HealthStatus;
  /** Plain English for the administrator; never a secret, URL or password. */
  detail: string;
}

export interface SystemHealth {
  status: HealthStatus;
  checkedAt: string;
  checks: HealthCheck[];
}

/**
 * What an administrator needs to see before relying on the system: the database and its schema, the
 * role the web process uses, file storage, the tenant's audit chain, and what file scanning and AI are
 * actually doing. Reads only, except one temporary file to prove storage is writable.
 */
export async function buildSystemHealth(tenantDbHandle: DatabaseAdapter, tenantId: string): Promise<SystemHealth> {
  const cfg = getConfig();
  const checks: HealthCheck[] = [];

  let root: DatabaseAdapter | null = null;
  try {
    root = await ensureDbReady();
    await root.queryOne(`SELECT 1 AS ok`);
    checks.push({ key: 'database', status: 'ok', detail: `Connected (${root.dialect === 'postgres' ? 'PostgreSQL' : 'SQLite'}).` });
  } catch {
    checks.push({ key: 'database', status: 'error', detail: 'The database cannot be reached or its schema is not ready.' });
  }

  if (root instanceof PostgresAdapter) {
    const pending = await root.pendingMigrations();
    checks.push(
      pending.length
        ? { key: 'migrations', status: 'error', detail: `${pending.length} migration(s) not applied: ${pending.join(', ')}.` }
        : { key: 'migrations', status: 'ok', detail: 'Every migration is applied.' }
    );
    const role = await inspectRuntimeRole(root);
    checks.push(
      role && role.problems.length
        ? { key: 'database_role', status: 'error', detail: role.problems.join(' ') }
        : { key: 'database_role', status: 'ok', detail: `The web process connects as "${role?.role ?? 'unknown'}", and Row-Level Security applies to it.` }
    );
  } else if (root) {
    checks.push({ key: 'migrations', status: 'ok', detail: 'SQLite applies migrations when it opens.' });
    checks.push({
      key: 'database_role',
      status: cfg.nodeEnv === 'production' ? 'warning' : 'ok',
      detail: 'SQLite has no Row-Level Security. Use PostgreSQL with the restricted runtime role in production.',
    });
  }

  try {
    fs.mkdirSync(cfg.storageRoot, { recursive: true });
    const probe = path.join(cfg.storageRoot, `.health-${crypto.randomBytes(6).toString('hex')}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    checks.push({ key: 'storage', status: 'ok', detail: 'File storage is writable.' });
  } catch {
    checks.push({ key: 'storage', status: 'error', detail: 'File storage is not writable. Uploads and exports will fail.' });
  }

  try {
    const chain = await verifyAuditChain(tenantDbHandle, tenantId);
    checks.push(
      chain.valid
        ? { key: 'audit_chain', status: 'ok', detail: `The audit log is intact (${chain.totalEvents} events).` }
        : { key: 'audit_chain', status: 'error', detail: `The audit log chain is broken at one event (${chain.reason ?? 'hash mismatch'}). Investigate before relying on it.` }
    );
  } catch {
    checks.push({ key: 'audit_chain', status: 'warning', detail: 'The audit log could not be checked.' });
  }

  // File scanning: say what actually runs, and whether ClamAV answers.
  if (cfg.malwareScanner === 'clamd') {
    const clam = await clamdStatus();
    if (!clam.reachable) {
      checks.push({ key: 'malware_scanning', status: 'error', detail: `ClamAV is switched on but does not answer (${clam.error ?? 'no reply'}). Uploads are refused until it does.` });
    } else {
      const age = clam.signatureDate ? Date.now() - Date.parse(clam.signatureDate) : NaN;
      const days = Number.isFinite(age) ? Math.floor(age / 86_400_000) : null;
      const stale = days !== null && days > 3;
      checks.push({
        key: 'malware_scanning',
        status: stale || days === null ? 'warning' : 'ok',
        detail: `${clam.engine ?? 'ClamAV'} scans every upload after the built-in rules. Signatures ${clam.signatureVersion ?? '?'} from ${clam.signatureDate ?? 'an unknown date'}${stale ? `, ${days} days old: check that freshclam can update them` : ''}.`,
      });
    }
  } else {
    checks.push({ key: 'malware_scanning', status: 'warning', detail: 'Uploads are checked by the built-in rules (file type, size, archive limits, active content) only. Set MALWARE_SCANNER=clamd to scan with ClamAV.' });
  }

  checks.push(
    cfg.aiProvider === 'demo_deterministic' && !cfg.aiApiKey
      ? { key: 'ai_provider', status: 'ok', detail: 'No AI provider is set for the server; agents run on the built-in rules unless a workspace key is saved.' }
      : { key: 'ai_provider', status: 'ok', detail: `AI provider type: ${cfg.aiProvider}. External calls ${cfg.aiAllowExternalInference ? 'are allowed' : 'are not allowed'}.` }
  );

  checks.push(
    cfg.enableDemoMode
      ? { key: 'demo_mode', status: cfg.nodeEnv === 'production' ? 'error' : 'warning', detail: 'Demo mode is on: demo workspaces with a published password exist. Turn it off in production.' }
      : { key: 'demo_mode', status: 'ok', detail: 'Demo mode is off.' }
  );

  const status: HealthStatus = checks.some((c) => c.status === 'error') ? 'error' : checks.some((c) => c.status === 'warning') ? 'warning' : 'ok';
  return { status, checkedAt: new Date().toISOString(), checks };
}
