import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DataLine, Session } from '../../src/shared/model';
import { createMemoryKeyStore } from '../../src/server/config/keystore';
import { startWith } from '../../src/server/http/server';
import type { KeyStore, RunningServer, ServerOptions } from '../../src/server/types';
import {
  API_KEY,
  APP_KEY,
  fakeClientFactory,
  fakeSource,
  JSON_HEADERS,
  raw,
  type RawResponse,
} from './helpers';

let base: string;
let webRoot: string;
const running: RunningServer[] = [];

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'ddw-http-'));
  webRoot = join(base, 'web');
  await mkdir(join(webRoot, 'assets'), { recursive: true });
  await writeFile(join(webRoot, 'index.html'), '<!doctype html><title>wall</title>');
  await writeFile(join(webRoot, 'assets', 'index-B1x9Qz3k.js'), 'console.log(1)');
  await writeFile(join(webRoot, 'assets', 'index-Dm4wXr8p.css'), 'body{}');
  await writeFile(join(webRoot, 'favicon.svg'), '<svg/>');
  await writeFile(join(base, 'secret.txt'), 'TOP SECRET');
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
});

async function start(
  options: Partial<ServerOptions> = {},
  extra: { env?: NodeJS.ProcessEnv; keyStore?: KeyStore; delays?: Record<string, number> } = {},
) {
  const live = fakeSource({ delays: extra.delays });
  const demo = fakeSource({
    delays: extra.delays,
    dashboards: [{ id: 'demo-shop', title: 'Demo shop', layout: 'ordered' }],
  });
  const clients = fakeClientFactory({ apiKey: API_KEY, appKey: APP_KEY });
  const keyStore = extra.keyStore ?? createMemoryKeyStore();
  const logs: string[] = [];
  const server = await startWith(
    { port: 0, webRoot, keyStore, ...options },
    {
      createLiveSource: () => live.source,
      createDemoSource: () => demo.source,
      createClient: clients.factory,
      env: extra.env ?? {},
      log: (line) => logs.push(line),
      version: '9.9.9',
    },
  );
  running.push(server);
  const call = (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<RawResponse> =>
    raw(server.url, method, path, {
      headers: { ...(method === 'GET' ? {} : JSON_HEADERS), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { server, live, demo, keyStore, logs, call, clients };
}

const parse = <T>(r: RawResponse) => JSON.parse(r.body) as T;

describe('session routes', () => {
  it('starts disconnected and refuses data routes with not_connected', async () => {
    const { call } = await start();
    const session = parse<Session>(await call('GET', '/api/session'));
    expect(session).toEqual({ connected: false, demo: false, desktop: false, version: '9.9.9' });
    for (const [method, path, body] of [
      ['GET', '/api/dashboards'],
      ['GET', '/api/dashboards/abc-def-ghi'],
      [
        'POST',
        '/api/data',
        { dashboardId: 'abc-def-ghi', timeframe: '1h', variables: {}, widgetIds: ['w1'] },
      ],
    ] as const) {
      const r = await call(method, path, body);
      expect(r.status).toBe(401);
      expect(parse<{ error: { code: string } }>(r).error.code).toBe('not_connected');
    }
  });

  it('passes launch options and the desktop flag through', async () => {
    const { call } = await start({
      desktop: true,
      launch: { dashboardId: 'abc-def-ghi', theme: 'light' },
    });
    const session = parse<Session>(await call('GET', '/api/session'));
    expect(session.desktop).toBe(true);
    expect(session.launch).toEqual({ dashboardId: 'abc-def-ghi', theme: 'light' });
  });

  it('connects with keys Datadog accepts, saves them, and never echoes them', async () => {
    const { call, keyStore } = await start();
    const r = await call('POST', '/api/session', {
      site: 'us5.datadoghq.com',
      apiKey: ` ${API_KEY}\n`,
      appKey: APP_KEY,
    });
    expect(r.status).toBe(200);
    expect(r.body).not.toContain(API_KEY);
    expect(r.body).not.toContain(APP_KEY);
    expect(parse<Session>(r)).toMatchObject({
      connected: true,
      demo: false,
      site: 'us5.datadoghq.com',
      keySource: 'stored',
    });
    expect(await keyStore.load()).toEqual({
      site: 'us5.datadoghq.com',
      apiKey: API_KEY,
      appKey: APP_KEY,
    });

    const list = await call('GET', '/api/dashboards');
    expect(list.status).toBe(200);
    expect(parse<{ dashboards: unknown[] }>(list).dashboards).toHaveLength(2);
    const board = await call('GET', '/api/dashboards/abc-def-ghi');
    expect(parse<{ widgets: unknown[] }>(board).widgets).toHaveLength(4);
    for (const res of [list, board, await call('GET', '/api/session')]) {
      expect(res.body).not.toContain(API_KEY);
      expect(res.body).not.toContain(APP_KEY);
    }

    const gone = await call('DELETE', '/api/session');
    expect(parse<Session>(gone)).toMatchObject({ connected: false, demo: false });
    expect(await keyStore.load()).toBeUndefined();
  });

  it('answers 401 invalid_keys for a wrong API key or application key', async () => {
    const { call, keyStore } = await start();
    const badApi = await call('POST', '/api/session', {
      site: 'datadoghq.com',
      apiKey: 'ffffffffffffffffffffffffffffffff',
      appKey: APP_KEY,
    });
    expect(badApi.status).toBe(401);
    const e1 = parse<{ error: { code: string; message: string } }>(badApi).error;
    expect(e1.code).toBe('invalid_keys');
    expect(e1.message).toMatch(/API key on datadoghq\.com/);
    expect(badApi.body).not.toContain(APP_KEY);

    const badApp = await call('POST', '/api/session', {
      site: 'datadoghq.com',
      apiKey: API_KEY,
      appKey: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    });
    expect(badApp.status).toBe(401);
    expect(parse<{ error: { message: string } }>(badApp).error.message).toMatch(/application key/);
    expect(badApp.body).not.toContain(API_KEY);
    expect(await keyStore.load()).toBeUndefined();
  });

  it('validates the connect body', async () => {
    const { call } = await start();
    const r1 = await call('POST', '/api/session', {
      site: 'example.com',
      apiKey: 'a',
      appKey: 'b',
    });
    expect(r1.status).toBe(400);
    expect(r1.body).toMatch(/Choose a Datadog site/);
    const r2 = await call('POST', '/api/session', {
      site: 'datadoghq.com',
      apiKey: '',
      appKey: 'b',
    });
    expect(parse<{ error: { message: string } }>(r2).error.message).toBe('Enter the API key.');
    const r3 = await raw(running[0]!.url, 'POST', '/api/session', {
      headers: JSON_HEADERS,
      body: '{x',
    });
    expect(r3.status).toBe(400);
    expect(parse<{ error: { code: string } }>(r3).error.code).toBe('invalid_json');
  });

  it('switches to demo boards without keys, and DELETE leaves demo mode', async () => {
    const { call } = await start();
    const s = parse<Session>(await call('POST', '/api/session/demo'));
    expect(s).toMatchObject({ connected: false, demo: true });
    const list = parse<{ dashboards: { id: string }[] }>(await call('GET', '/api/dashboards'));
    expect(list.dashboards.map((d) => d.id)).toEqual(['demo-shop']);
    const missing = await call('GET', '/api/dashboards/nope-nope');
    expect(missing.status).toBe(404);
    expect(parse<{ error: { code: string } }>(missing).error.code).toBe('not_found');
    expect(parse<Session>(await call('DELETE', '/api/session')).demo).toBe(false);
  });

  it('starts in demo mode with --demo', async () => {
    const { call } = await start({ demo: true });
    expect(parse<Session>(await call('GET', '/api/session')).demo).toBe(true);
  });

  it('prefers environment keys and will not forget them', async () => {
    const stored = createMemoryKeyStore({
      site: 'datadoghq.eu',
      apiKey: 'x'.repeat(32),
      appKey: 'y'.repeat(40),
    });
    const { call, clients } = await start(
      {},
      {
        env: { DD_API_KEY: API_KEY, DD_APP_KEY: APP_KEY, DD_SITE: 'us3.datadoghq.com' },
        keyStore: stored,
      },
    );
    const s = parse<Session>(await call('GET', '/api/session'));
    expect(s).toMatchObject({
      connected: true,
      keySource: 'environment',
      site: 'us3.datadoghq.com',
    });
    expect(clients.built.every((k) => k.apiKey === API_KEY)).toBe(true);
    const del = await call('DELETE', '/api/session');
    expect(del.status).toBe(409);
    expect(parse<{ error: { code: string; message: string } }>(del).error).toMatchObject({
      code: 'keys_from_environment',
    });
    expect(del.body).toMatch(/environment/);
    const post = await call('POST', '/api/session', {
      site: 'datadoghq.com',
      apiKey: API_KEY,
      appKey: APP_KEY,
    });
    expect(post.status).toBe(409);
    expect((await stored.load())?.site).toBe('datadoghq.eu');
  });

  it('reports environment keys Datadog rejects as not connected', async () => {
    const { call, logs } = await start(
      {},
      { env: { DD_API_KEY: 'b'.repeat(32), DD_APP_KEY: APP_KEY } },
    );
    const s = parse<Session>(await call('GET', '/api/session'));
    expect(s).toMatchObject({ connected: false, keySource: 'environment' });
    const r = await call('GET', '/api/dashboards');
    expect(r.status).toBe(401);
    expect(r.body).toMatch(/DD_API_KEY and DD_APP_KEY/);
    expect(logs.join('\n')).not.toContain('b'.repeat(32));
  });

  it('loads stored keys at start', async () => {
    const { call } = await start(
      {},
      {
        keyStore: createMemoryKeyStore({
          site: 'ap1.datadoghq.com',
          apiKey: API_KEY,
          appKey: APP_KEY,
        }),
      },
    );
    expect(parse<Session>(await call('GET', '/api/session'))).toMatchObject({
      connected: true,
      keySource: 'stored',
      site: 'ap1.datadoghq.com',
    });
  });
});

describe('POST /api/data', () => {
  const body = (widgetIds: string[]) => ({
    dashboardId: 'demo-shop',
    timeframe: '4h',
    variables: { env: ['prod'] },
    widgetIds,
  });

  it('streams one NDJSON line per widget in the order they settle', async () => {
    const { call, demo } = await start({ demo: true }, { delays: { w1: 80, w2: 5, w3: 40 } });
    const r = await call('POST', '/api/data', body(['w1', 'w2', 'w3', 'w2']));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/x-ndjson; charset=utf-8');
    const lines = r.body
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as DataLine);
    expect(lines.map((l) => l.widgetId)).toEqual(['w2', 'w3', 'w1']);
    expect(lines[0]!.result).toMatchObject({ ok: true, data: { kind: 'value', value: 102 } });
    expect(demo.started[0]).toMatchObject({
      dashboardId: 'demo-shop',
      timeframe: '4h',
      variables: { env: ['prod'] },
    });
  });

  it('caps how many widgets resolve at once', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `w${i + 1}`);
    // Each widget takes far longer than the wait below, so a busy machine
    // cannot let a second round start before the count is read.
    const delays = Object.fromEntries(ids.map((id) => [id, 250]));
    const { call, demo } = await start({ demo: true }, { delays });
    const pending = call('POST', '/api/data', body(ids));
    await new Promise((r) => setTimeout(r, 60));
    expect(demo.started.length).toBe(12);
    const r = await pending;
    expect(r.body.trim().split('\n')).toHaveLength(30);
  });

  it('writes a line before the slow widgets finish and stops when the client leaves', async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `w${i + 1}`);
    const delays: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 2000]));
    delays.w1 = 5;
    const { server, demo } = await start({ demo: true }, { delays });
    const first = await new Promise<string>((resolve, reject) => {
      const req = httpRequest(
        `${server.url}/api/data`,
        { method: 'POST', headers: JSON_HEADERS },
        (res) => {
          res.once('data', (chunk: Buffer) => {
            resolve(chunk.toString());
            req.destroy();
          });
        },
      );
      req.on('error', () => undefined);
      req.end(JSON.stringify(body(ids)));
      setTimeout(() => reject(new Error('no first line')), 1500);
    });
    expect(JSON.parse(first.trim()).widgetId).toBe('w1');
    await new Promise((r) => setTimeout(r, 50));
    // 12 started at first, one more replaced w1; then the client left.
    expect(demo.started.length).toBe(13);
    expect(demo.aborted.length).toBe(12);
  });

  it('validates the body', async () => {
    const { call } = await start({ demo: true });
    const cases = [
      [{ ...body(['w1']), timeframe: '5m' }, /timeframe must be one of/],
      [{ ...body(['w1']), dashboardId: '../etc' }, /dashboardId/],
      [{ ...body(['w1']), widgetIds: 'w1' }, /widgetIds/],
      [{ ...body(['w1']), variables: { env: 'prod' } }, /variables.env/],
      [[], /Send a data request/],
    ] as const;
    for (const [payload, message] of cases) {
      const r = await call('POST', '/api/data', payload);
      expect(r.status).toBe(400);
      expect(r.body).toMatch(message);
    }
  });
});

describe('request checks', () => {
  it('refuses a Host header that is not this server', async () => {
    const { server } = await start();
    const port = String(server.port);
    for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.2.nip.io']) {
      const r = await raw(server.url, 'GET', '/api/session', { headers: { Host: host } });
      expect(r.status).toBe(403);
      expect(r.body).toMatch(/host_not_allowed/);
    }
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, 'localhost']) {
      const r = await raw(server.url, 'GET', '/api/session', { headers: { Host: host } });
      expect(r.status).toBe(200);
    }
  });

  it('accepts the configured --host name', async () => {
    const { server } = await start({ host: '127.0.0.1' });
    const r = await raw(server.url, 'GET', '/', { headers: { Host: '127.0.0.1' } });
    expect(r.status).toBe(200);
  });

  it('checks Origin and Content-Type on POST and DELETE', async () => {
    const { server, call } = await start();
    const host = `127.0.0.1:${server.port}`;
    const evil = await call('POST', '/api/session/demo', undefined, {
      Origin: 'http://evil.example',
    });
    expect(evil.status).toBe(403);
    expect(evil.body).toMatch(/origin_not_allowed/);
    const otherPort = await call('DELETE', '/api/session', undefined, {
      Origin: 'http://127.0.0.1:1',
    });
    expect(otherPort.status).toBe(403);
    const nullOrigin = await call('POST', '/api/session/demo', undefined, { Origin: 'null' });
    expect(nullOrigin.status).toBe(403);
    const same = await call('POST', '/api/session/demo', undefined, { Origin: `http://${host}` });
    expect(same.status).toBe(200);
    const form = await raw(server.url, 'POST', '/api/session/demo', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'a=1',
    });
    expect(form.status).toBe(415);
    const none = await raw(server.url, 'DELETE', '/api/session');
    expect(none.status).toBe(415);
  });

  it('limits the body size', async () => {
    const { server } = await start({ demo: true });
    const big = JSON.stringify({ widgetIds: ['x'.repeat(300 * 1024)] });
    const r = await raw(server.url, 'POST', '/api/data', { headers: JSON_HEADERS, body: big });
    expect(r.status).toBe(413);
  });

  it('answers unknown API paths and wrong methods as JSON', async () => {
    const { call } = await start();
    const r = await call('GET', '/api/nothing');
    expect(r.status).toBe(404);
    expect(parse<{ error: { code: string } }>(r).error.code).toBe('not_found');
    const m = await call('PUT', '/api/session', {});
    expect(m.status).toBe(405);
    expect(m.headers.allow).toBe('GET, POST, DELETE');
  });
});

describe('static files', () => {
  it('serves files with content types and caching', async () => {
    const { server } = await start();
    const index = await raw(server.url, 'GET', '/');
    expect(index.status).toBe(200);
    expect(index.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(index.headers['cache-control']).toBe('no-cache');
    const js = await raw(server.url, 'GET', '/assets/index-B1x9Qz3k.js');
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const css = await raw(server.url, 'GET', '/assets/index-Dm4wXr8p.css');
    expect(css.headers['content-type']).toBe('text/css; charset=utf-8');
    const svg = await raw(server.url, 'GET', '/favicon.svg');
    expect(svg.headers['content-type']).toBe('image/svg+xml');
    expect(svg.headers['cache-control']).toBe('public, max-age=3600');
    const again = await raw(server.url, 'GET', '/favicon.svg', {
      headers: { 'If-None-Match': String(svg.headers.etag) },
    });
    expect(again.status).toBe(304);
    const head = await raw(server.url, 'HEAD', '/');
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
  });

  it('falls back to index.html for app routes and 404s missing files', async () => {
    const { server } = await start();
    const route = await raw(server.url, 'GET', '/board/abc-def-ghi');
    expect(route.status).toBe(200);
    expect(route.body).toContain('<title>wall</title>');
    const missing = await raw(server.url, 'GET', '/assets/gone-12345678.js');
    expect(missing.status).toBe(404);
  });

  it('never serves a file outside the web root', async () => {
    const { server } = await start();
    for (const path of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/..%2fsecret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/%2e%2e%5csecret.txt',
      '/assets/%00.js',
    ]) {
      const r = await raw(server.url, 'GET', path);
      expect(r.body).not.toContain('TOP SECRET');
    }
  });

  it('explains a missing build', async () => {
    const empty = join(base, 'empty');
    await mkdir(empty, { recursive: true });
    const { server } = await start({ webRoot: empty });
    const r = await raw(server.url, 'GET', '/');
    expect(r.status).toBe(503);
    expect(r.body).toMatch(/npm run build:web/);
  });

  it('sends the security headers', async () => {
    const { server } = await start();
    const r = await raw(server.url, 'GET', '/');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(String(r.headers['content-security-policy'])).toMatch(/frame-ancestors 'none'/);
  });
});

describe('listen', () => {
  it('rejects with EADDRINUSE when the port is taken', async () => {
    const { server } = await start();
    const error = await startWith(
      { port: server.port, webRoot, keyStore: createMemoryKeyStore() },
      {
        createLiveSource: () => fakeSource().source,
        createDemoSource: () => fakeSource().source,
        env: {},
      },
    ).catch((e: NodeJS.ErrnoException) => e);
    expect((error as NodeJS.ErrnoException).code).toBe('EADDRINUSE');
  });

  it('refuses a bad DD_SITE with a clear message', async () => {
    const error = await startWith(
      { port: 0, webRoot, keyStore: createMemoryKeyStore() },
      {
        createLiveSource: () => fakeSource().source,
        createDemoSource: () => fakeSource().source,
        env: { DD_API_KEY: API_KEY, DD_APP_KEY: APP_KEY, DD_SITE: 'nowhere' },
      },
    ).catch((e: Error) => e);
    expect((error as Error).message).toMatch(/DD_SITE is set to "nowhere"/);
    expect((error as Error).message).not.toContain(API_KEY);
  });
});
