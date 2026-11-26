import { AsyncLocalStorage } from 'node:async_hooks';

export interface DbTenantContext {
  tenantId?: string;
  loginUserId?: string;
}

const tenantStorage = new AsyncLocalStorage<DbTenantContext>();

export function getDbTenantContext(): DbTenantContext | undefined {
  return tenantStorage.getStore();
}

export function runWithTenantContext<T>(tenantId: string, fn: () => T): T {
  return tenantStorage.run({ tenantId }, fn);
}

export function runWithLoginLookupContext<T>(loginUserId: string, fn: () => T): T {
  return tenantStorage.run({ loginUserId }, fn);
}
