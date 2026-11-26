interface Bucket {
  timestamps: number[];
  windowMs: number;
}

interface LockoutState {
  failures: number[];
  lockedUntil: number;
}

const buckets = new Map<string, Bucket>();
const lockouts = new Map<string, LockoutState>();

const MAX_BUCKET_ENTRIES = 2000;
const LOCKOUT_MAX_FAILURES = 5;
const LOCKOUT_WINDOW_MS = 15 * 60_000;
const LOCKOUT_DURATION_MS = 15 * 60_000;

function pruneMaps(now: number): void {
  if (buckets.size > MAX_BUCKET_ENTRIES) {
    for (const [k, b] of buckets.entries()) {
      const kept = b.timestamps.filter((ts) => ts > now - b.windowMs);
      if (kept.length === 0) buckets.delete(k);
    }
  }
  if (lockouts.size > MAX_BUCKET_ENTRIES) {
    for (const [k, l] of lockouts.entries()) {
      if (l.lockedUntil < now && l.failures.every((ts) => ts < now - LOCKOUT_WINDOW_MS)) {
        lockouts.delete(k);
      }
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterMs: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  pruneMaps(now);
  const cutoff = now - windowMs;
  const existing = buckets.get(key) ?? { timestamps: [], windowMs };
  existing.windowMs = windowMs;
  existing.timestamps = existing.timestamps.filter((ts) => ts > cutoff);

  if (existing.timestamps.length >= limit) {
    const oldest = existing.timestamps[0] ?? now;
    buckets.set(key, existing);
    return {
      allowed: false,
      remaining: 0,
      resetAfterMs: Math.max(0, oldest + windowMs - now),
    };
  }

  existing.timestamps.push(now);
  buckets.set(key, existing);
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.timestamps.length),
    resetAfterMs: windowMs,
  };
}

export function checkAccountLockout(email: string): { locked: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const state = lockouts.get(email.toLowerCase());
  if (!state) return { locked: false, retryAfterSeconds: 0 };
  if (state.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((state.lockedUntil - now) / 1000),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export function recordLoginFailure(email: string): { lockedNow: boolean; failuresInWindow: number; retryAfterSeconds: number } {
  const now = Date.now();
  pruneMaps(now);
  const key = email.toLowerCase();
  const state = lockouts.get(key) ?? { failures: [], lockedUntil: 0 };
  state.failures = state.failures.filter((ts) => ts > now - LOCKOUT_WINDOW_MS);
  state.failures.push(now);
  let lockedNow = false;
  if (state.failures.length >= LOCKOUT_MAX_FAILURES) {
    state.lockedUntil = now + LOCKOUT_DURATION_MS;
    lockedNow = true;
  }
  lockouts.set(key, state);
  return {
    lockedNow,
    failuresInWindow: state.failures.length,
    retryAfterSeconds: lockedNow ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
  };
}

export function clearLoginFailures(email: string): void {
  lockouts.delete(email.toLowerCase());
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
  lockouts.clear();
}
