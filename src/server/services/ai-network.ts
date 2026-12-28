/**
 * Why a request to an AI provider never got an answer, in words an admin can act on.
 *
 * Node's fetch throws one "fetch failed" error for every network problem and keeps the real cause in
 * err.cause (a DNS, TLS or socket error code). Without it, every failure reads "could not be
 * reached" and nobody can tell a missing internet connection from an antivirus that inspects HTTPS.
 * Only the error code is used: no address, key or provider text.
 */

import { logEvent } from '../logger';

export type NetworkFailureKind = 'timeout' | 'dns' | 'certificate' | 'refused' | 'unknown';

const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NONAME', 'EAI_NODATA']);
const REFUSED_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENETDOWN',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_CLOSED',
  'ERR_SSL_WRONG_VERSION_NUMBER',
]);

/** The first error code found on the error or its causes (fetch nests them), or null. */
export function networkErrorCode(err: unknown): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Z0-9_]{2,60}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function classifyNetworkError(err: unknown): { kind: NetworkFailureKind; code: string | null } {
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) return { kind: 'timeout', code: null };
  const code = networkErrorCode(err);
  if (!code) return { kind: 'unknown', code: null };
  if (DNS_CODES.has(code)) return { kind: 'dns', code };
  if (/CERT|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)|ERR_TLS/.test(code)) return { kind: 'certificate', code };
  if (REFUSED_CODES.has(code)) return { kind: 'refused', code };
  return { kind: 'unknown', code };
}

/** The reason text used inside the services, matched again by the friendly sentences below. */
export function networkFailureReason(kind: NetworkFailureKind): string {
  return kind === 'timeout' ? 'timed out' : `could not be reached (${kind})`;
}

/** One sentence for the admin. English; the screens translate it. */
export function friendlyNetworkNote(reason: string): string | null {
  if (/timed out/.test(reason)) return 'The provider did not answer in time. Try again.';
  if (!/could not be reached/.test(reason)) return null;
  if (/\(dns\)/.test(reason)) {
    return 'This server could not look up the provider’s address. Check that the computer running BidForge is online; if BidForge runs in Docker, restart Docker Desktop.';
  }
  if (/\(certificate\)/.test(reason)) {
    return 'The secure connection to the provider was blocked by a certificate check. An antivirus or company network that inspects HTTPS usually causes this; allow BidForge in it or ask your IT team.';
  }
  if (/\(refused\)/.test(reason)) {
    return 'The connection to the provider was refused or cut off. A firewall, VPN or company proxy may be blocking this server.';
  }
  return 'The provider could not be reached from this server.';
}

/** Writes the error code to the server log so an admin can look it up. Never the key or the address. */
export function logNetworkFailure(what: string, provider: string, failure: { kind: NetworkFailureKind; code: string | null }): void {
  logEvent('warn', 'ai.provider_unreachable', { what, provider, kind: failure.kind, code: failure.code });
}
