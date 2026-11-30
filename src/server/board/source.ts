import type { DashboardSummary, WidgetData, WidgetResult } from '../../shared/model';
import { type DatadogClient, DatadogError, type DataSource, type ResolveRequest } from '../types';
import { createCall, type ResolveContext } from './context';
import { EndpointError, UnsupportedError, errorRefresh, toWidgetError } from './errors';
import { indexDashboard, type NormalizedDashboard } from './normalize';
import type { RawDashboard, RawDefinition } from './raw';
import { isObject } from './raw';
import { resolveChange } from './resolvers/change';
import { resolveCheck } from './resolvers/check';
import { resolveGeomap } from './resolvers/geomap';
import { resolveHostmap } from './resolvers/hostmap';
import { resolveMonitors } from './resolvers/monitors';
import { resolveRanked } from './resolvers/ranked';
import { resolveSeries } from './resolvers/series';
import { resolveSlo } from './resolvers/slo';
import { resolveStream } from './resolvers/stream';
import { resolveTable } from './resolvers/table';
import { resolveValue } from './resolvers/value';
import { refreshFor, windowFor } from './timewindow';
import { substituteDeep, variableValues } from './variables';

/** How long a dashboard definition is reused before it is fetched again. */
export const DEFINITION_TTL = 60_000;

const RESOLVERS: Partial<Record<string, (context: ResolveContext) => Promise<WidgetData>>> = {
  timeseries: resolveSeries,
  heatmap: resolveSeries,
  distribution: resolveSeries,
  value: resolveValue,
  toplist: resolveRanked,
  pie: resolveRanked,
  treemap: resolveRanked,
  table: resolveTable,
  change: resolveChange,
  geomap: resolveGeomap,
  hostmap: resolveHostmap,
  stream: resolveStream,
  monitors: resolveMonitors,
  slo: resolveSlo,
  check: resolveCheck,
};

interface RawSummary {
  id?: string;
  title?: string;
  description?: string | null;
  layout_type?: string;
  modified_at?: string;
  author_handle?: string;
  author_name?: string | null;
}

function summary(raw: RawSummary): DashboardSummary | undefined {
  if (!raw.id) return undefined;
  const description = raw.description?.trim();
  const author = raw.author_name?.trim() || raw.author_handle?.trim();
  return {
    id: raw.id,
    title: raw.title?.trim() || 'Untitled dashboard',
    ...(description ? { description } : {}),
    layout: raw.layout_type === 'free' ? 'free' : 'ordered',
    ...(raw.modified_at ? { modifiedAt: raw.modified_at } : {}),
    ...(author ? { author } : {}),
  };
}

/** The live data source: boards and widget data read from Datadog. */
export function createLiveSource(client: DatadogClient): DataSource {
  const definitions = new Map<string, { at: number; promise: Promise<NormalizedDashboard> }>();

  function load(id: string, fresh = false): Promise<NormalizedDashboard> {
    const now = Date.now();
    const cached = definitions.get(id);
    if (!fresh && cached && now - cached.at < DEFINITION_TTL) return cached.promise;
    const promise = client
      .request<RawDashboard>({ method: 'GET', path: `/api/v1/dashboard/${encodeURIComponent(id)}` })
      .then((raw) => indexDashboard(raw, id));
    definitions.set(id, { at: now, promise });
    promise.catch(() => {
      if (definitions.get(id)?.promise === promise) definitions.delete(id);
    });
    return promise;
  }

  return {
    async listDashboards() {
      const response = await client.request<{ dashboards?: RawSummary[] }>({
        method: 'GET',
        path: '/api/v1/dashboard',
        query: { filter_deleted: false },
      });
      const list = Array.isArray(response?.dashboards) ? response.dashboards : [];
      return list
        .map(summary)
        .filter((item): item is DashboardSummary => item !== undefined)
        .sort((a, b) => a.title.localeCompare(b.title));
    },

    async getBoard(id) {
      // Opening a board always reads the latest definition.
      try {
        return (await load(id, true)).board;
      } catch (error) {
        if (error instanceof DatadogError && error.status === 404) {
          throw new DatadogError(
            `There is no dashboard with the id "${id}" in this Datadog account. Pick one from the list.`,
            404,
            error.details,
          );
        }
        throw error;
      }
    },

    async resolveWidget(request: ResolveRequest): Promise<WidgetResult> {
      try {
        const dashboard = await load(request.dashboardId);
        const entry = dashboard.entries.get(request.widgetId);
        if (!entry) {
          return {
            ok: false,
            error: {
              code: 'query',
              message: 'This widget is no longer on the dashboard, so reload the board.',
            },
            refreshIn: 5 * 60_000,
          };
        }
        const widget = entry.widget;
        if (widget.type === 'unsupported') throw new UnsupportedError(widget.spec.reason);
        const resolver = RESOLVERS[widget.type];
        if (!widget.needsData || !resolver)
          throw new UnsupportedError('This widget has no data to load.');

        const values = variableValues(dashboard.board.templateVariables, request.variables);
        const definition = substituteDeep(entry.definition, values) as RawDefinition;
        const now = Date.now();
        const range = windowFor(
          isObject(definition.time) ? definition.time : undefined,
          request.timeframe,
          now,
          dashboard.board.defaultTimeframe,
        );
        const context: ResolveContext = {
          widget,
          definition,
          range,
          now,
          call: createCall(client, request.signal),
        };
        const data = await resolver(context);
        const refreshIn =
          widget.type === 'stream' || widget.type === 'monitors' ? 30_000 : refreshFor(range);
        return { ok: true, data, range, fetchedAt: Date.now(), refreshIn };
      } catch (error) {
        // Anything not already tagged came from reading the dashboard definition.
        const tagged =
          error instanceof EndpointError || error instanceof UnsupportedError
            ? error
            : new EndpointError(error, '/api/v1/dashboard');
        const widgetError = toWidgetError(tagged);
        return { ok: false, error: widgetError, refreshIn: errorRefresh(widgetError) };
      }
    },
  };
}

export { normalizeDashboard } from './normalize';
