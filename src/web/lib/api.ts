/**
 * The web app's only way to the server. Every call goes to our own /api; the
 * server holds the keys and talks to Datadog.
 */
import type {
  ApiError,
  Board,
  ConnectRequest,
  DashboardSummary,
  DataLine,
  DataRequest,
  Session,
} from '../../shared/model';
import { readNdjson } from './ndjson';

/** A failed /api call, with the server's code and message when it sent them. */
export class ApiFailure extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    readonly code: string,
    message: string,
    /** Seconds, from Retry-After. */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }

  /** True when the server itself is down or unreachable, rather than refusing. */
  get unreachable(): boolean {
    return this.status === 0 || (this.status >= 500 && this.code === 'http_error');
  }
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function failureFrom(res: Response): Promise<ApiFailure> {
  const retry = Number(res.headers.get('Retry-After'));
  const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : undefined;
  try {
    const body = (await res.json()) as Partial<ApiError>;
    if (body.error?.code) {
      return new ApiFailure(res.status, body.error.code, body.error.message ?? '', retryAfter);
    }
  } catch {
    // Not JSON: a proxy error page or a server that is starting.
  }
  return new ApiFailure(
    res.status,
    'http_error',
    res.statusText || `HTTP ${res.status}`,
    retryAfter,
  );
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiFailure(0, 'unreachable', 'The wallboard server is not answering.');
  }
  if (!res.ok) throw await failureFrom(res);
  return (await res.json()) as T;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The session. The first call retries for a while, because under `npm run dev`
 * the page can load a second or two before the API server listens.
 */
export async function getSession(attempts = 8): Promise<Session> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call<Session>('/api/session');
    } catch (error) {
      const retryable = error instanceof ApiFailure && error.unreachable;
      if (!retryable || attempt >= attempts) throw error;
      await sleep(Math.min(4000, 400 * attempt));
    }
  }
}

export function connect(request: ConnectRequest): Promise<Session> {
  return call<Session>('/api/session', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(request),
  });
}

export function startDemo(): Promise<Session> {
  return call<Session>('/api/session/demo', { method: 'POST', headers: JSON_HEADERS });
}

export function disconnect(): Promise<Session> {
  return call<Session>('/api/session', { method: 'DELETE', headers: JSON_HEADERS });
}

export async function listDashboards(signal?: AbortSignal): Promise<DashboardSummary[]> {
  const body = await call<{ dashboards: DashboardSummary[] }>('/api/dashboards', { signal });
  return body.dashboards;
}

export function getBoard(id: string, signal?: AbortSignal): Promise<Board> {
  return call<Board>(`/api/dashboards/${encodeURIComponent(id)}`, { signal });
}

/**
 * POST /api/data and hand each line to `onLine` as it arrives. Resolves once
 * the stream ends.
 */
export async function streamData(
  request: DataRequest,
  onLine: (line: DataLine) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/data', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiFailure(0, 'unreachable', 'The wallboard server is not answering.');
  }
  if (!res.ok) throw await failureFrom(res);
  if (!res.body) {
    const text = await res.text();
    for (const line of text.split('\n')) if (line.trim()) onLine(JSON.parse(line) as DataLine);
    return;
  }
  try {
    await readNdjson<DataLine>(res.body, onLine, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiFailure(0, 'unreachable', 'The wallboard server stopped answering.');
  }
}

/**
 * Wording for an /api failure, for a person looking at the screen. The
 * server's own message is used when it is specific (it names the dashboard, the
 * missing permission, the site), and this fills in the rest.
 */
export function describeFailure(error: unknown): string {
  if (!(error instanceof ApiFailure)) {
    return error instanceof Error ? error.message : 'Something went wrong.';
  }
  const server = error.message.trim();
  switch (error.code) {
    case 'unreachable':
      return 'The wallboard server is not answering. Check that dd-wallboard is still running.';
    case 'invalid_keys':
      return server || 'Datadog did not accept these keys. Check both keys and the site.';
    case 'forbidden':
      return (
        server ||
        'The application key is missing a permission this needs. Add it to the key in Datadog.'
      );
    case 'host_not_allowed':
    case 'origin_not_allowed':
      return 'The wallboard server refused this page. Open dd-wallboard at the address it printed when it started.';
    case 'not_found':
      return server || 'That dashboard no longer exists in Datadog.';
    case 'invalid_request':
    case 'invalid_json':
      return server || 'The server could not read that request. Reload the page and try again.';
    case 'keys_from_environment':
      return (
        server ||
        'The keys come from the DD_API_KEY and DD_APP_KEY environment variables. Change them there and restart dd-wallboard.'
      );
    case 'save_failed':
      return server || 'Datadog accepted the keys, but saving them on this computer failed.';
    case 'datadog_unreachable':
      return 'Datadog is not answering. Check this computer’s internet connection and try again.';
    case 'datadog_error':
      return server
        ? `Datadog answered with an error: ${server}`
        : 'Datadog answered with an error. Try again in a minute.';
    case 'rate_limited': {
      const wait = error.retryAfter ? ` Try again in ${Math.ceil(error.retryAfter)} seconds.` : '';
      return `Datadog is limiting requests from these keys.${wait || ' Try again in a minute.'}`;
    }
    case 'not_connected':
      return server || 'Connect your Datadog keys first, or open the demo.';
    case 'internal':
      return server
        ? `The wallboard server hit an error: ${server}`
        : 'The wallboard server hit an error. Try again, and restart dd-wallboard if it keeps happening.';
    default:
      return server || `The request failed with status ${error.status}.`;
  }
}
