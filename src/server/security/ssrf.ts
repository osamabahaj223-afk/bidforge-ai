import net from 'node:net';

const ALLOWED_EXTERNAL_AI_HOSTS = new Set([
  'generativelanguage.googleapis.com',
  'api.openai.com',
  'eu.api.openai.com',
  // Anthropic's OpenAI-compatible endpoint, for a workspace that saves its own Claude key.
  'api.anthropic.com',
]);

function isPrivateOrLoopbackIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const a = parts[0] ?? 0;
    const b = parts[1] ?? 0;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata IP
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:')
    );
  }
  return false;
}

export function validateOutboundEndpoint(
  rawUrl: string,
  extraAllowlistedHosts: string[] = []
): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only HTTPS outbound endpoints are permitted' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded URL credentials are not permitted' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateOrLoopbackIp(host)
  ) {
    return { ok: false, reason: `Blocked private/internal host: ${host}` };
  }

  const allowed = new Set([...ALLOWED_EXTERNAL_AI_HOSTS, ...extraAllowlistedHosts.map((h) => h.toLowerCase())]);
  if (!allowed.has(host)) {
    return { ok: false, reason: `Host ${host} is not on the outbound egress allowlist` };
  }

  return { ok: true, url: parsed };
}
