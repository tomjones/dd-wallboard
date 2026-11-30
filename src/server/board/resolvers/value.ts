import type { ValueData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { fetchScalar, fetchSeries } from '../fetch';
import { requestList, type RawRequest } from '../raw';
import { requestShape } from '../queries';
import { toneFor } from '../tones';
import { alertRequest } from './alert';

/** query_value and alert_value widgets. */
export async function resolveValue(context: ResolveContext): Promise<ValueData> {
  let request: RawRequest | undefined;
  let range = context.range;
  if (context.widget.sourceType === 'alert_value') {
    const alert = await alertRequest(context);
    request = alert.request;
    if (alert.evaluationRange) range = alert.evaluationRange;
  } else {
    request = requestList(context.definition)[0];
  }
  if (!request) throw new UnsupportedError('This widget has no query to show.');

  const wantsTrend = context.widget.type === 'value' && context.widget.spec.trend !== 'none';
  const [table, trend] = await Promise.all([
    fetchScalar(context, request, { range, aggregator: 'avg', legacyAggregator: 'last' }),
    wantsTrend
      ? fetchSeries(context, { ...request, display_type: 'line' }, 0, { range }).catch(
          () => undefined,
        )
      : Promise.resolve(undefined),
  ]);

  const row = table.rows.find((candidate) => candidate.values[0] !== null) ?? table.rows[0];
  const value = row?.values[0] ?? null;
  const shape = requestShape(request);
  const formula = shape.kind === 'formula' ? shape.formulas[0] : undefined;
  const formats = request.conditional_formats?.length
    ? request.conditional_formats
    : formula?.conditional_formats;
  const { tone, text } = toneFor(value, formats);
  const unit = table.columns[0]?.unit;
  const trendPoints = trend?.series[0]?.points;
  return {
    kind: 'value',
    value,
    ...(unit ? { unit } : {}),
    ...(tone ? { tone } : {}),
    ...(text ? { text } : {}),
    ...(trendPoints && trendPoints.length > 1 ? { trend: trendPoints } : {}),
  };
}
