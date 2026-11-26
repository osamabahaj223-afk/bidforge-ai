import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { DatabaseAdapter } from './adapter';

function normalizeParam(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') {
    return value;
  }
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

export class SqliteAdapter implements DatabaseAdapter {
  public readonly dialect = 'sqlite' as const;
  private db: DatabaseSync;
  private inTx = false;

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const rows = stmt.all(...normalized) as Array<Record<string, unknown>>;
    return rows.map((row) => ({ ...row })) as unknown as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const row = stmt.get(...normalized) as Record<string, unknown> | undefined;
    return (row ? ({ ...row } as unknown as T) : null);
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const stmt = this.db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const result = stmt.run(...normalized);
    return { changes: Number(result.changes ?? 0) };
  }

  async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
    if (this.inTx) {
      return fn(this);
    }
    this.inTx = true;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const res = await fn(this);
      this.db.exec('COMMIT;');
      return res;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    } finally {
      this.inTx = false;
    }
  }

  async runMigrations(): Promise<void> {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const dir = path.resolve(process.cwd(), 'migrations', 'sqlite');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const exists = this.db.prepare(`SELECT 1 FROM schema_migrations WHERE name = ?`).get(file);
      if (exists) continue;
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      this.db.exec(sql);
      this.db
        .prepare(`INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)`)
        .run(file, new Date().toISOString());
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }
}
