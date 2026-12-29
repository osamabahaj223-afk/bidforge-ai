import { getConfig } from '../config';
import type { DatabaseAdapter } from './adapter';
import { PostgresAdapter } from './postgres';
import { SqliteAdapter } from './sqlite';

const globalForDb = globalThis as unknown as {
  __bidforgeDb?: DatabaseAdapter;
  __bidforgeInitPromise?: Promise<void>;
};

export function createAdapterFromConfig(): DatabaseAdapter {
  const cfg = getConfig();
  if (cfg.dbDialect === 'postgres') {
    return new PostgresAdapter(cfg.databaseUrl);
  }
  return new SqliteAdapter(cfg.databaseUrl);
}

export function getDb(): DatabaseAdapter {
  if (!globalForDb.__bidforgeDb) {
    globalForDb.__bidforgeDb = createAdapterFromConfig();
  }
  return globalForDb.__bidforgeDb;
}

export async function ensureDbReady(): Promise<DatabaseAdapter> {
  const db = getDb();
  if (!globalForDb.__bidforgeInitPromise) {
    globalForDb.__bidforgeInitPromise = (async () => {
      const cfg = getConfig();
      if (!cfg.dbAutoMigrate) {
        // A separate migration job (schema-owner role) owns DDL and seeding. The web process runs
        // as the restricted runtime role and only confirms the schema is current.
        if (db instanceof PostgresAdapter) {
          const pending = await db.pendingMigrations();
          if (pending.length > 0) {
            throw new Error(`Database schema is not up to date (pending: ${pending.join(', ')}). Run the migration job first.`);
          }
          // Refuse to serve requests on a connection that Row-Level Security would not apply to.
          // No switch turns this off: the migration job, which needs the owner role, auto-migrates instead.
          const { inspectRuntimeRole } = await import('./role-guard');
          const report = await inspectRuntimeRole(db);
          if (report && report.problems.length > 0) {
            throw new Error(`Unsafe database role for the web process. ${report.problems.join(' ')}`);
          }
        }
        return;
      }
      await db.runMigrations();
      // Seeds and AI keys stored under an old or published secret are sealed again under this install's.
      const { resealStoredSecrets } = await import('../security/reseal');
      const resealed = await resealStoredSecrets(db);
      if (resealed.mfaSecrets + resealed.aiKeys + resealed.unreadable > 0) {
        const { logEvent } = await import('../logger');
        logEvent(resealed.unreadable > 0 ? 'warn' : 'info', 'secrets.resealed', { ...resealed });
      }
      if (cfg.enableDemoMode) {
        const { ensureDemoPipelineRun, seedDemoDataIfEmpty } = await import('./seed');
        await seedDemoDataIfEmpty(db);
        // Automated tests start from the plain seed, so each can run the pipeline from the beginning.
        if (cfg.nodeEnv !== 'test') await ensureDemoPipelineRun(db);
      }
    })().catch((err) => {
      // Do not cache a failed initialisation: the next request retries.
      globalForDb.__bidforgeInitPromise = undefined;
      throw err;
    });
  }
  await globalForDb.__bidforgeInitPromise;
  return db;
}

/**
 * Tenant-scoped database handle. All request-handling code must go through this so that
 * PostgreSQL Row-Level Security is enforced in addition to the explicit tenant_id filters.
 */
export async function tenantDb(tenantId: string): Promise<DatabaseAdapter> {
  const db = await ensureDbReady();
  return db.forTenant(tenantId);
}

export async function setDbForTests(adapter: DatabaseAdapter | undefined): Promise<void> {
  if (globalForDb.__bidforgeDb && globalForDb.__bidforgeDb !== adapter) {
    await globalForDb.__bidforgeDb.close();
  }
  globalForDb.__bidforgeDb = adapter;
  globalForDb.__bidforgeInitPromise = undefined;
}
