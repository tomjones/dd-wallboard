import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createDatadogClient } from '../../src/server/datadog/client';
import { missingPermission, scrub } from '../../src/server/datadog/errors';
import { routeKey } from '../../src/server/datadog/ratelimit';
import { DatadogError } from '../../src/server/types';
import { API_KEY, APP_KEY, deferred, fakeFetch, json, limitHeaders, virtualClock } from './helpers';

function setup(respond: Parameters<typeof fakeFetch>[0], extra: { timeoutMs?: number } = {}) {
  const clock = virtualClock();
  const f = fakeFetch(respond, clock.now);
  const client = createDatadogClient({
    site: 'us5.datadoghq.com',
    apiKey: API_KEY,
    appKey: APP_KEY,
    fetch: f.fetch,
    now: clock.now,
    sleep: clock.sleep,
    ...extra,
  });
  return { clock, f, client };
}

/** The error a request fails with; fails the test if it succeeds. */
function failure(promise: Promise<unknown>): Promise<DatadogError> {
  return promise.then(
    () => {
      throw new Error('expected the request to fail');
    },
    (e: unknown) => e as DatadogError,
  );
}

function noKeys(text: string) {
  expect(text).not.toContain(API_KEY);
  expect(text).not.toContain(APP_KEY);
}

describe('requests', () => {
  it('adds both key headers and builds the URL from site, path and query', async () => {
    const { f, client } = setup(() => json(200, { ok: 1 }));
    const out = await client.request({
      method: 'POST',
      path: '/api/v2/query/scalar',
      query: { a: 1, b: true, skip: undefined, c: 'x y' },
      body: { data: { type: 'scalar_request' } },
    });
    expect(out).toEqual({ ok: 1 });
    const call = f.calls[0]!;
    expect(call.url.origin).toBe('https://api.us5.datadoghq.com');
    expect(call.url.pathname).toBe('/api/v2/query/scalar');
    expect(Object.fromEntries(call.url.searchParams)).toEqual({ a: '1', b: 'true', c: 'x y' });
    expect(call.headers['dd-api-key']).toBe(API_KEY);
    expect(call.headers['dd-application-key']).toBe(APP_KEY);
    expect(call.headers['content-type']).toBe('application/json');
    expect(call.body).toEqual({ data: { type: 'scalar_request' } });
  });

  it('keys rate-limit memory by method and path with ids replaced', () => {
    expect(routeKey('GET', '/api/v1/dashboard/abc-def-ghi')).toBe('GET /api/v1/dashboard/:id');
    expect(routeKey('GET', '/api/v1/slo/0123abcd0123abcd0123abcd0123abcd/history')).toBe(
      'GET /api/v1/slo/:id/history',
    );
    expect(routeKey('post', '/api/v2/query/timeseries')).toBe('POST /api/v2/query/timeseries');
  });
});

describe('rate limits', () => {
  it('holds requests to a bucket whose remaining count is 0 until it resets', async () => {
    const { f, client, clock } = setup((_call, i) =>
      json(200, { i }, limitHeaders('get_custom_dashboards', 60, i === 0 ? 0 : 59, 7)),
    );
    const t0 = clock.now();
    await client.request({ method: 'GET', path: '/api/v1/dashboard' });
    await client.request({ method: 'GET', path: '/api/v1/dashboard', query: { page: 2 } });
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1]!.at - t0).toBeGreaterThanOrEqual(7000);
  });

  it('does not hold another bucket', async () => {
    const { f, client, clock } = setup((call) =>
      call.url.pathname === '/api/v1/dashboard'
        ? json(200, {}, limitHeaders('get_custom_dashboards', 60, 0, 30))
        : json(200, {}, limitHeaders('query_scalar_public', 300, 299, 5)),
    );
    const t0 = clock.now();
    await client.request({ method: 'GET', path: '/api/v1/dashboard' });
    await client.request({ method: 'POST', path: '/api/v2/query/scalar', body: {} });
    expect(f.calls[1]!.at).toBe(t0);
  });

  it('runs at most 2 log searches at once and at most 8 requests overall', async () => {
    const gate = deferred();
    const { f, client } = setup(async (call) => {
      await gate.promise;
      return call.url.pathname.includes('logs')
        ? json(200, {}, limitHeaders('logs_public_search_api', 10, 9, 10))
        : json(200, {});
    });
    const logs = Array.from({ length: 6 }, (_, i) =>
      client.request({ method: 'POST', path: '/api/v2/logs/events/search', body: { i } }),
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(f.calls).toHaveLength(2);
    gate.resolve();
    await Promise.all(logs);
    expect(f.maxActive).toBe(2);

    const gate2 = deferred();
    const { f: f2, client: c2 } = setup(async () => {
      await gate2.promise;
      return json(200, {});
    });
    const many = Array.from({ length: 20 }, (_, i) =>
      c2.request({ method: 'POST', path: '/api/v2/query/timeseries', body: { i } }),
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(f2.calls).toHaveLength(8);
    gate2.resolve();
    await Promise.all(many);
    expect(f2.calls).toHaveLength(20);
    expect(f2.maxActive).toBe(8);
  });

  it('learns a small limit from the headers and caps that bucket to 2', async () => {
    let release = deferred();
    const { f, client } = setup(async (_c, i) => {
      if (i > 0) await release.promise;
      return json(200, {}, limitHeaders('tiny_bucket', 5, 4, 10));
    });
    await client.request({ method: 'GET', path: '/api/v1/hosts' });
    const rest = Array.from({ length: 4 }, (_, i) =>
      client.request({ method: 'GET', path: '/api/v1/hosts', query: { i } }),
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(f.calls).toHaveLength(3);
    release.resolve();
    await Promise.all(rest);
    release = deferred();
  });
});

describe('retries', () => {
  it('waits for x-ratelimit-reset after a 429 and tries again', async () => {
    const { f, client, clock } = setup((_c, i) =>
      i === 0
        ? json(
            429,
            { errors: ['Too many requests'] },
            limitHeaders('query_scalar_public', 300, 0, 4),
          )
        : json(200, { ok: true }),
    );
    const t0 = clock.now();
    expect(
      await client.request({ method: 'POST', path: '/api/v2/query/scalar', body: {} }),
    ).toEqual({ ok: true });
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1]!.at - t0).toBeGreaterThanOrEqual(4000);
  });

  it('honors Retry-After when there is no reset header', async () => {
    const { f, client, clock } = setup((_c, i) =>
      i === 0 ? json(429, {}, { 'retry-after': '3' }) : json(200, {}),
    );
    const t0 = clock.now();
    await client.request({ method: 'GET', path: '/api/v1/monitor/groups/search' });
    expect(f.calls[1]!.at - t0).toBeGreaterThanOrEqual(3000);
  });

  it('backs off after 5xx and network errors and succeeds', async () => {
    const { f, client, clock } = setup((_c, i) => {
      if (i === 0) return json(503, { errors: ['Service Unavailable'] });
      if (i === 1)
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
      return json(200, { third: true });
    });
    expect(await client.request({ method: 'GET', path: '/api/v1/query' })).toEqual({ third: true });
    expect(f.calls).toHaveLength(3);
    expect(clock.sleeps.length).toBe(2);
  });

  it('gives up after 3 tries with a DatadogError', async () => {
    const { f, client } = setup(() => json(502, 'bad gateway'));
    const error = await failure(client.request({ method: 'GET', path: '/api/v1/query' }));
    expect(error).toBeInstanceOf(DatadogError);
    expect(error.status).toBe(502);
    expect(error.message).toMatch(/server error \(502\)/);
    expect(f.calls).toHaveLength(3);
  });

  it('reports an unreachable network with status 0', async () => {
    const { client } = setup(() => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    });
    const error = await failure(client.request({ method: 'GET', path: '/api/v1/validate' }));
    expect(error).toBeInstanceOf(DatadogError);
    expect(error.status).toBe(0);
    expect(error.message).toBe(
      "Could not reach Datadog at api.us5.datadoghq.com (ENOTFOUND). Check this computer's network connection.",
    );
  });

  it('times out each try', async () => {
    const { f, client } = setup(
      (call) =>
        new Promise<Response>((_resolve, reject) => {
          call.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
      { timeoutMs: 15 },
    );
    const error = await failure(client.request({ method: 'GET', path: '/api/v1/validate' }));
    expect(error).toBeInstanceOf(DatadogError);
    expect(error.message).toMatch(/did not answer within/);
    expect(f.calls).toHaveLength(3);
  });

  it('does not retry a 400 and passes on what Datadog said', async () => {
    const { f, client } = setup(() =>
      json(400, {
        errors: [{ status: '400', title: 'Bad Request', detail: 'Unknown function: foo' }],
      }),
    );
    const error = await failure(
      client.request({ method: 'POST', path: '/api/v2/query/scalar', body: {} }),
    );
    expect(f.calls).toHaveLength(1);
    expect(error.status).toBe(400);
    expect(error.message).toBe(
      'Datadog rejected the query (400). Datadog said: Unknown function: foo',
    );
    expect(error.details).toEqual(['Unknown function: foo']);
  });

  it('honors the caller signal', async () => {
    const { client } = setup(
      (call) =>
        new Promise<Response>((_r, reject) =>
          call.signal?.addEventListener('abort', () => reject(new DOMException('a', 'AbortError'))),
        ),
    );
    const controller = new AbortController();
    const pending = client.request({
      method: 'GET',
      path: '/api/v1/hosts',
      signal: controller.signal,
    });
    controller.abort();
    const error = await failure(pending);
    expect(error.name).toBe('AbortError');

    const already = new AbortController();
    already.abort();
    const error2 = await failure(
      client.request({ method: 'GET', path: '/api/v1/hosts', signal: already.signal }),
    );
    expect(error2.name).toBe('AbortError');
  });
});

describe('sharing and caching', () => {
  it('shares identical requests in flight', async () => {
    const gate = deferred();
    const { f, client } = setup(async () => {
      await gate.promise;
      return json(200, { n: 1 });
    });
    const req = { method: 'POST' as const, path: '/api/v2/query/scalar', body: { q: 'a' } };
    const a = client.request(req);
    const b = client.request({ ...req, body: { q: 'a' } });
    const c = client.request({ ...req, body: { q: 'b' } });
    gate.resolve();
    const [ra, rb] = await Promise.all([a, b, c]);
    expect(f.calls).toHaveLength(2);
    expect(ra).toEqual({ n: 1 });
    expect(rb).toEqual({ n: 1 });
    expect(ra).not.toBe(rb);
  });

  it('keeps a shared request going when one caller cancels', async () => {
    const gate = deferred();
    const { f, client } = setup(async () => {
      await gate.promise;
      return json(200, { kept: true });
    });
    const controller = new AbortController();
    const a = client.request({ method: 'GET', path: '/api/v1/slo', signal: controller.signal });
    const b = client.request({
      method: 'GET',
      path: '/api/v1/slo',
      signal: new AbortController().signal,
    });
    controller.abort();
    gate.resolve();
    await expect(a).rejects.toThrow();
    expect(await b).toEqual({ kept: true });
    expect(f.calls).toHaveLength(1);
  });

  it('serves a finished identical request from memory for cacheMs', async () => {
    const { f, client, clock } = setup((_c, i) => json(200, { i }));
    const req = { method: 'GET' as const, path: '/api/v1/dashboard', cacheMs: 1000 };
    expect(await client.request(req)).toEqual({ i: 0 });
    clock.advance(500);
    expect(await client.request(req)).toEqual({ i: 0 });
    expect(f.calls).toHaveLength(1);
    clock.advance(600);
    expect(await client.request(req)).toEqual({ i: 1 });
    // Without cacheMs, a request always goes to Datadog.
    expect(await client.request({ method: 'GET', path: '/api/v1/dashboard' })).toEqual({ i: 2 });
  });
});

describe('error messages', () => {
  it('names the missing permission on a 403', async () => {
    const { client } = setup(() =>
      json(403, { errors: ['Forbidden: this key is missing the logs_read_data permission'] }),
    );
    const error = await failure(
      client.request({ method: 'POST', path: '/api/v2/logs/events/search', body: {} }),
    );
    expect(error.status).toBe(403);
    expect(error.message).toMatch(
      /^The application key is missing the logs_read_data permission\./,
    );
  });

  it('says a 403 is about permissions when Datadog does not name one', async () => {
    const { client } = setup(() => json(403, { errors: ['Forbidden'] }));
    const error = await failure(client.request({ method: 'GET', path: '/api/v1/slo' }));
    expect(error.message).toBe(
      'Datadog refused this request (403). The application key may be missing a permission it needs.',
    );
  });

  it('finds permission names in the shapes Datadog uses', () => {
    expect(
      missingPermission(['Failed permission authorization checks: requires monitors_read']),
    ).toBe('monitors_read');
    expect(missingPermission(['You need the timeseries_query permission.'])).toBe(
      'timeseries_query',
    );
    expect(missingPermission(['Forbidden'])).toBeUndefined();
  });

  it('never puts a key in a message, the details, or the client object', async () => {
    const echo = `bad key ${API_KEY} and ${APP_KEY}`;
    const responses = [
      () => json(403, { errors: [echo] }),
      () => json(400, { errors: [{ detail: echo }] }),
      () => json(401, echo),
      () => {
        throw Object.assign(new TypeError(`fetch failed ${API_KEY}`), {
          cause: { code: 'ECONNRESET' },
        });
      },
    ];
    for (const respond of responses) {
      const { client } = setup(respond);
      const error = await failure(client.request({ method: 'GET', path: '/api/v1/validate' }));
      expect(error).toBeInstanceOf(DatadogError);
      noKeys(error.message);
      noKeys(JSON.stringify(error.details));
      noKeys(String(error.stack));
      noKeys(inspect(error, { depth: 5 }));
      noKeys(JSON.stringify(error));
      noKeys(inspect(client, { depth: 5, showHidden: true }));
      noKeys(JSON.stringify(client));
    }
  });

  it('scrubs every secret from text', () => {
    expect(scrub(`x ${API_KEY} y ${API_KEY}`, [API_KEY])).toBe('x [redacted] y [redacted]');
  });
});
