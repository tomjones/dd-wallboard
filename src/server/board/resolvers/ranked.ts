import type { RankedData, RankedRow, Unit } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { fetchScalar } from '../fetch';
import { requestShape } from '../queries';
import { requestList, type RawConditionalFormat, type RawFormula, type RawRequest } from '../raw';
import { toneFor } from '../tones';
import { alertRequest } from './alert';
import { settleAll } from './series';

/** Sorts rows, nulls last, and keeps the first `count`. */
export function rankRows<T extends { value: number | null }>(
  rows: T[],
  order: 'asc' | 'desc',
  count: number,
): T[] {
  const sorted = [...rows].sort((a, b) => {
    if (a.value === null && b.value === null) return 0;
    if (a.value === null) return 1;
    if (b.value === null) return -1;
    return order === 'asc' ? a.value - b.value : b.value - a.value;
  });
  return sorted.slice(0, Math.max(0, count));
}

function limitOf(request: RawRequest, formula: RawFormula | undefined, fallback: number) {
  const order: 'asc' | 'desc' =
    formula?.limit?.order === 'asc' || request.order === 'asc' ? 'asc' : 'desc';
  const count =
    formula?.limit?.count ?? (typeof request.limit === 'number' ? request.limit : fallback);
  return { order, count };
}

/** Toplist, pie, treemap and bar_chart widgets. */
export async function resolveRanked(context: ResolveContext): Promise<RankedData> {
  let requests: RawRequest[];
  if (context.widget.sourceType === 'alert_graph') {
    requests = [(await alertRequest(context)).request];
  } else {
    requests = requestList(context.definition);
  }
  if (requests.length === 0) throw new UnsupportedError('This widget has no queries to show.');
  const fallbackCount = context.widget.type === 'toplist' ? 10 : 25;

  const tables = await settleAll(
    requests.map(async (request, requestIndex) => ({
      request,
      requestIndex,
      table: await fetchScalar(context, request, { aggregator: 'avg', legacyAggregator: 'avg' }),
    })),
  );

  let unit: Unit | undefined;
  let order: 'asc' | 'desc' = 'desc';
  let count = fallbackCount;
  const rows: RankedRow[] = [];
  for (const { request, requestIndex, table } of tables) {
    const shape = requestShape(request);
    const formulas = shape.kind === 'formula' ? shape.formulas : [];
    // The formula with a limit is the one being ranked; otherwise the first.
    let columnIndex = formulas.findIndex((formula) => formula.limit);
    if (columnIndex < 0 || columnIndex >= table.columns.length) columnIndex = 0;
    const column = table.columns[columnIndex];
    if (!column) continue;
    const formula = formulas[columnIndex];
    if (requestIndex === 0) {
      ({ order, count } = limitOf(request, formula, fallbackCount));
      unit = column.unit;
    }
    const formats: RawConditionalFormat[] | undefined = request.conditional_formats?.length
      ? request.conditional_formats
      : formula?.conditional_formats;
    for (const row of table.rows) {
      const value = row.values[columnIndex] ?? null;
      const label = row.groups.filter((group) => group !== '').join(', ') || column.label;
      const { tone } = toneFor(value, formats);
      rows.push({
        key: `${requestIndex}|${row.groups.join('|')}`,
        label,
        value,
        ...(tone ? { tone } : {}),
      });
    }
  }
  return { kind: 'ranked', rows: rankRows(rows, order, count), ...(unit ? { unit } : {}) };
}
