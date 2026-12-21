import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { NextRequest } from 'next/server';
import crypto from 'node:crypto';
import { Client } from 'pg';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { PostgresAdapter } from '@/server/db/postgres';
import { SqliteAdapter } from '@/server/db/sqlite';
import { setDbForTests } from '@/server/db';
import { seedDemoDataIfEmpty, DEMO_PASSWORD } from '@/server/db/seed';
import { resetRateLimitsForTests } from '@/server/security/rate-limit';
import { signSessionToken } from '@/server/security/crypto';
import { SESSION_COOKIE_NAME } from '@/server/auth/session';

/**
 * Builds an isolated database + storage root for one test file.
 *
 * Default: a throwaway SQLite file. With TEST_DATABASE_URL set (a PostgreSQL superuser URL) each
 * call creates a fresh PostgreSQL database instead, migrates and seeds it as the schema owner,
 * and wires the application to the restricted `bidforge_app` role so Row-Level Security is
 * really enforced. `db` (returned to the test for setup/assertions) is the owner connection.
 */
export async function setupIsolatedTestEnv(): Promise<{
  db: DatabaseAdapter;
  cleanup: () => Promise<void>;
}> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bidforge-test-'));
  const storageDir = path.join(tmpDir, 'storage');

  (process.env as Record<string, string | undefined>).NODE_ENV = 'test';
  process.env.STORAGE_ROOT = storageDir;
  process.env.ENABLE_DEMO_MODE = 'true';
  process.env.APP_BASE_URL = 'http://localhost:3000';
  delete process.env.AI_PROVIDER;
  delete process.env.AI_ENDPOINT_URL;
  delete process.env.AI_API_KEY;
  delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
  resetRateLimitsForTests();

  const adminUrl = process.env.TEST_DATABASE_URL;
  if (adminUrl) {
    const dbName = `bf_test_${crypto.randomBytes(6).toString('hex')}`;
    const appPassword = 'test-app-role-password';
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
          CREATE ROLE bidforge_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${appPassword}';
        END IF;
      END $$;`);
    await admin.query(`CREATE DATABASE ${dbName}`);

    const ownerUrl = new URL(adminUrl);
    ownerUrl.pathname = `/${dbName}`;
    const appUrl = new URL(ownerUrl.toString());
    appUrl.username = 'bidforge_app';
    appUrl.password = appPassword;

    process.env.DB_DIALECT = 'postgres';
    // Mirrors production: the web process uses the restricted role and never runs DDL.
    process.env.DB_AUTO_MIGRATE = 'false';
    process.env.DATABASE_URL = appUrl.toString();

    const owner = new PostgresAdapter(ownerUrl.toString());
    await owner.runMigrations();
    await seedDemoDataIfEmpty(owner);
    await setDbForTests(new PostgresAdapter(appUrl.toString()));

    return {
      db: owner,
      cleanup: async () => {
        await setDbForTests(undefined);
        await owner.close();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      },
    };
  }

  const dbFile = path.join(tmpDir, 'test.sqlite');
  process.env.DB_DIALECT = 'sqlite';
  delete process.env.DB_AUTO_MIGRATE;
  process.env.DATABASE_URL = dbFile;

  const db = new SqliteAdapter(dbFile);
  await db.runMigrations();
  await seedDemoDataIfEmpty(db);
  await setDbForTests(db);

  return {
    db,
    cleanup: async () => {
      await setDbForTests(undefined);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

export function buildAuthedRequest(params: {
  url: string;
  method?: string;
  userId: string;
  tenantId: string;
  sessionVersion?: number;
  body?: unknown;
  formData?: FormData;
  origin?: string;
}): NextRequest {
  // Seeded and freshly created users start at session_version 1.
  const token = signSessionToken({ userId: params.userId, tenantId: params.tenantId, sv: params.sessionVersion ?? 1 });
  const headers = new Headers();
  headers.set('cookie', `${SESSION_COOKIE_NAME}=${token}`);
  if (params.origin) {
    headers.set('origin', params.origin);
  }

  if (params.formData) {
    return new NextRequest(params.url, {
      method: params.method ?? 'POST',
      headers,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      body: params.formData as any,
    });
  }

  if (params.body !== undefined) {
    headers.set('content-type', 'application/json');
    return new NextRequest(params.url, {
      method: params.method ?? 'POST',
      headers,
      body: JSON.stringify(params.body),
    });
  }

  return new NextRequest(params.url, {
    method: params.method ?? 'GET',
    headers,
  });
}

/**
 * Plays the human reviewer: rewrites every current draft section that still carries
 * [NEEDS CONFIRMATION] markers (through the real section-edit API), so final export is no longer
 * blocked by the grounding guardrail.
 */
export async function confirmAllDraftMarkers(
  db: DatabaseAdapter,
  bidId: string,
  userId = 'usr_owner_a',
  tenantId = 'ten_demo_riyadh'
): Promise<number> {
  const { PATCH: editSection } = await import('@/app/api/bids/[id]/sections/[sectionId]/route');
  const rows = await db.query<{ id: string; content: string }>(
    `SELECT ds.id, dv.content
     FROM draft_sections ds
     JOIN draft_versions dv ON dv.id = ds.current_version_id
     WHERE ds.tenant_id = ? AND ds.bid_id = ? AND dv.needs_confirmation_count > 0`,
    [tenantId, bidId]
  );
  for (const row of rows) {
    const res = await editSection(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${bidId}/sections/${row.id}`,
        method: 'PATCH',
        userId,
        tenantId,
        body: { content: row.content.replaceAll('[NEEDS CONFIRMATION]', '(confirmed by reviewer)') },
      }),
      { params: Promise.resolve({ id: bidId, sectionId: row.id }) }
    );
    if (res.status !== 200) throw new Error(`Section edit failed with ${res.status}`);
  }
  return rows.length;
}

export { DEMO_PASSWORD };

/**
 * Runs the Master Bid Controller's review, which the final export gate requires on the current
 * content (owner's decision, 2026-12-21). Returns the open critical topics so a test can say why an
 * export would still be held.
 */
export async function runAgentReview(
  db: DatabaseAdapter,
  bidId: string,
  options: { tenantId?: string; actorId?: string; overrideReason?: string } = {}
) {
  const tenantId = options.tenantId ?? 'ten_demo_riyadh';
  const actorId = options.actorId ?? 'usr_owner_a';
  const { runCollaborationReview, openCriticalTopics, recordUserAction } = await import('@/server/services/collaboration');
  await runCollaborationReview({ db, tenantId, bidId, actorId });
  if (options.overrideReason) {
    // The bid owner decides each open critical topic, as a person would in the workspace.
    const open = await db.query<{ id: string; severity: string; status: string }>(
      `SELECT id, severity, status FROM bid_collab_topics WHERE tenant_id = ? AND bid_id = ? AND severity = 'critical' AND status NOT IN ('agreed', 'approved')`,
      [tenantId, bidId]
    );
    for (const t of open) {
      await recordUserAction({ db, tenantId, bidId, topicId: t.id, userId: actorId, input: { action: 'override', reason: options.overrideReason } });
    }
  }
  return openCriticalTopics(db, tenantId, bidId);
}
