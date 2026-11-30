import type {
  Board,
  DashboardSummary,
  DatadogSite,
  LaunchOptions,
  TimeframeId,
  WidgetResult,
} from '../shared/model';

/** A Datadog API failure, already reduced to what the wall can say about it. */
export class DatadogError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Datadog's own error strings, when it sent any. */
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'DatadogError';
  }
}

export interface DatadogRequest {
  method: 'GET' | 'POST';
  /** Path under https://api.<site>, for example "/api/v2/query/timeseries". */
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /**
   * Serve an identical request from memory when one finished within this many
   * ms. Identical requests already in flight are always shared.
   */
  cacheMs?: number;
  signal?: AbortSignal;
}

/**
 * The only way the server talks to Datadog. It adds the keys, queues requests
 * per rate-limit bucket using the X-RateLimit headers, retries 429 and 5xx,
 * and throws `DatadogError` for everything else.
 */
export interface DatadogClient {
  readonly site: DatadogSite;
  request<T = unknown>(request: DatadogRequest): Promise<T>;
}

export interface ResolveRequest {
  dashboardId: string;
  widgetId: string;
  timeframe: TimeframeId;
  /** Template variable values by name. A missing name uses the dashboard default. */
  variables: Record<string, string[]>;
  signal?: AbortSignal;
}

/**
 * Where boards and widget data come from. The live source reads Datadog; the
 * demo source generates data. The HTTP layer only knows this interface.
 */
export interface DataSource {
  listDashboards(): Promise<DashboardSummary[]>;
  getBoard(id: string): Promise<Board>;
  /** Never rejects: a failure is returned as `{ ok: false }`. */
  resolveWidget(request: ResolveRequest): Promise<WidgetResult>;
}

export interface StoredKeys {
  site: DatadogSite;
  apiKey: string;
  appKey: string;
}

/** Where the keys are kept between runs. The desktop app supplies an encrypted one. */
export interface KeyStore {
  load(): Promise<StoredKeys | undefined>;
  save(keys: StoredKeys): Promise<void>;
  clear(): Promise<void>;
}

export interface ServerOptions {
  /** Default 4680. 0 picks a free port. */
  port?: number;
  /** Default 127.0.0.1. */
  host?: string;
  /** Start on the built-in demo boards. */
  demo?: boolean;
  /** Default: a file in the user's config directory, readable only by them. */
  keyStore?: KeyStore;
  launch?: LaunchOptions;
  desktop?: boolean;
  /** Directory of the built web app. Default: ../web next to the server bundle. */
  webRoot?: string;
}

export interface RunningServer {
  /** For example "http://127.0.0.1:4680". */
  url: string;
  port: number;
  close(): Promise<void>;
}
