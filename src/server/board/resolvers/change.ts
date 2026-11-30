import type { ChangeData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { fetchScalar } from '../fetch';
import { requestList } from '../raw';
import { compareOffset } from '../timewindow';

const MAX_ROWS = 25;

/** change widgets: the current window against the same window shifted back. */
export async function resolveChange(context: ResolveContext): Promise<ChangeData> {
  const request = requestList(context.definition)[0];
  if (!request) throw new UnsupportedError('This widget has no query to show.');
  const offset = compareOffset(request.compare_to).ms;
  const previousRange = { from: context.range.from - offset, to: context.range.to - offset };
  const options = { aggregator: 'avg', legacyAggregator: request.aggregator ?? 'avg' };
  const [current, previous] = await Promise.all([
    fetchScalar(context, request, options),
    fetchScalar(context, request, { ...options, range: previousRange }),
  ]);
  const label = current.columns[0]?.label ?? '';
  const before = new Map(previous.rows.map((row) => [row.groups.join('|'), row.values[0] ?? null]));
  const rows = current.rows.map((row) => {
    const key = row.groups.join('|') || 'all';
    return {
      key,
      label: row.groups.filter((group) => group !== '').join(', ') || label,
      value: row.values[0] ?? null,
      previous: before.get(row.groups.join('|')) ?? null,
    };
  });

  const relative = request.change_type !== 'absolute';
  const score = (row: (typeof rows)[number]): number | null => {
    switch (request.order_by) {
      case 'present':
        return row.value;
      case 'past':
        return row.previous;
      case 'name':
        return null;
      default: {
        if (row.value === null || row.previous === null) return null;
        const diff = row.value - row.previous;
        if (!relative) return diff;
        return row.previous === 0 ? null : diff / Math.abs(row.previous);
      }
    }
  };
  const ascending = request.order_dir === 'asc';
  rows.sort((a, b) => {
    if (request.order_by === 'name') {
      const diff = a.label.localeCompare(b.label, undefined, { numeric: true });
      return ascending ? diff : -diff;
    }
    const left = score(a);
    const right = score(b);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return ascending ? left - right : right - left;
  });
  const unit = current.columns[0]?.unit;
  return { kind: 'change', rows: rows.slice(0, MAX_ROWS), ...(unit ? { unit } : {}) };
}
