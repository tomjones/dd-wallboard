import { Gate } from './gate';

/** One rate-limit bucket as Datadog last described it in its X-RateLimit headers. */
export interface Bucket {
  name: string;
  limit?: number;
  /** Calls left in the current window. Undefined until a response says. */
  remaining?: number;
  /** Epoch ms the window resets. */
  resetAt?: number;
  /** Requests to this bucket in flight; capped to 2 when the limit is 20 or less. */
  gate: Gate;
}

/** Buckets whose small limits are known before the first answer, so the first burst is capped too. */
const KNOWN_LIMITS: Record<string, { name: string; limit: number }> = {
  'POST /api/v2/logs/events/search': { name: 'logs_public_search_api', limit: 10 },
  'POST /api/v2/logs/analytics/aggregate': { name: 'logs_public_aggregate_api', limit: 20 },
};

const SMALL_BUCKET = 20;
const SMALL_BUCKET_CONCURRENCY = 2;

/**
 * "GET /api/v1/dashboard/abc-def-ghi" -> "GET /api/v1/dashboard/:id". A path
 * segment is an id when it holds a digit (but is not a version like "v2"), is a
 * dashboard id (three groups of three), or is long hex.
 */
export function routeKey(method: string, path: string): string {
  const clean = path.split('?')[0] ?? path;
  const segments = clean.split('/').map((segment) => {
    if (!segment || /^v\d+$/.test(segment)) return segment;
    if (/^[a-z0-9]{3}-[a-z0-9]{3}-[a-z0-9]{3}$/i.test(segment)) return ':id';
    if (/\d/.test(segment)) return ':id';
    return segment;
  });
  return `${method.toUpperCase()} ${segments.join('/')}`;
}

export class RateLimits {
  /** Route key -> bucket. Routes that share a Datadog bucket name share one Bucket. */
  private readonly routes = new Map<string, Bucket>();
  private readonly byName = new Map<string, Bucket>();

  bucketFor(route: string): Bucket {
    let bucket = this.routes.get(route);
    if (!bucket) {
      const known = KNOWN_LIMITS[route];
      bucket = known ? this.named(known.name, known.limit) : this.create(route);
      this.routes.set(route, bucket);
    }
    return bucket;
  }

  private create(name: string, limit?: number): Bucket {
    const bucket: Bucket = {
      name,
      limit,
      gate: new Gate(() =>
        bucket.limit !== undefined && bucket.limit <= SMALL_BUCKET
          ? SMALL_BUCKET_CONCURRENCY
          : Number.POSITIVE_INFINITY,
      ),
    };
    return bucket;
  }

  private named(name: string, limit?: number): Bucket {
    let bucket = this.byName.get(name);
    if (!bucket) {
      bucket = this.create(name, limit);
      this.byName.set(name, bucket);
    }
    return bucket;
  }

  /**
   * Learns from a response's headers. When Datadog names the bucket, the route
   * joins the shared bucket of that name.
   */
  observe(route: string, headers: Headers, now: number): Bucket {
    let bucket = this.bucketFor(route);
    const name = headers.get('x-ratelimit-name')?.trim();
    if (name && bucket.name !== name) {
      const shared = this.byName.get(name);
      if (shared) {
        bucket = shared;
      } else {
        // First time this name is seen: the route's own bucket takes the name.
        bucket.name = name;
        this.byName.set(name, bucket);
      }
      this.routes.set(route, bucket);
    }
    const limit = toNumber(headers.get('x-ratelimit-limit'));
    const remaining = toNumber(headers.get('x-ratelimit-remaining'));
    const reset = toNumber(headers.get('x-ratelimit-reset'));
    if (limit !== undefined) bucket.limit = limit;
    if (remaining !== undefined) bucket.remaining = Math.max(0, remaining);
    if (reset !== undefined) bucket.resetAt = now + reset * 1000;
    // A smaller cap may apply now, or a larger one may let waiters in.
    bucket.gate.pump();
    return bucket;
  }

  /** After a 429: nothing more goes to this bucket until `until`. */
  exhaust(bucket: Bucket, until: number): void {
    bucket.remaining = 0;
    bucket.resetAt = Math.max(bucket.resetAt ?? 0, until);
  }
}

function toNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Seconds to wait from a Retry-After header: either seconds or an HTTP date. */
export function retryAfterMs(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}
