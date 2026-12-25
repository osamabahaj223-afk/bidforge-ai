import crypto from 'node:crypto';
import { getConfig } from '../config';
import { ensureDbReady } from '../db';

/**
 * Rate limits shared by every web process and kept across restarts (migration 0024). Each bucket counts
 * hits in a fixed window; the count is one atomic upsert, so two requests at once cannot both slip past
 * the limit. A fixed window can allow up to twice the limit across a window boundary, which is fine for
 * slowing guessing; it is not a quota.
 *
 * Keys hold emails and addresses, so only a keyed hash of the key is stored.
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterMs: number;
}

const RETENTION_MS = 24 * 60 * 60 * 1000;

function bucketKey(key: string): string {
  return crypto.createHmac('sha256', getConfig().sessionSecret).update(`rate-limit:${key}`).digest('hex');
}

export async function checkRateLimit(key: string, limit: number, windowMs: number, now: number = Date.now()): Promise<RateLimitResult> {
  const db = await ensureDbReady();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const row = await db.queryOne<{ hits: number }>(
    `INSERT INTO rate_limit_hits (bucket_key, window_start, hits) VALUES (?, ?, 1)
     ON CONFLICT (bucket_key, window_start) DO UPDATE SET hits = rate_limit_hits.hits + 1
     RETURNING hits`,
    [bucketKey(key), windowStart]
  );
  const hits = Number(row?.hits ?? 1);
  // Old windows are cleared now and then, not on every request.
  if (Math.random() < 0.02) {
    await db.execute(`DELETE FROM rate_limit_hits WHERE window_start < ?`, [now - RETENTION_MS]).catch(() => undefined);
  }
  const resetAfterMs = Math.max(0, windowStart + windowMs - now);
  return hits > limit
    ? { allowed: false, remaining: 0, resetAfterMs }
    : { allowed: true, remaining: Math.max(0, limit - hits), resetAfterMs };
}

/** Kept for the test harness: each test starts on a new, empty database, so there is nothing to clear. */
export function resetRateLimitsForTests(): void {}
