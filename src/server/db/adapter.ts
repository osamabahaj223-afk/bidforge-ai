export interface DatabaseAdapter {
  readonly dialect: 'sqlite' | 'postgres';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>, tenantId?: string): Promise<T>;
  /**
   * Returns a handle whose every statement runs with the tenant context set, so PostgreSQL
   * Row-Level Security applies. All request-handling code must use this, never the root adapter.
   */
  forTenant(tenantId: string): DatabaseAdapter;
  runMigrations(): Promise<void>;
  close(): Promise<void>;
}
