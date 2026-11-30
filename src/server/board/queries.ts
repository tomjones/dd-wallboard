import type { TimeRange } from '../../shared/model';
import { UnsupportedError } from './errors';
import type { RawFormula, RawLegacyEventQuery, RawQuery, RawRequest } from './raw';
import { tidyMetricQuery } from './variables';

/** Legacy request keys, mapped to the v2 events data source that replaces them. */
const LEGACY_EVENT_SOURCES: [keyof RawRequest, string][] = [
  ['log_query', 'logs'],
  ['rum_query', 'rum'],
  ['apm_query', 'spans'],
  ['event_query', 'events'],
  ['security_query', 'security_signals'],
  ['network_query', 'network'],
  ['audit_query', 'audit'],
];

const NO_API_QUERIES: [keyof RawRequest, string][] = [
  ['process_query', 'Live process queries cannot be read through the Datadog API.'],
  ['apm_stats_query', 'APM statistics queries cannot be read through the Datadog API.'],
  ['profile_metrics_query', 'Profiling queries cannot be read through the Datadog API.'],
];

export type RequestShape =
  | { kind: 'formula'; queries: RawQuery[]; formulas: RawFormula[] }
  | { kind: 'legacy_q'; q: string };

const METRIC_SOURCES = new Set(['metrics', 'cloud_cost']);

/** Translates a legacy log_query, rum_query... object to a v2 events query named "q". */
export function translateLegacyEventQuery(
  legacy: RawLegacyEventQuery,
  dataSource: string,
): RawQuery {
  const compute = legacy.compute ?? legacy.multi_compute?.[0] ?? { aggregation: 'count' };
  const aggregation = compute.aggregation ?? 'count';
  const indexes =
    Array.isArray(legacy.indexes) && legacy.indexes.length > 0
      ? legacy.indexes
      : legacy.index
        ? [legacy.index]
        : ['*'];
  const groupBy = (legacy.group_by ?? [])
    .filter((group) => group && group.facet)
    .map((group) => {
      const sort = group.sort ?? {};
      return {
        facet: group.facet,
        limit: group.limit ?? 10,
        sort: {
          aggregation: sort.aggregation ?? aggregation,
          order: sort.order === 'asc' ? 'asc' : 'desc',
          ...(sort.facet ? { metric: sort.facet } : {}),
        },
      };
    });
  return {
    data_source: dataSource,
    name: 'q',
    indexes,
    search: { query: legacy.search?.query ?? '' },
    compute: {
      aggregation,
      ...(compute.facet ? { metric: compute.facet } : {}),
      ...(compute.interval ? { interval: compute.interval } : {}),
    },
    group_by: groupBy,
  };
}

/** What kind of query a widget request holds, translated to a form we can run. */
export function requestShape(request: RawRequest): RequestShape {
  if (Array.isArray(request.queries) && request.queries.length > 0) {
    const queries = request.queries;
    const formulas =
      Array.isArray(request.formulas) && request.formulas.length > 0
        ? request.formulas
        : queries.filter((query) => query.name).map((query) => ({ formula: query.name! }));
    return { kind: 'formula', queries, formulas };
  }
  if (typeof request.q === 'string' && request.q.trim() !== '') {
    return { kind: 'legacy_q', q: request.q };
  }
  for (const [key, dataSource] of LEGACY_EVENT_SOURCES) {
    const legacy = request[key];
    if (legacy && typeof legacy === 'object') {
      const query = translateLegacyEventQuery(legacy as RawLegacyEventQuery, dataSource);
      return {
        kind: 'formula',
        queries: [query],
        formulas: [{ formula: 'q', ...(request.alias ? { alias: request.alias } : {}) }],
      };
    }
  }
  for (const [key, reason] of NO_API_QUERIES) {
    if (request[key]) throw new UnsupportedError(reason);
  }
  throw new UnsupportedError('This widget has a query kind the wallboard cannot read.');
}

/** More points than this in one series is finer than a wall can show. */
export const MAX_POINTS = 300;

function prepareQuery(
  query: RawQuery,
  scalar: boolean,
  aggregator: string,
  window?: { span: number; interval: number },
): RawQuery {
  const copy: RawQuery = { ...query };
  const source = copy.data_source ?? 'metrics';
  if (METRIC_SOURCES.has(source) && typeof copy.query === 'string') {
    copy.query = tidyMetricQuery(copy.query);
    if (scalar && !copy.aggregator) copy.aggregator = source === 'cloud_cost' ? 'sum' : aggregator;
  }
  if (scalar && copy.compute && typeof copy.compute === 'object' && 'interval' in copy.compute) {
    const { interval: _interval, ...compute } = copy.compute;
    copy.compute = compute;
  }
  // An author's bucket width stays unless it would draw far too many points for this window.
  const authored =
    !scalar && copy.compute && typeof copy.compute === 'object' ? copy.compute.interval : undefined;
  if (
    window &&
    typeof authored === 'number' &&
    authored > 0 &&
    window.span / authored > MAX_POINTS
  ) {
    copy.compute = { ...copy.compute, interval: window.interval };
  }
  return copy;
}

function formulaBody(formulas: RawFormula[]) {
  return formulas.map((formula) => ({
    formula: formula.formula,
    ...(formula.limit && typeof formula.limit.count === 'number'
      ? {
          limit: {
            count: formula.limit.count,
            order: formula.limit.order === 'asc' ? 'asc' : 'desc',
          },
        }
      : {}),
  }));
}

export function timeseriesBody(
  queries: RawQuery[],
  formulas: RawFormula[],
  range: TimeRange,
  interval: number,
) {
  return {
    data: {
      type: 'timeseries_request',
      attributes: {
        from: Math.round(range.from),
        to: Math.round(range.to),
        interval,
        queries: queries.map((query) =>
          prepareQuery(query, false, 'avg', { span: range.to - range.from, interval }),
        ),
        formulas: formulaBody(formulas),
      },
    },
  };
}

export function scalarBody(
  queries: RawQuery[],
  formulas: RawFormula[],
  range: TimeRange,
  aggregator = 'avg',
) {
  return {
    data: {
      type: 'scalar_request',
      attributes: {
        from: Math.round(range.from),
        to: Math.round(range.to),
        queries: queries.map((query) => prepareQuery(query, true, aggregator)),
        formulas: formulaBody(formulas),
      },
    },
  };
}

/** Query string parameters of GET /api/v1/query. */
export function legacyQueryParams(q: string, range: TimeRange) {
  return {
    from: Math.floor(range.from / 1000),
    to: Math.ceil(range.to / 1000),
    query: tidyMetricQuery(q),
  };
}

/** The reducer a legacy `top()` query asks for, if any. */
export function topReducer(q: string): string | undefined {
  const match = /^\s*top\(.*,\s*\d+\s*,\s*'(\w+)'\s*,\s*'(?:asc|desc)'\s*\)\s*$/s.exec(q);
  if (!match) return undefined;
  const reducer = match[1]!;
  if (reducer === 'mean' || reducer === 'norm' || reducer === 'l2norm') return 'avg';
  if (reducer === 'area') return 'sum';
  return reducer;
}

/** A short readable name for a query, for a series label when nothing better exists. */
export function describeQuery(query: RawQuery | undefined): string {
  if (!query) return '';
  if (typeof query.query === 'string') {
    const metric = /(?:^|[(:\s])([A-Za-z][\w.]*)\s*\{/.exec(query.query);
    if (metric) return metric[1]!;
    return query.query;
  }
  const source = query.data_source ?? 'events';
  const aggregation = query.compute?.aggregation ?? 'count';
  const search = query.search?.query?.trim();
  if (search && search.length <= 40) return search;
  return `${source.replace(/_/g, ' ')} ${aggregation}`;
}

export function describeLegacy(q: string): string {
  const metric = /(?:^|[(:\s])([A-Za-z][\w.]*)\s*\{/.exec(q);
  return metric ? metric[1]! : q;
}
