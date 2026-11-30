import type { Series, TimeRange } from '../../shared/model';
import type { ResolveContext } from './context';
import {
  parseLegacy,
  parseScalar,
  parseTimeseries,
  reduce,
  scopeKeys,
  scopeValues,
  bucketStep,
  type ScalarTable,
} from './parse';
import {
  legacyQueryParams,
  requestShape,
  scalarBody,
  timeseriesBody,
  topReducer,
  describeLegacy,
} from './queries';
import type { RawRequest } from './raw';
import { palette } from './style';
import { intervalFor } from './timewindow';

/** Cache identical Datadog queries for a few seconds, so widgets sharing a query share one call. */
const QUERY_CACHE_MS = 10_000;

export interface SeriesResult {
  series: Series[];
  interval?: number;
}

/** Fetches one widget request as time series, whatever its query shape. */
export async function fetchSeries(
  context: ResolveContext,
  request: RawRequest,
  requestIndex: number,
  options: { range?: TimeRange; nameFormulas?: boolean } = {},
): Promise<SeriesResult> {
  const range = options.range ?? context.range;
  const display =
    request.display_type === 'bars' ? 'bars' : request.display_type === 'area' ? 'area' : 'line';
  const shape = requestShape(request);

  if (shape.kind === 'legacy_q') {
    const response = await context.call<unknown>({
      method: 'GET',
      path: '/api/v1/query',
      query: legacyQueryParams(shape.q, range),
      cacheMs: QUERY_CACHE_MS,
    });
    const list = parseLegacy(response, request, options.nameFormulas ?? false);
    const lineType = request.style?.line_type;
    const lineWidth = request.style?.line_width;
    const series: Series[] = list.map((item) => ({
      key: `${requestIndex}|${item.expression || item.scope}`,
      label: item.label,
      display,
      palette: palette(request.style?.palette),
      group: requestIndex,
      lineStyle: lineType === 'dashed' || lineType === 'dotted' ? lineType : 'solid',
      lineWidth: lineWidth === 'thin' || lineWidth === 'thick' ? lineWidth : 'normal',
      ...(item.unit ? { unit: item.unit } : {}),
      points: item.points,
    }));
    const interval = bucketStep(list[0]?.points.map(([time]) => time) ?? []);
    return { series, ...(interval ? { interval } : {}) };
  }

  const interval = intervalFor(range, display);
  const response = await context.call<unknown>({
    method: 'POST',
    path: '/api/v2/query/timeseries',
    body: timeseriesBody(shape.queries, shape.formulas, range, interval),
    cacheMs: QUERY_CACHE_MS,
  });
  const parsed = parseTimeseries(response, {
    request,
    requestIndex,
    queries: shape.queries,
    formulas: shape.formulas,
    nameFormulas: options.nameFormulas ?? shape.formulas.length > 1,
  });
  return { series: parsed.series, interval: parsed.interval ?? interval };
}

/** Fetches one widget request as a scalar table, whatever its query shape. */
export async function fetchScalar(
  context: ResolveContext,
  request: RawRequest,
  options: { range?: TimeRange; aggregator?: string; legacyAggregator?: string } = {},
): Promise<ScalarTable> {
  const range = options.range ?? context.range;
  const shape = requestShape(request);

  if (shape.kind === 'legacy_q') {
    const response = await context.call<unknown>({
      method: 'GET',
      path: '/api/v1/query',
      query: legacyQueryParams(shape.q, range),
      cacheMs: QUERY_CACHE_MS,
    });
    const list = parseLegacy(response, request);
    const aggregator =
      request.aggregator ?? topReducer(shape.q) ?? options.legacyAggregator ?? 'avg';
    const groupNames = scopeKeys(list.find((item) => item.tags.length > 0)?.tags ?? []);
    const multiple =
      new Set(list.map((item) => item.expression)).size > 1 && groupNames.length === 0;
    const name = request.alias ?? describeLegacy(shape.q);
    return {
      groupNames: multiple ? ['series'] : groupNames,
      columns: [
        {
          name: shape.q,
          label: name,
          formulaIndex: 0,
          ...(list[0]?.unit ? { unit: list[0].unit } : {}),
        },
      ],
      rows: list.map((item) => ({
        groups: multiple ? [item.label] : scopeValues(item.tags),
        values: [reduce(item.points, aggregator)],
      })),
    };
  }

  const response = await context.call<unknown>({
    method: 'POST',
    path: '/api/v2/query/scalar',
    body: scalarBody(shape.queries, shape.formulas, range, options.aggregator ?? 'avg'),
    cacheMs: QUERY_CACHE_MS,
  });
  return parseScalar(response, shape.formulas, shape.queries);
}
