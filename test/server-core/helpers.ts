import { request as httpRequest } from 'node:http';
import type { Board, DashboardSummary, WidgetResult } from '../../src/shared/model';
import {
  DatadogError,
  type DatadogClient,
  type DatadogRequest,
  type DataSource,
  type ResolveRequest,
  type StoredKeys,
} from '../../src/server/types';

// Invented keys: shaped like Datadog's (32 and 40 hex characters) so leaks are easy to spot.
export const API_KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const APP_KEY = 'f0e1d2c3b4a5968778695a4b3c2d1e0f12345678';

/** A clock that tests move by hand. sleep() moves it forward and resolves at once. */
export function virtualClock(start = 1_700_000_000_000) {
  let t = start;
  const sleeps: number[] = [];
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
    sleeps,
    async sleep(ms: number, signal?: AbortSignal) {
      if (signal?.aborted) throw signal.reason ?? new DOMException('aborted', 'AbortError');
      sleeps.push(ms);
      t += ms;
      await Promise.resolve();
    },
  };
}

export interface FetchCall {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
  at: number;
  signal?: AbortSignal;
}

type Responder = (call: FetchCall, index: number) => Response | Promise<Response>;

/** A fetch that records each call and answers with `respond`. */
export function fakeFetch(respond: Responder, now: () => number = Date.now) {
  const calls: FetchCall[] = [];
  let active = 0;
  let maxActive = 0;
  const fn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) {
      headers[k.toLowerCase()] = v;
    }
    const call: FetchCall = {
      url: new URL(String(input)),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      at: now(),
      signal: init?.signal ?? undefined,
    };
    calls.push(call);
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      return await respond(call, calls.length - 1);
    } finally {
      active--;
    }
  };
  return {
    fetch: fn as unknown as typeof fetch,
    calls,
    get maxActive() {
      return maxActive;
    },
  };
}

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

export function limitHeaders(name: string, limit: number, remaining: number, reset: number) {
  return {
    'x-ratelimit-name': name,
    'x-ratelimit-limit': String(limit),
    'x-ratelimit-period': '10',
    'x-ratelimit-remaining': String(remaining),
    'x-ratelimit-reset': String(reset),
  };
}

/** A promise with its resolve exposed. */
export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

// ------------------------------------------------------------ fake data

export const FAKE_DASHBOARDS: DashboardSummary[] = [
  { id: 'abc-def-ghi', title: 'Checkout health', layout: 'ordered', author: 'ops@example.com' },
  { id: 'jkl-mno-pqr', title: 'Warehouse floor', layout: 'free' },
];

export function fakeBoard(id: string, widgetCount = 4): Board {
  return {
    id,
    title: id === 'abc-def-ghi' ? 'Checkout health' : 'Warehouse floor',
    layout: 'ordered',
    columns: 12,
    rows: 2 * widgetCount,
    templateVariables: [{ name: 'env', prefix: 'env', defaults: ['*'] }],
    widgets: Array.from({ length: widgetCount }, (_, i) => ({
      id: `w${i + 1}`,
      sourceType: 'query_value',
      type: 'value' as const,
      title: `Orders ${i + 1}`,
      rect: { x: (i % 4) * 3, y: Math.floor(i / 4) * 2, w: 3, h: 2 },
      needsData: true,
      spec: { autoscale: true, align: 'center' as const, trend: 'none' as const },
    })),
  };
}

export interface FakeSourceOptions {
  /** ms each widget takes, by widget id. Default 5. */
  delays?: Record<string, number>;
  dashboards?: DashboardSummary[];
}

/** A DataSource with invented boards; records each resolveWidget call. */
export function fakeSource(options: FakeSourceOptions = {}) {
  const started: ResolveRequest[] = [];
  const aborted: string[] = [];
  const dashboards = options.dashboards ?? FAKE_DASHBOARDS;
  const source: DataSource = {
    async listDashboards() {
      return dashboards;
    },
    async getBoard(id) {
      if (!dashboards.some((d) => d.id === id)) {
        throw new DatadogError(`There is no dashboard ${id}.`, 404);
      }
      return fakeBoard(id);
    },
    resolveWidget(request): Promise<WidgetResult> {
      started.push(request);
      const delay = options.delays?.[request.widgetId] ?? 5;
      return new Promise((resolve) => {
        const onAbort = () => {
          clearTimeout(timer);
          aborted.push(request.widgetId);
          resolve({ ok: false, error: { code: 'network', message: 'Stopped.' }, refreshIn: 0 });
        };
        const timer = setTimeout(() => {
          request.signal?.removeEventListener('abort', onAbort);
          const n = Number(request.widgetId.replace(/\D/g, '')) || 0;
          resolve({
            ok: true,
            data: { kind: 'value', value: 100 + n, unit: { name: 'request', short: 'req' } },
            range: { from: 0, to: 1 },
            fetchedAt: Date.now(),
            refreshIn: 30_000,
          });
        }, delay);
        request.signal?.addEventListener('abort', onAbort, { once: true });
      });
    },
  };
  return { source, started, aborted };
}

/**
 * A DatadogClient that answers /api/v1/validate and /api/v1/dashboard by
 * which keys it was built with.
 */
export function fakeClientFactory(good: { apiKey: string; appKey: string }) {
  const built: StoredKeys[] = [];
  const factory = (keys: StoredKeys): DatadogClient => {
    built.push(keys);
    return {
      site: keys.site,
      async request<T>(request: DatadogRequest): Promise<T> {
        if (request.path === '/api/v1/validate') {
          if (keys.apiKey !== good.apiKey) throw new DatadogError('Forbidden', 403, ['Forbidden']);
          return { valid: true } as T;
        }
        if (request.path === '/api/v1/dashboard') {
          if (keys.appKey !== good.appKey) throw new DatadogError('Forbidden', 403, ['Forbidden']);
          return { dashboards: [] } as T;
        }
        throw new DatadogError('Not found', 404);
      },
    };
  };
  return { factory, built };
}

// ------------------------------------------------------------ raw HTTP

export interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** node:http, so tests can set Host and Origin exactly. */
export function raw(
  base: string,
  method: string,
  path: string,
  options: { headers?: Record<string, string>; body?: string | Buffer } = {},
): Promise<RawResponse> {
  const url = new URL(base);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: url.hostname,
        port: url.port,
        method,
        path,
        headers: options.headers,
        setHost:
          !options.headers || !Object.keys(options.headers).some((h) => h.toLowerCase() === 'host'),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

export const JSON_HEADERS = { 'Content-Type': 'application/json' };
