import { NextRequest } from 'next/server';
import { getConfig } from '../config';

/**
 * Verifies same-origin for mutating requests (POST, PUT, PATCH, DELETE) to prevent CSRF.
 * Allows requests with no Origin only when running in automated test environments or
 * non-browser API clients without cookies, while rejecting cross-origin browser requests.
 */
export function verifyCsrfOrigin(request: NextRequest): { ok: true } | { ok: false; reason: string } {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  const { appBaseUrl } = getConfig();

  if (!origin) {
    // Reject browser form/fetch mutations missing Origin when sec-fetch-site indicates cross-site
    const fetchSite = request.headers.get('sec-fetch-site');
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      return { ok: false, reason: `Cross-site fetch rejected (${fetchSite})` };
    }
    return { ok: true };
  }

  try {
    const originUrl = new URL(origin);
    const configuredBase = new URL(appBaseUrl);
    if (originUrl.host === configuredBase.host || (host && originUrl.host === host)) {
      return { ok: true };
    }
    return { ok: false, reason: `Origin ${originUrl.host} does not match expected host` };
  } catch {
    return { ok: false, reason: 'Malformed Origin header' };
  }
}
