import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { appVersion, defaultWebRoot } from '../config/paths';
import { createFileKeyStore, keysFromEnv, type EnvKeys } from '../config/keystore';
import { createDatadogClient } from '../datadog/client';
import { scrub } from '../datadog/errors';
import type { DatadogClient, DataSource, RunningServer, ServerOptions, StoredKeys } from '../types';
import { readJsonBody } from './body';
import { streamData } from './data';
import { baseHeaders, HttpError, sendError, sendJson, toHttpError } from './respond';
import { allowedHostNames, checkHost, checkWrite, isWildcardHost } from './security';
import { SessionManager } from './session';
import { createStaticHandler } from './static';
import { isBoardId, parseConnectRequest, parseDataRequest } from './validate';

export const DEFAULT_PORT = 4680;
export const DEFAULT_HOST = '127.0.0.1';

/** What startServer needs beyond its options. Tests pass fakes. */
export interface AppDeps {
  createLiveSource(client: DatadogClient): DataSource;
  createDemoSource(): DataSource;
  createClient?(keys: StoredKeys): DatadogClient;
  /** Default: process.env. */
  env?: NodeJS.ProcessEnv;
  /** Warnings for the terminal. Default: stderr. */
  log?(line: string): void;
  version?: string;
}

interface HandlerOptions {
  session: SessionManager;
  webRoot: string;
  host: string;
  log(line: string): void;
}

const API_ROUTES: Record<string, string[]> = {
  '/api/session': ['GET', 'POST', 'DELETE'],
  '/api/session/demo': ['POST'],
  '/api/dashboards': ['GET'],
  '/api/dashboards/:id': ['GET'],
  '/api/data': ['POST'],
};

/** The request handler on its own, so tests can drive it without a socket. */
export function createRequestHandler(options: HandlerOptions) {
  const { session, log } = options;
  const allowed = allowedHostNames(options.host);
  const serveStatic = createStaticHandler({ root: options.webRoot });
  const streams = new Set<AbortController>();

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const method = req.method ?? 'GET';
    const dashboardMatch = /^\/api\/dashboards\/([^/]+)$/.exec(path);
    const route = dashboardMatch ? '/api/dashboards/:id' : path;
    const methods = API_ROUTES[route];
    if (!methods) throw new HttpError(404, 'not_found', `There is no ${path} endpoint.`);
    if (!methods.includes(method)) {
      throw new HttpError(405, 'method_not_allowed', `${path} does not accept ${method}.`, {
        Allow: methods.join(', '),
      });
    }
    if (method === 'POST' || method === 'DELETE') checkWrite(req);

    if (route === '/api/session') {
      if (method === 'GET') return sendJson(res, 200, await session.session());
      if (method === 'DELETE') {
        await readJsonBody(req);
        return sendJson(res, 200, await session.disconnect());
      }
      const body = parseConnectRequest(await readJsonBody(req));
      return sendJson(res, 200, await session.connect(body));
    }
    if (route === '/api/session/demo') {
      await readJsonBody(req);
      return sendJson(res, 200, await session.useDemo());
    }
    if (route === '/api/dashboards') {
      const source = await session.source();
      return sendJson(res, 200, { dashboards: await source.listDashboards() });
    }
    if (route === '/api/dashboards/:id') {
      let id: string;
      try {
        id = decodeURIComponent(dashboardMatch![1]!);
      } catch {
        id = '';
      }
      if (!isBoardId(id))
        throw new HttpError(400, 'invalid_request', 'That is not a dashboard id.');
      const source = await session.source();
      return sendJson(res, 200, await source.getBoard(id));
    }
    // POST /api/data
    const request = parseDataRequest(await readJsonBody(req));
    const source = await session.source();
    const controller = new AbortController();
    streams.add(controller);
    const onClose = () => {
      if (!res.writableFinished) controller.abort();
    };
    res.on('close', onClose);
    try {
      await streamData(res, source, request, controller.signal, (e) => session.clean(e));
    } finally {
      res.off('close', onClose);
      streams.delete(controller);
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    baseHeaders(res);
    let path = '/';
    try {
      checkHost(req, allowed);
      path = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (path === '/api' || path.startsWith('/api/')) {
        const trimmed = path.length > 5 ? path.replace(/\/+$/, '') : path;
        await api(req, res, trimmed);
      } else {
        await serveStatic(req, res);
      }
    } catch (error) {
      const http = toHttpError(error);
      const message = session.clean(http.message);
      if (http.status >= 500 && http.code === 'internal') {
        log(`${req.method} ${path} failed: ${session.clean(error)}`);
      }
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendError(res, http.status, http.code, message, http.headers);
    }
  }

  return {
    handle,
    /** Stops every data stream in progress. */
    abortAll() {
      for (const controller of streams) controller.abort();
    },
  };
}

/**
 * Starts the server with explicit dependencies. startServer() in app.ts calls
 * this with the real Datadog client and data sources.
 */
export async function startWith(options: ServerOptions, deps: AppDeps): Promise<RunningServer> {
  const env = deps.env ?? process.env;
  const log = deps.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const host = options.host?.trim() || DEFAULT_HOST;
  const port = options.port ?? DEFAULT_PORT;
  const envKeys: EnvKeys = keysFromEnv(env);
  if (envKeys && !envKeys.ok) throw new Error(envKeys.message);

  const createClient =
    deps.createClient ??
    ((keys: StoredKeys) =>
      createDatadogClient({ site: keys.site, apiKey: keys.apiKey, appKey: keys.appKey }));

  const session = new SessionManager(
    {
      keyStore: options.keyStore ?? createFileKeyStore(),
      envKeys,
      createClient,
      createLiveSource: deps.createLiveSource,
      createDemoSource: deps.createDemoSource,
      log: (line) => log(scrub(line, session.secrets())),
    },
    {
      version: deps.version ?? appVersion(),
      desktop: options.desktop ?? false,
      demo: options.demo ?? false,
      launch: options.launch,
    },
  );

  const handler = createRequestHandler({
    session,
    webRoot: options.webRoot ?? defaultWebRoot(),
    host,
    log,
  });

  const server = createServer({ keepAliveTimeout: 5_000 }, (req, res) => {
    void handler.handle(req, res);
  });
  // Body reads have their own limit; a stalled client should not hold a socket forever.
  server.requestTimeout = 60_000;
  server.headersTimeout = 20_000;

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

  const address = server.address() as AddressInfo;
  const urlHost = isWildcardHost(host)
    ? '127.0.0.1'
    : host.includes(':') && !host.startsWith('[')
      ? `[${host}]`
      : host;

  let closing: Promise<void> | undefined;
  return {
    url: `http://${urlHost}:${address.port}`,
    port: address.port,
    close() {
      closing ??= new Promise<void>((resolve) => {
        handler.abortAll();
        server.close(() => resolve());
        server.closeIdleConnections();
        setTimeout(() => server.closeAllConnections(), 1_000).unref();
      });
      return closing;
    },
  };
}
