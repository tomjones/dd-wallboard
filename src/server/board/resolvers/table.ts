import type { TableCell, TableColumn, TableData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { fetchScalar } from '../fetch';
import { requestShape } from '../queries';
import { requestList, type RawConditionalFormat } from '../raw';
import { fieldLabel } from '../style';
import { toneFor } from '../tones';
import { settleAll } from './series';

const MAX_ROWS = 100;

interface Row {
  key: string;
  groups: string[];
  numbers: Map<string, { value: number | null; formats?: RawConditionalFormat[] }>;
}

/** query_table widgets. Several requests join on their group values. */
export async function resolveTable(context: ResolveContext): Promise<TableData> {
  const requests = requestList(context.definition);
  if (requests.length === 0) throw new UnsupportedError('This table has no queries to show.');

  const results = await settleAll(
    requests.map(async (request, requestIndex) => ({
      request,
      requestIndex,
      table: await fetchScalar(context, request, { aggregator: 'avg', legacyAggregator: 'avg' }),
    })),
  );

  const groupNames =
    results.find((result) => result.table.groupNames.length > 0)?.table.groupNames ?? [];
  const columns: TableColumn[] = groupNames.map((name, index) => ({
    key: `g${index}`,
    label: fieldLabel(name),
    type: 'text',
  }));
  const rows = new Map<string, Row>();
  let sortKey: string | undefined;
  let sortOrder: 'asc' | 'desc' = 'desc';
  let count: number | undefined;

  for (const { request, requestIndex, table } of results) {
    const shape = requestShape(request);
    const formulas = shape.kind === 'formula' ? shape.formulas : [];
    table.columns.forEach((column, index) => {
      const key = `r${requestIndex}f${column.formulaIndex}`;
      const formula = formulas[index];
      columns.push({
        key,
        label: column.label,
        type: 'number',
        ...(column.unit ? { unit: column.unit } : {}),
      });
      if (!sortKey && (formula?.limit || shape.kind === 'legacy_q')) {
        sortKey = key;
        sortOrder = formula?.limit?.order === 'asc' || request.order === 'asc' ? 'asc' : 'desc';
        count =
          formula?.limit?.count ?? (typeof request.limit === 'number' ? request.limit : undefined);
      }
      const formats = formula?.conditional_formats?.length
        ? formula.conditional_formats
        : request.conditional_formats;
      for (const row of table.rows) {
        const rowKey = row.groups.join('|') || 'all';
        let entry = rows.get(rowKey);
        if (!entry) {
          entry = { key: rowKey, groups: row.groups, numbers: new Map() };
          rows.set(rowKey, entry);
        }
        entry.numbers.set(key, {
          value: row.values[index] ?? null,
          ...(formats?.length ? { formats } : {}),
        });
      }
    });
  }

  // An explicit sort on the first request wins over the formula limit.
  const sort = requests[0]?.sort;
  const by = sort?.order_by?.[0];
  if (by?.type === 'group' && by.name) {
    const index = groupNames.indexOf(by.name);
    if (index >= 0) sortKey = `g${index}`;
    sortOrder = by.order === 'asc' ? 'asc' : 'desc';
  } else if (by?.type === 'formula' && typeof by.index === 'number') {
    sortKey = `r0f${by.index}`;
    sortOrder = by.order === 'asc' ? 'asc' : 'desc';
  }
  if (typeof sort?.count === 'number') count = sort.count;
  sortKey ??= columns.find((column) => column.type === 'number')?.key;

  const textValue = (row: Row, key: string): string | number | null => {
    if (key.startsWith('g')) return row.groups[Number(key.slice(1))] ?? null;
    return row.numbers.get(key)?.value ?? null;
  };
  const list = [...rows.values()];
  if (sortKey) {
    const key = sortKey;
    list.sort((a, b) => {
      const left = textValue(a, key);
      const right = textValue(b, key);
      if (left === null && right === null) return 0;
      if (left === null) return 1;
      if (right === null) return -1;
      const diff =
        typeof left === 'number' && typeof right === 'number'
          ? left - right
          : String(left).localeCompare(String(right), undefined, { numeric: true });
      return sortOrder === 'asc' ? diff : -diff;
    });
  }

  return {
    kind: 'table',
    columns,
    rows: list.slice(0, Math.min(count ?? MAX_ROWS, MAX_ROWS)).map((row) => ({
      key: row.key,
      cells: columns.map((column): TableCell => {
        if (column.type === 'text') return { value: textValue(row, column.key) };
        const cell = row.numbers.get(column.key);
        const value = cell?.value ?? null;
        const { tone } = toneFor(value, cell?.formats);
        return { value, ...(tone ? { tone } : {}) };
      }),
    })),
  };
}
