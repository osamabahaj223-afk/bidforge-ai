import { AsyncLocalStorage } from 'node:async_hooks';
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
  // One connection is shared by every request, so transactions must be strictly serialised:
  // without this, two concurrent requests would interleave their statements inside a single
  // open transaction (and one rollback would undo the other's work).
  private txTail: Promise<void> = Promise.resolve();
  private inTransaction = new AsyncLocalStorage<true>();

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
  }

  /** Statements issued outside a transaction wait for any open transaction to finish first. */
  private async waitTurn(): Promise<void> {
    if (!this.inTransaction.getStore()) await this.txTail;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.waitTurn();
    const stmt = this.db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const rows = stmt.all(...normalized) as Array<Record<string, unknown>>;
    return rows.map((row) => ({ ...row })) as unknown as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    await this.waitTurn();
    const stmt = this.db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const row = stmt.get(...normalized) as Record<string, unknown> | undefined;
    return (row ? ({ ...row } as unknown as T) : null);
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    await this.waitTurn();
    const stmt = this.db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const result = stmt.run(...normalized);
    return { changes: Number(result.changes ?? 0) };
  }

  async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
    // Nested call from inside an open transaction: join it.
    if (this.inTransaction.getStore()) {
      return fn(this);
    }
    const previous = this.txTail;
    let release!: () => void;
    this.txTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      this.db.exec('BEGIN IMMEDIATE;');
      try {
        const res = await this.inTransaction.run(true, () => fn(this));
        this.db.exec('COMMIT;');
        return res;
      } catch (err) {
        this.db.exec('ROLLBACK;');
        throw err;
      }
    } finally {
      release();
    }
  }

  /** SQLite is single-tenant-file demo/test storage: there is no RLS, so scoping is a no-op. */
  forTenant(): DatabaseAdapter {
    return this;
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
      try {
        this.db.exec(sql);
      } catch (err) {
        if (err instanceof Error && /duplicate column name:/i.test(err.message)) {
          // SQLite lacks ADD COLUMN IF NOT EXISTS; re-run statement-by-statement ignoring already-added columns.
          for (const stmt of sql.split(';')) {
            const trimmed = stmt.trim();
            if (!trimmed) continue;
            try {
              this.db.exec(`${trimmed};`);
            } catch (stmtErr) {
              if (stmtErr instanceof Error && /duplicate column name:/i.test(stmtErr.message)) {
                continue;
              }
              throw stmtErr;
            }
          }
        } else {
          throw err;
        }
      }
      this.db
        .prepare(`INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)`)
        .run(file, new Date().toISOString());
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }
}
