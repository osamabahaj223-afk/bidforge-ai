import type { DatabaseAdapter } from './adapter';

/**
 * Tenant isolation in PostgreSQL rests on two things: every table with a tenant_id has Row-Level
 * Security switched on, and the web process connects as a role that RLS applies to. A superuser, a
 * role with BYPASSRLS, or the owner of a table skips RLS (unless the table forces it), so one wrong
 * DATABASE_URL would quietly remove isolation. This check finds that before any request is served.
 *
 * The migration job runs as the schema owner on purpose and does not use this check.
 */
export interface RuntimeRoleReport {
  role: string;
  problems: string[];
}

/** Tables without tenant_id that are exempt by design (shared by every tenant or used before sign-in). */
const NO_RLS_BY_DESIGN = new Set(['memberships']);

export async function inspectRuntimeRole(db: DatabaseAdapter): Promise<RuntimeRoleReport | null> {
  if (db.dialect !== 'postgres') return null;
  const role = await db.queryOne<{ role: string; rolsuper: unknown; rolbypassrls: unknown }>(
    `SELECT current_user AS role, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user`
  );
  const name = role?.role ?? 'unknown';
  const yes = (v: unknown) => v === true || v === 1 || v === 't';
  const problems: string[] = [];
  if (yes(role?.rolsuper)) problems.push(`The database role "${name}" is a superuser, which skips Row-Level Security.`);
  if (yes(role?.rolbypassrls)) problems.push(`The database role "${name}" has BYPASSRLS, which skips Row-Level Security.`);

  const owned = await db.query<{ tablename: string }>(
    `SELECT t.tablename FROM pg_tables t
     JOIN pg_class c ON c.relname = t.tablename
     JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = t.schemaname
     WHERE t.schemaname = 'public' AND t.tableowner = current_user AND NOT c.relforcerowsecurity
       AND EXISTS (SELECT 1 FROM information_schema.columns col WHERE col.table_schema = 'public' AND col.table_name = t.tablename AND col.column_name = 'tenant_id')
     ORDER BY t.tablename`
  );
  if (owned.length) {
    problems.push(
      `The database role "${name}" owns ${owned.length} tenant table(s) (${owned.slice(0, 5).map((t) => t.tablename).join(', ')}${owned.length > 5 ? ', …' : ''}), so Row-Level Security does not apply to it. Connect the web process as the restricted runtime role.`
    );
  }

  const unprotected = await db.query<{ relname: string }>(
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
       AND EXISTS (SELECT 1 FROM information_schema.columns col WHERE col.table_schema = 'public' AND col.table_name = c.relname AND col.column_name = 'tenant_id')
     ORDER BY c.relname`
  );
  const missing = unprotected.map((r) => r.relname).filter((t) => !NO_RLS_BY_DESIGN.has(t));
  if (missing.length) {
    problems.push(`Row-Level Security is off on ${missing.length} table(s) with tenant data: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}.`);
  }
  return { role: name, problems };
}
