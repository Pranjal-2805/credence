/**
 * Tiny in-memory rate limiter.
 *
 * What it protects against: someone scripted hitting a public endpoint in a
 * loop — spamming registrations or trying to brute-force ticket codes (M3).
 * It is a courtesy guard, not a security boundary (the database constraints
 * are). On Vercel every serverless instance has its own map, so the effective
 * limit can be higher than configured; on the demo laptop there is one server.
 *
 * Fixed window per key: the first request opens a window, the next `limit`
 * requests inside it are allowed, and the next one gets a 429 with
 * Retry-After. Keys are chosen by the caller (e.g. "register:<ip>").
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 5000;

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export function checkRateLimit(
  key: string,
  options: { limit: number; windowMs: number },
): RateLimitResult {
  const now = Date.now();

  // Keep the map from growing forever: drop expired buckets when it gets big.
  if (buckets.size >= MAX_TRACKED_KEYS) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }

  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (bucket.count >= options.limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  bucket.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Best-effort client identifier for rate limiting.
 * On Vercel `x-forwarded-for` is set by the platform; locally there is no
 * header and every request shares the "local" bucket.
 */
export function clientKeyFrom(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "local";
}
