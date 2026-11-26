import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import type { DatabaseAdapter } from './adapter';
import { getDbTenantContext } from './tenant-context';

function convertPlaceholders(sql: string): string {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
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

class PostgresClientAdapter implements DatabaseAdapter {
  public readonly dialect = 'postgres' as const;
  constructor(private client: PoolClient) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query(convertPlaceholders(sql), params);
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const res = await this.client.query(convertPlaceholders(sql), params);
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    const res = await this.client.query(convertPlaceholders(sql), params);
    return { changes: res.rowCount ?? 0 };
  }

  async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
    return fn(this);
  }

  async runMigrations(): Promise<void> {
    // Handled at Pool level
  }

  async close(): Promise<void> {
    // Managed by pool
  }
}

export class PostgresAdapter implements DatabaseAdapter {
  public readonly dialect = 'postgres' as const;
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  private async withScopedClient<T>(
    fn: (client: PoolClient) => Promise<T>,
    explicitTenantId?: string
  ): Promise<T> {
    const ctx = getDbTenantContext();
    const tenantId = explicitTenantId ?? ctx?.tenantId;
    const loginUserId = ctx?.loginUserId;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (tenantId) {
        await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      } else if (loginUserId) {
        await client.query(`SELECT set_config('app.login_user_id', $1, true)`, [loginUserId]);
      } else {
        await client.query(`SELECT set_config('app.current_tenant_id', '', true)`);
      }
      const res = await fn(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.withScopedClient(async (client) => {
      const res = await client.query(convertPlaceholders(sql), params);
      return res.rows as T[];
    });
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    return this.withScopedClient(async (client) => {
      const res = await client.query(convertPlaceholders(sql), params);
      return (res.rows[0] as T | undefined) ?? null;
    });
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ changes: number }> {
    return this.withScopedClient(async (client) => {
      const res = await client.query(convertPlaceholders(sql), params);
      return { changes: res.rowCount ?? 0 };
    });
  }

  async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>, tenantId?: string): Promise<T> {
    return this.withScopedClient(async (client) => {
      const tx = new PostgresClientAdapter(client);
      return fn(tx);
    }, tenantId);
  }

  async runMigrations(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    const dir = path.resolve(process.cwd(), 'migrations', 'postgres');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const res = await this.pool.query(`SELECT 1 FROM schema_migrations WHERE name = $1`, [file]);
      if ((res.rowCount ?? 0) > 0) continue;
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      await this.pool.query(sql);
      await this.pool.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [file]);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
