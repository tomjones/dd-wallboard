import type { ConnectRequest, LaunchOptions, Session } from '../../shared/model';
import { scrub } from '../datadog/errors';
import {
  DatadogError,
  type DatadogClient,
  type DataSource,
  type KeyStore,
  type StoredKeys,
} from '../types';
import type { EnvKeys } from '../config/keystore';
import { HttpError } from './respond';

export interface SessionDeps {
  keyStore: KeyStore;
  /** Keys from DD_API_KEY / DD_APP_KEY, which win over stored keys. */
  envKeys?: EnvKeys;
  createClient(keys: StoredKeys): DatadogClient;
  createLiveSource(client: DatadogClient): DataSource;
  createDemoSource(): DataSource;
  /** Warnings for the terminal. Never given a key. */
  log?(line: string): void;
}

export interface SessionConfig {
  version: string;
  desktop: boolean;
  demo: boolean;
  launch?: LaunchOptions;
}

type Check = 'valid' | 'invalid' | 'unknown';

/** Longest a request waits for the first check of environment keys before treating them as good. */
const ENV_CHECK_WAIT_MS = 8_000;

interface Live {
  keys: StoredKeys;
  source: 'stored' | 'environment';
  client: DatadogClient;
  data?: DataSource;
  /** Environment keys are checked once, on first use. Stored keys were checked when saved. */
  check?: Promise<Check>;
  rejection?: string;
}

/**
 * Which keys are in use, whether the wall is in demo mode, and the data source
 * that follows from both.
 */
export class SessionManager {
  private live?: Live;
  private demo: boolean;
  private demoSource?: DataSource;
  private ready: Promise<void>;

  constructor(
    private readonly deps: SessionDeps,
    private readonly config: SessionConfig,
  ) {
    this.demo = config.demo;
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    const env = this.deps.envKeys;
    if (env?.ok) {
      this.live = this.makeLive(env.keys, 'environment');
      return;
    }
    let stored: StoredKeys | undefined;
    try {
      stored = await this.deps.keyStore.load();
    } catch (error) {
      this.deps.log?.(`Could not read the saved keys: ${this.clean(error)}`);
    }
    if (stored) this.live = this.makeLive(stored, 'stored');
  }

  private makeLive(keys: StoredKeys, source: Live['source']): Live {
    return { keys, source, client: this.deps.createClient(keys) };
  }

  /** Every string that must never leave the server. */
  secrets(): string[] {
    const out: string[] = [];
    if (this.live) out.push(this.live.keys.apiKey, this.live.keys.appKey);
    const env = this.deps.envKeys;
    if (env?.ok) out.push(env.keys.apiKey, env.keys.appKey);
    return out;
  }

  clean(error: unknown, extra: readonly string[] = []): string {
    const text = error instanceof Error ? error.message : String(error);
    return scrub(text, [...this.secrets(), ...extra]);
  }

  private async envCheck(live: Live): Promise<Check> {
    if (live.source !== 'environment') return 'valid';
    if (!live.check) {
      live.check = validateKeys(live.client).then(
        () => 'valid' as const,
        (error: unknown) => {
          if (error instanceof HttpError && error.code === 'invalid_keys') {
            live.rejection = error.message;
            this.deps.log?.(
              `Datadog did not accept DD_API_KEY and DD_APP_KEY. ${this.clean(error)}`,
            );
            return 'invalid' as const;
          }
          // Offline or rate limited: try again next time instead of deciding now.
          live.check = undefined;
          return 'unknown' as const;
        },
      );
    }
    // Offline, the check can take minutes of retries; the page should not wait that long.
    let timer: NodeJS.Timeout | undefined;
    const patience = new Promise<Check>((resolve) => {
      timer = setTimeout(() => resolve('unknown'), ENV_CHECK_WAIT_MS);
      timer.unref?.();
    });
    try {
      return await Promise.race([live.check, patience]);
    } finally {
      clearTimeout(timer);
    }
  }

  async session(): Promise<Session> {
    await this.ready;
    const live = this.live;
    let connected = false;
    if (live) connected = (await this.envCheck(live)) !== 'invalid';
    const session: Session = {
      connected,
      demo: this.demo,
      desktop: this.config.desktop,
      version: this.config.version,
    };
    if (live) {
      session.site = live.keys.site;
      session.keySource = live.source;
    }
    if (this.config.launch && Object.keys(this.config.launch).length > 0) {
      session.launch = { ...this.config.launch };
    }
    return session;
  }

  /** The source the dashboards and data routes read, or a 401 explaining why there is none. */
  async source(): Promise<DataSource> {
    await this.ready;
    if (this.demo) return this.demoData();
    const live = this.live;
    if (live && (await this.envCheck(live)) !== 'invalid') {
      live.data ??= this.deps.createLiveSource(live.client);
      return live.data;
    }
    const message =
      live?.source === 'environment'
        ? `Datadog did not accept the keys in DD_API_KEY and DD_APP_KEY. Fix them and restart dd-wallboard. ${live.rejection ?? ''}`.trim()
        : 'Connect a Datadog API key and application key first, or open the demo.';
    throw new HttpError(401, 'not_connected', message);
  }

  private demoData(): DataSource {
    this.demoSource ??= this.deps.createDemoSource();
    return this.demoSource;
  }

  async connect(request: ConnectRequest): Promise<Session> {
    await this.ready;
    if (this.live?.source === 'environment') {
      throw new HttpError(
        409,
        'keys_from_environment',
        'The keys come from the DD_API_KEY and DD_APP_KEY environment variables. Change them there and restart dd-wallboard.',
      );
    }
    const keys: StoredKeys = { site: request.site, apiKey: request.apiKey, appKey: request.appKey };
    const client = this.deps.createClient(keys);
    try {
      await validateKeys(client);
    } catch (error) {
      if (error instanceof HttpError) {
        throw new HttpError(
          error.status,
          error.code,
          scrub(error.message, [keys.apiKey, keys.appKey]),
          error.headers,
        );
      }
      throw error;
    }
    try {
      await this.deps.keyStore.save(keys);
    } catch (error) {
      throw new HttpError(
        500,
        'save_failed',
        `Datadog accepted the keys, but saving them failed: ${this.clean(error, [keys.apiKey, keys.appKey])}`,
      );
    }
    this.live = { keys, source: 'stored', client };
    this.demo = false;
    return this.session();
  }

  async useDemo(): Promise<Session> {
    await this.ready;
    this.demoData();
    this.demo = true;
    return this.session();
  }

  async disconnect(): Promise<Session> {
    await this.ready;
    if (this.live?.source === 'environment') {
      if (this.demo) {
        // The keys cannot be forgotten, but leaving the demo still can.
        this.demo = false;
        return this.session();
      }
      throw new HttpError(
        409,
        'keys_from_environment',
        'The keys come from the DD_API_KEY and DD_APP_KEY environment variables, so dd-wallboard cannot forget them. Unset them and restart to disconnect.',
      );
    }
    try {
      await this.deps.keyStore.clear();
    } catch (error) {
      throw new HttpError(
        500,
        'clear_failed',
        `Could not remove the saved keys: ${this.clean(error)}`,
      );
    }
    this.live = undefined;
    this.demo = false;
    return this.session();
  }
}

/**
 * Checks both keys: /api/v1/validate accepts or refuses the API key, then
 * listing dashboards needs the application key.
 */
export async function validateKeys(client: DatadogClient): Promise<void> {
  const site = client.site;
  try {
    const answer = await client.request<{ valid?: boolean }>({
      method: 'GET',
      path: '/api/v1/validate',
    });
    if (answer && answer.valid === false) throw new DatadogError('invalid', 403);
  } catch (error) {
    if (error instanceof DatadogError && (error.status === 401 || error.status === 403)) {
      throw new HttpError(
        401,
        'invalid_keys',
        `Datadog did not accept the API key on ${site}. Check the key, and check that your Datadog account is on ${site}.`,
      );
    }
    throw reachError(error);
  }
  try {
    await client.request({ method: 'GET', path: '/api/v1/dashboard', cacheMs: 60_000 });
  } catch (error) {
    if (error instanceof DatadogError && error.status === 403) {
      const scope = /missing the (\S+) permission/.exec(error.message)?.[1];
      throw new HttpError(
        401,
        'invalid_keys',
        scope
          ? `Datadog accepted the API key, but the application key is missing the ${scope} permission. Add it to the key in Datadog, or use another application key.`
          : 'Datadog accepted the API key but not the application key. Check that the application key is complete and belongs to the same organization.',
      );
    }
    if (error instanceof DatadogError && error.status === 401) {
      throw new HttpError(
        401,
        'invalid_keys',
        'Datadog did not accept the application key. Check that it is complete and belongs to the same organization.',
      );
    }
    throw reachError(error);
  }
}

function reachError(error: unknown): HttpError {
  if (error instanceof DatadogError) {
    if (error.status === 0) return new HttpError(502, 'datadog_unreachable', error.message);
    if (error.status === 429) {
      return new HttpError(503, 'rate_limited', error.message, { 'Retry-After': '10' });
    }
    return new HttpError(502, 'datadog_error', error.message);
  }
  if (error instanceof HttpError) return error;
  return new HttpError(500, 'internal', error instanceof Error ? error.message : String(error));
}
