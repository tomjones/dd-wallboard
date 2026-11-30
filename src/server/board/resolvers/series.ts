import type { Series, TimeseriesData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { fetchSeries, type SeriesResult } from '../fetch';
import { requestList, type RawRequest } from '../raw';
import { alertRequest } from './alert';

/** The most series one chart carries. More than this cannot be told apart on a wall. */
export const MAX_SERIES = 100;

/** Runs several requests, keeping what succeeds. Throws only when every one fails. */
export async function settleAll<T>(tasks: Promise<T>[]): Promise<T[]> {
  const settled = await Promise.allSettled(tasks);
  const ok = settled.filter(
    (result): result is PromiseFulfilledResult<Awaited<T>> => result.status === 'fulfilled',
  );
  if (ok.length === 0 && settled.length > 0) {
    throw (settled[0] as PromiseRejectedResult).reason;
  }
  return ok.map((result) => result.value);
}

/** Timeseries, heatmap, distribution and alert_graph widgets. */
export async function resolveSeries(context: ResolveContext): Promise<TimeseriesData> {
  let requests: RawRequest[];
  if (context.widget.sourceType === 'alert_graph') {
    requests = [(await alertRequest(context)).request];
  } else {
    requests = requestList(context.definition);
  }
  if (requests.length === 0) throw new UnsupportedError('This widget has no queries to show.');
  const nameFormulas =
    requests.length > 1 || requests.some((request) => (request.formulas?.length ?? 0) > 1);
  const results: SeriesResult[] = await settleAll(
    requests.map((request, index) => fetchSeries(context, request, index, { nameFormulas })),
  );
  const series: Series[] = results.flatMap((result) => result.series).slice(0, MAX_SERIES);
  const intervals = results
    .map((result) => result.interval)
    .filter((value): value is number => !!value);
  const interval = intervals.length > 0 ? Math.min(...intervals) : undefined;
  return { kind: 'timeseries', series, ...(interval ? { interval } : {}) };
}
