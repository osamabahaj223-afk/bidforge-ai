import type { Role } from '@/lib/types';
import { hasPermission } from './session';

/**
 * Prices, internal costs and margins are shown only to roles that price or approve commercially.
 * The same rule the BOQ, tracking and assistant routes use.
 */
export function canSeePrices(role: Role): boolean {
  return (
    hasPermission(role, 'estimate:write') ||
    hasPermission(role, 'approve:commercial') ||
    hasPermission(role, 'approve:executive') ||
    hasPermission(role, 'admin:manage')
  );
}
