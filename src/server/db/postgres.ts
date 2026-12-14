import fs from 'node:fs';
import path from 'node:path';
import { Pool, types, type PoolClient } from 'pg';
import type { DatabaseAdapter } from './adapter';

/**
 * Result values are normalised to match the SQLite adapter exactly, so every code path that is
 * exercised by the SQLite test suite behaves identically on PostgreSQL:
 *   BOOLEAN            -> 1 | 0
 *   BIGINT / COUNT(*)  -> number
 *   TIMESTAMPTZ / DATE -> ISO-8601 string
 *   JSON / JSONB       -> raw JSON text (callers JSON.parse it, as they do for SQLite TEXT)
 *   NUMERIC            -> string (pg default; money never becomes a float)
 */
const PG_TYPE_PARSERS: Record<number, (value: string) => unknown> = {
  16: (v) => (v === 't' ? 1 : 0),
  20: (v) => Number(v),
  114: (v) => v,
  3802: (v) => v,
  1082: (v) => v,
  1114: (v) => new Date(`${v.replace(' ', 'T')}Z`).toISOString(),
  1184: (v) => new Date(v).toISOString(),
};

const typeConfig = {
  getTypeParser: ((oid: number, format?: string) => {
    const custom = PG_TYPE_PARSERS[oid];
    if (custom && format !== 'binary') return custom;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (types.getTypeParser as any)(oid, format);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any,
};

const TENANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

export function convertPlaceholders(sql: string): string {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeParams(params: unknown[]): unknown[] {
  return params.map((p) => (p === undefined ? null : p));
}

/** Adapter bound to one checked-out client that is already inside a transaction. */
class PostgresClientAdapter implements DatabaseAdapter {
  public readonly dialect = 'postgres' as const;
  constructor(
    private client: PoolClient,
    private boundTenantId?: string
  ) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query(convertPlaceholders(sql), normalizeParams(params));
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const res = await this.client.query(convertPlaceholders(sql), normalizeParams(params));
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const res = await this.client.query(convertPlaceholders(sql), normalizeParams(params));
    return { changes: res.rowCount ?? 0 };
  }

  async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
    return fn(this);
  }

  forTenant(tenantId: string): DatabaseAdapter {
    if (this.boundTenantId && this.boundTenantId !== tenantId) {
      throw new Error('Cannot switch tenant inside an open tenant-scoped transaction');
    }
    return this;
  }

  async runMigrations(): Promise<void> {
    // Handled at pool level
  }

  async close(): Promise<void> {
    // Managed by pool
  }
}

/**
 * Tenant-scoped view of the pool. Every statement runs inside a transaction that first sets
 * `app.current_tenant_id`, which is what the Row-Level Security policies compare against.
 * Under the restricted runtime role, a query that forgets its `tenant_id` filter still cannot
 * see or write another tenant's rows.
 */
class TenantScopedPostgresAdapter implements DatabaseAdapter {
  public readonly dialect = 'postgres' as const;
  constructor(
    private root: PostgresAdapter,
    private tenantId: string
  ) {}

  query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.root.withTenantClient(this.tenantId, (tx) => tx.query<T>(sql, params));
  }

  queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    return this.root.withTenantClient(this.tenantId, (tx) => tx.queryOne<T>(sql, params));
  }

  execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    return this.root.withTenantClient(this.tenantId, (tx) => tx.execute(sql, params));
  }

  transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
    return this.root.withTenantClient(this.tenantId, fn);
  }

  forTenant(tenantId: string): DatabaseAdapter {
    return tenantId === this.tenantId ? this : this.root.forTenant(tenantId);
  }

  async runMigrations(): Promise<void> {
    throw new Error('Migrations must be run on the root adapter');
  }

  async close(): Promise<void> {
    // Managed by root adapter
  }
}

export class PostgresAdapter implements DatabaseAdapter {
  public readonly dialect = 'postgres' as const;
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, types: typeConfig, max: 10 });
    // A dropped idle connection must not crash the process.
    this.pool.on('error', () => undefined);
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query(convertPlaceholders(sql), normalizeParams(params));
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const res = await this.pool.query(convertPlaceholders(sql), normalizeParams(params));
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const res = await this.pool.query(convertPlaceholders(sql), normalizeParams(params));
    return { changes: res.rowCount ?? 0 };
  }

  async withTenantClient<T>(tenantId: string | undefined, fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
    if (tenantId !== undefined && !TENANT_ID_PATTERN.test(tenantId)) {
      throw new Error('Invalid tenant identifier');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (tenantId !== undefined) {
        await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      }
      const res = await fn(new PostgresClientAdapter(client, tenantId));
      await client.query('COMMIT');
      return res;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // connection already broken; release below
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>, tenantId?: string): Promise<T> {
    return this.withTenantClient(tenantId, fn);
  }

  forTenant(tenantId: string): DatabaseAdapter {
    if (!TENANT_ID_PATTERN.test(tenantId)) {
      throw new Error('Invalid tenant identifier');
    }
    return new TenantScopedPostgresAdapter(this, tenantId);
  }

  /** Each migration file is applied atomically; a serialising advisory lock stops two starters racing. */
  async runMigrations(): Promise<void> {
    const dir = path.resolve(process.cwd(), 'migrations', 'postgres');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const client = await this.pool.connect();
    try {
      await client.query(`SELECT pg_advisory_lock(727001)`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          name TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      for (const file of files) {
        const res = await client.query(`SELECT 1 FROM schema_migrations WHERE name = $1`, [file]);
        if ((res.rowCount ?? 0) > 0) continue;
        const sql = fs.readFileSync(path.join(dir, file), 'utf8');
        try {
          await client.query('BEGIN');
          await client.query(sql);
          await client.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [file]);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } finally {
      try {
        await client.query(`SELECT pg_advisory_unlock(727001)`);
      } finally {
        client.release();
      }
    }
  }

  /** True when every migration file on disk has been applied (used when auto-migrate is off). */
  async pendingMigrations(): Promise<string[]> {
    const dir = path.resolve(process.cwd(), 'migrations', 'postgres');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    try {
      const res = await this.pool.query(`SELECT name FROM schema_migrations`);
      const applied = new Set(res.rows.map((r: { name: string }) => r.name));
      return files.filter((f) => !applied.has(f));
    } catch {
      return files;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
