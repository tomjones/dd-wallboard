import type { DatadogSite } from '../../shared/model';
import { DatadogError, type DatadogClient, type DatadogRequest } from '../types';
import { httpError, networkError, scrub, timeoutError } from './errors';
import { abortError, Gate, isAbortError, sleep as defaultSleep } from './gate';
import { RateLimits, retryAfterMs, routeKey, type Bucket } from './ratelimit';

export interface DatadogClientOptions {
  site: DatadogSite;
  apiKey: string;
  appKey: string;
  /** For tests. Default: the global fetch. */
  fetch?: typeof fetch;
  /** For tests. Default: Date.now. */
  now?: () => number;
  /** For tests. Default: a setTimeout that an AbortSignal can cut short. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Requests in flight across all buckets. Default 8. */
  concurrency?: number;
  /** Per try. Default 30 000 ms. */
  timeoutMs?: number;
  /** Tries per request, the first included. Default 3. */
  maxTries?: number;
}

/** Longest the client waits for a rate-limit window before trying again. */
const MAX_WAIT_MS = 60_000;
/** How long a finished response stays in memory at most, whatever cacheMs asks. */
const MAX_CACHE_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 200;

interface Flight {
  key: string;
  promise?: Promise<string>;
  controller: AbortController;
  subscribers: number;
  /** The longest cacheMs any subscriber asked for. */
  cacheMs: number;
}

/**
 * The only way the server talks to Datadog. The keys live in this closure and
 * nowhere else: not on the returned object, not in any message.
 */
export function createDatadogClient(options: DatadogClientOptions): DatadogClient {
  const { site, apiKey, appKey } = options;
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const maxTries = Math.max(1, options.maxTries ?? 3);
  const concurrency = Math.max(1, options.concurrency ?? 8);
  const secrets = [apiKey, appKey];
  const base = `https://api.${site}`;

  const limits = new RateLimits();
  const global = new Gate(() => concurrency);
  const inflight = new Map<string, Flight>();
  const cache = new Map<string, { at: number; keepMs: number; text: string }>();

  function urlFor(request: DatadogRequest): string {
    const url = new URL(request.path.startsWith('/') ? request.path : `/${request.path}`, base);
    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    return url.toString();
  }

  function identity(request: DatadogRequest): string {
    const query = Object.entries(request.query ?? {})
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${String(v)}`)
      .join('&');
    const body = request.body === undefined ? '' : JSON.stringify(request.body);
    return `${request.method} ${request.path}?${query}#${body}`;
  }

  /** Holds the caller until the bucket has calls left in its window. Holds the bucket's slot. */
  async function waitForBudget(bucket: Bucket, signal: AbortSignal): Promise<void> {
    for (;;) {
      const t = now();
      if (bucket.resetAt !== undefined && t >= bucket.resetAt) {
        // The window has rolled over; the next answer will say how much is left.
        bucket.remaining = undefined;
        bucket.resetAt = undefined;
      }
      if (bucket.remaining === undefined || bucket.remaining > 0) {
        if (bucket.remaining !== undefined) bucket.remaining--;
        return;
      }
      const wait = Math.min(MAX_WAIT_MS, (bucket.resetAt ?? t + 1000) - t + 50);
      await sleep(wait, signal);
    }
  }

  async function tryOnce(
    request: DatadogRequest,
    url: string,
    signal: AbortSignal,
  ): Promise<{ response: Response; text: string } | { error: unknown; timedOut: boolean }> {
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    timer.unref?.();
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'DD-API-KEY': apiKey,
        'DD-APPLICATION-KEY': appKey,
      };
      if (request.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await doFetch(url, {
        method: request.method,
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        signal: controller.signal,
      });
      const text = await response.text();
      return { response, text };
    } catch (error) {
      return { error, timedOut };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  async function execute(request: DatadogRequest, signal: AbortSignal): Promise<string> {
    const route = routeKey(request.method, request.path);
    const url = urlFor(request);
    let lastError: DatadogError | undefined;

    for (let attempt = 1; attempt <= maxTries; attempt++) {
      if (signal.aborted) throw abortError(signal);
      let bucket = limits.bucketFor(route);
      const releaseBucket = await bucket.gate.acquire(signal);
      let outcome: Awaited<ReturnType<typeof tryOnce>>;
      try {
        await waitForBudget(bucket, signal);
        const releaseGlobal = await global.acquire(signal);
        try {
          outcome = await tryOnce(request, url, signal);
        } finally {
          releaseGlobal();
        }
      } finally {
        releaseBucket();
      }

      if ('error' in outcome) {
        if (signal.aborted) throw abortError(signal);
        if (!outcome.timedOut && isAbortError(outcome.error)) throw outcome.error;
        lastError = outcome.timedOut
          ? timeoutError(site, Math.round(timeoutMs / 1000))
          : networkError(site, outcome.error, secrets);
        if (attempt < maxTries) await sleep(backoff(attempt), signal);
        continue;
      }

      const { response, text } = outcome;
      bucket = limits.observe(route, response.headers, now());
      if (response.ok) return text;

      if (response.status === 429) {
        lastError = httpError(429, text, { bucket: bucket.name, secrets });
        const t = now();
        const reset = Number(response.headers.get('x-ratelimit-reset'));
        const wait =
          Number.isFinite(reset) && reset > 0
            ? reset * 1000
            : (retryAfterMs(response.headers.get('retry-after'), t) ?? 1000 * attempt);
        limits.exhaust(bucket, t + Math.min(wait, MAX_WAIT_MS));
        // The next try waits in waitForBudget, together with everything else for this bucket.
        continue;
      }
      if (response.status >= 500) {
        lastError = httpError(response.status, text, { bucket: bucket.name, secrets });
        if (attempt < maxTries) await sleep(backoff(attempt), signal);
        continue;
      }
      throw httpError(response.status, text, { bucket: bucket.name, secrets });
    }
    throw lastError ?? new DatadogError('Datadog could not be reached.', 0);
  }

  function remember(key: string, text: string, keepMs: number): void {
    const t = now();
    for (const [k, entry] of cache) {
      if (t - entry.at > entry.keepMs) cache.delete(k);
    }
    cache.delete(key);
    cache.set(key, { at: t, keepMs: Math.min(keepMs, MAX_CACHE_MS), text });
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  function parse<T>(text: string, status = 200): T {
    if (!text.trim()) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new DatadogError('Datadog sent an answer that is not JSON.', status);
    }
  }

  function subscribe(flight: Flight, signal?: AbortSignal): Promise<string> {
    const promise = flight.promise!;
    flight.subscribers++;
    if (!signal) return promise;
    if (signal.aborted) {
      leave(flight);
      return Promise.reject(abortError(signal));
    }
    return new Promise<string>((resolve, reject) => {
      const onAbort = () => {
        leave(flight);
        reject(abortError(signal));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (text) => {
          signal.removeEventListener('abort', onAbort);
          resolve(text);
        },
        (error) => {
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }

  /** A subscriber gave up. When none are left, the request itself stops. */
  function leave(flight: Flight): void {
    flight.subscribers--;
    if (flight.subscribers <= 0) {
      // A new identical request must start afresh rather than join one being stopped.
      if (inflight.get(flight.key) === flight) inflight.delete(flight.key);
      flight.controller.abort();
    }
  }

  return {
    site,
    async request<T = unknown>(request: DatadogRequest): Promise<T> {
      const key = identity(request);
      const cacheMs = Math.max(0, request.cacheMs ?? 0);
      if (cacheMs > 0) {
        const hit = cache.get(key);
        if (hit && now() - hit.at <= cacheMs) return parse<T>(hit.text);
      }
      let flight = inflight.get(key);
      if (!flight) {
        const created: Flight = { key, controller: new AbortController(), subscribers: 0, cacheMs };
        created.promise = execute(request, created.controller.signal).then(
          (text) => {
            if (inflight.get(key) === created) inflight.delete(key);
            if (created.cacheMs > 0) remember(key, text, created.cacheMs);
            return text;
          },
          (error: unknown) => {
            if (inflight.get(key) === created) inflight.delete(key);
            throw error;
          },
        );
        // Every subscriber may leave before it settles; that rejection is expected.
        created.promise.catch(() => undefined);
        inflight.set(key, created);
        flight = created;
      } else {
        flight.cacheMs = Math.max(flight.cacheMs, cacheMs);
      }
      const text = await subscribe(flight, request.signal);
      return parse<T>(text);
    },
  };
}

function backoff(attempt: number): number {
  // 0.5 s, then 1.5 s, with a little jitter so parallel retries spread out.
  const base = attempt === 1 ? 500 : 1500 * (attempt - 1);
  return base + Math.floor(Math.random() * 250);
}

export { scrub };
