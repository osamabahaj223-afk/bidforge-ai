/**
 * Secret values that have been written into this repository at some point: the old fixed values in
 * compose.yaml, the development defaults in config.ts and old CI test values. Anyone who has read the
 * repository knows them, so they protect nothing.
 *
 * They are listed for two jobs only:
 *   - startup refuses to run in production with any of them (config.ts), and
 *   - stored MFA seeds and workspace AI keys that were sealed under one of them are opened once and
 *     sealed again under the install's own secret (reseal.ts), so nobody is locked out by the change.
 *
 * Never add a real secret here.
 */
export const PUBLISHED_SECRETS: readonly string[] = [
  'local-only-session-secret-not-for-production-0001',
  'local-only-file-token-secret-not-for-production-01',
  'dev-only-session-secret-do-not-use-in-production-32bytes',
  'dev-only-file-token-secret-do-not-use-in-production-32b',
  'ci-test-session-secret-at-least-32-chars',
  'ci-test-file-token-secret-at-least-32-chars',
];

export function isPublishedSecret(value: string | undefined | null): boolean {
  if (!value) return false;
  return PUBLISHED_SECRETS.includes(value.trim());
}
