import type { WidgetError } from '../../shared/model';
import { DatadogError } from '../types';

/** Thrown when a widget, or one of its queries, has no public API. */
export class UnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedError';
  }
}

/** A DatadogError that remembers which endpoint failed, so a 403 can name the permission. */
export class EndpointError extends Error {
  constructor(
    readonly original: unknown,
    readonly path: string,
  ) {
    super(original instanceof Error ? original.message : String(original));
    this.name = 'EndpointError';
  }
}

const PERMISSIONS: [RegExp, string][] = [
  [/^\/api\/v2\/query\//, 'timeseries_query'],
  [/^\/api\/v1\/query/, 'timeseries_query'],
  [/^\/api\/v2\/logs\//, 'logs_read_data'],
  [/^\/api\/v2\/events/, 'events_read'],
  [/^\/api\/v2\/rum\//, 'rum_apps_read'],
  [/^\/api\/v2\/audit\//, 'audit_logs_read'],
  [/^\/api\/v1\/monitor/, 'monitors_read'],
  [/^\/api\/v1\/slo/, 'slos_read'],
  [/^\/api\/v1\/dashboard/, 'dashboards_read'],
  [/^\/api\/v1\/hosts/, 'hosts_read'],
];

function permissionFor(path: string | undefined): string | undefined {
  if (!path) return undefined;
  return PERMISSIONS.find(([pattern]) => pattern.test(path))?.[1];
}

/** Datadog's reason, cut to something that fits on a tile. */
export function shortReason(text: string, max = 140): string {
  let reason = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.:;\s]+$/, '');
  if (reason.length > max) {
    const cut = reason.slice(0, max);
    const space = cut.lastIndexOf(' ');
    reason = `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[,.:;\s]+$/, '')}…`;
  }
  return reason;
}

/** Turns anything a resolver throws into the one sentence the wall shows. */
export function toWidgetError(error: unknown): WidgetError {
  let path: string | undefined;
  let cause = error;
  if (error instanceof EndpointError) {
    path = error.path;
    cause = error.original;
  }
  if (cause instanceof UnsupportedError) return { code: 'unsupported', message: cause.message };
  if (cause instanceof DatadogError) {
    const status = cause.status;
    if (status === 401) {
      return {
        code: 'forbidden',
        message: 'Datadog no longer accepts these keys, so reconnect with valid keys.',
      };
    }
    if (status === 403) {
      const permission = permissionFor(path);
      return {
        code: 'forbidden',
        message: permission
          ? `The application key lacks the ${permission} permission this widget needs.`
          : 'The application key lacks a permission this widget needs.',
      };
    }
    if (status === 429) {
      return {
        code: 'rate_limited',
        message: 'Datadog is limiting requests, so this widget will try again shortly.',
      };
    }
    if (status === 404) {
      return { code: 'query', message: 'Datadog could not find something this widget refers to.' };
    }
    if (status >= 400 && status < 500) {
      const reason = shortReason(
        cause.details.find((detail) => detail.trim() !== '') ?? cause.message,
      );
      return {
        code: 'query',
        message: reason ? `Datadog rejected the query: ${reason}.` : 'Datadog rejected the query.',
      };
    }
    if (status >= 500) {
      return {
        code: 'network',
        message: 'Datadog returned a server error, so this widget will try again shortly.',
      };
    }
    return {
      code: 'network',
      message: 'Datadog could not be reached, so this widget will try again shortly.',
    };
  }
  if (cause instanceof Error && cause.name === 'AbortError') {
    return { code: 'network', message: 'The request to Datadog was cancelled.' };
  }
  if (cause instanceof TypeError && /fetch|network|socket|ENOTFOUND|ECONN/i.test(cause.message)) {
    return {
      code: 'network',
      message: 'Datadog could not be reached, so this widget will try again shortly.',
    };
  }
  const detail = cause instanceof Error ? shortReason(cause.message, 100) : '';
  return {
    code: 'internal',
    message: detail
      ? `This widget could not be read: ${detail}.`
      : 'This widget could not be read.',
  };
}

/** How long to wait before retrying after an error. */
export function errorRefresh(error: WidgetError): number {
  switch (error.code) {
    case 'rate_limited':
      return 60_000;
    case 'network':
      return 30_000;
    case 'unsupported':
      return 30 * 60_000;
    default:
      return 5 * 60_000;
  }
}
