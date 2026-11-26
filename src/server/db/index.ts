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
      await db.runMigrations();
      const cfg = getConfig();
      if (cfg.enableDemoMode) {
        const { seedDemoDataIfEmpty } = await import('./seed');
        await seedDemoDataIfEmpty(db);
      }
    })();
  }
  await globalForDb.__bidforgeInitPromise;
  return db;
}

export async function setDbForTests(adapter: DatabaseAdapter | undefined): Promise<void> {
  if (globalForDb.__bidforgeDb && globalForDb.__bidforgeDb !== adapter) {
    await globalForDb.__bidforgeDb.close();
  }
  globalForDb.__bidforgeDb = adapter;
  globalForDb.__bidforgeInitPromise = undefined;
}
