import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { NextRequest } from 'next/server';
import { SqliteAdapter } from '@/server/db/sqlite';
import { setDbForTests } from '@/server/db';
import { seedDemoDataIfEmpty, DEMO_PASSWORD } from '@/server/db/seed';
import { resetRateLimitsForTests } from '@/server/security/rate-limit';
import { signSessionToken } from '@/server/security/crypto';
import { SESSION_COOKIE_NAME } from '@/server/auth/session';

export async function setupIsolatedTestEnv(): Promise<{
  db: SqliteAdapter;
  cleanup: () => Promise<void>;
}> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bidforge-test-'));
  const dbFile = path.join(tmpDir, 'test.sqlite');
  const storageDir = path.join(tmpDir, 'storage');

  (process.env as Record<string, string | undefined>).NODE_ENV = 'test';
  process.env.DB_DIALECT = 'sqlite';
  process.env.DATABASE_URL = dbFile;
  process.env.STORAGE_ROOT = storageDir;
  process.env.ENABLE_DEMO_MODE = 'true';
  process.env.APP_BASE_URL = 'http://localhost:3000';

  resetRateLimitsForTests();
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
  body?: unknown;
  formData?: FormData;
  origin?: string;
}): NextRequest {
  const token = signSessionToken({ userId: params.userId, tenantId: params.tenantId });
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

export { DEMO_PASSWORD };
