import type { DatadogSite } from '../../src/shared/model';
import { DatadogError, type DatadogClient, type DatadogRequest } from '../../src/server/types';

type Handler = (request: DatadogRequest) => unknown;

/** A DatadogClient that answers from handlers matched by method and path, and records every call. */
export class FakeClient implements DatadogClient {
  readonly site: DatadogSite = 'datadoghq.com';
  readonly calls: DatadogRequest[] = [];
  private readonly routes: { method: string; path: string | RegExp; handler: Handler }[] = [];

  on(method: 'GET' | 'POST', path: string | RegExp, handler: Handler | unknown): this {
    this.routes.push({
      method,
      path,
      handler:
        typeof handler === 'function' ? (handler as Handler) : () => structuredClone(handler),
    });
    return this;
  }

  async request<T>(request: DatadogRequest): Promise<T> {
    this.calls.push(request);
    const route = [...this.routes]
      .reverse()
      .find(
        (candidate) =>
          candidate.method === request.method &&
          (typeof candidate.path === 'string'
            ? candidate.path === request.path
            : candidate.path.test(request.path)),
      );
    if (!route) throw new DatadogError(`No fake route for ${request.method} ${request.path}`, 404);
    return route.handler(request) as T;
  }

  callsTo(path: string | RegExp): DatadogRequest[] {
    return this.calls.filter((call) =>
      typeof path === 'string' ? call.path === path : path.test(call.path),
    );
  }
}

/** Builds a v2 timeseries response. */
export function timeseriesResponse(
  series: { query_index?: number; group_tags?: string[]; unit?: unknown }[],
  times: number[],
  values: (number | null)[][],
) {
  return {
    data: {
      type: 'timeseries_response',
      attributes: {
        times,
        series: series.map((entry) => ({ query_index: 0, group_tags: [], unit: null, ...entry })),
        values,
      },
    },
  };
}

/** Builds a v2 scalar response. */
export function scalarResponse(
  groups: { name: string; values: string[][] }[],
  numbers: { name: string; values: (number | null)[]; unit?: unknown }[],
) {
  return {
    data: {
      type: 'scalar_response',
      attributes: {
        columns: [
          ...groups.map((group) => ({ type: 'group', ...group })),
          ...numbers.map((number) => ({
            type: 'number',
            name: number.name,
            values: number.values,
            meta: { unit: number.unit ?? null },
          })),
        ],
      },
    },
  };
}

export const UNIT_MS = [
  {
    family: 'time',
    name: 'millisecond',
    plural: 'milliseconds',
    scale_factor: 0.001,
    short_name: 'ms',
    id: 11,
  },
  null,
];
export const UNIT_BYTES_PER_SECOND = [
  { family: 'bytes', name: 'byte', plural: 'bytes', scale_factor: 1, short_name: 'B', id: 2 },
  { family: 'time', name: 'second', plural: 'seconds', scale_factor: 1, short_name: 's', id: 12 },
];
