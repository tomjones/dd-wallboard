import type { GeoData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { fetchScalar } from '../fetch';
import { requestList } from '../raw';

/** geomap widgets: one value per ISO 3166-1 alpha-2 country code. */
export async function resolveGeomap(context: ResolveContext): Promise<GeoData> {
  const request = requestList(context.definition)[0];
  if (!request) throw new UnsupportedError('This map has no query to show.');
  const table = await fetchScalar(context, request, { aggregator: 'avg', legacyAggregator: 'avg' });
  const totals = new Map<string, number>();
  for (const row of table.rows) {
    const code = (row.groups[0] ?? '').trim().toUpperCase();
    const value = row.values[0];
    if (!/^[A-Z]{2}$/.test(code) || value === null || value === undefined) continue;
    totals.set(code, (totals.get(code) ?? 0) + value);
  }
  const unit = table.columns[0]?.unit;
  return {
    kind: 'geo',
    regions: [...totals]
      .map(([code, value]) => ({ code, value }))
      .sort((a, b) => b.value - a.value),
    ...(unit ? { unit } : {}),
  };
}
