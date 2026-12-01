import { formatValue, NO_VALUE } from '../../../shared/format';
import type { TableCell, TableColumn } from '../../../shared/model';
import {
  Empty,
  fitRows,
  FLOOR_ROW_REM,
  minusSign,
  rowType,
  textWidth,
  useListMode,
  useRem,
} from '../../charts';
import type { WidgetProps } from '../types';

export function cellText(cell: TableCell | undefined, column: TableColumn): string {
  if (!cell || cell.value === null || cell.value === '') return NO_VALUE;
  if (typeof cell.value === 'number') {
    return minusSign(formatValue(cell.value, column.unit, { precision: column.precision }).text);
  }
  return cell.value;
}

export interface ColumnPlan {
  index: number;
  width: number;
}

/**
 * Column widths: number columns take their content's width; text columns share
 * what is left, no narrower than `minText`. Columns that still do not fit are
 * dropped from the right.
 */
export function planColumns(
  natural: number[],
  isText: boolean[],
  available: number,
  gap: number,
  minText: number,
): ColumnPlan[] {
  let count = natural.length;
  while (count > 1) {
    const need = natural
      .slice(0, count)
      .reduce((sum, w, i) => sum + (isText[i] ? Math.min(w, minText) : w) + (i ? gap : 0), 0);
    if (need <= available) break;
    count -= 1;
  }
  const ids = Array.from({ length: count }, (_, i) => i);
  const fixed = ids.filter((i) => !isText[i]).reduce((s, i) => s + natural[i]!, 0);
  const gaps = gap * Math.max(0, count - 1);
  const textIds = ids.filter((i) => isText[i]);
  let room = available - fixed - gaps;
  const widths = new Map<number, number>();
  // Text columns: give each its natural width if all fit, else share the room fairly.
  const textNatural = textIds.reduce((s, i) => s + natural[i]!, 0);
  if (textNatural <= room) {
    for (const i of textIds) widths.set(i, natural[i]!);
    room -= textNatural;
  } else {
    let left = [...textIds].sort((a, b) => natural[a]! - natural[b]!);
    while (left.length) {
      const share = room / left.length;
      const small = left.filter((i) => natural[i]! <= share);
      if (small.length === 0) {
        for (const i of left) widths.set(i, Math.max(Math.min(minText, natural[i]!), share));
        room = 0;
        left = [];
      } else {
        for (const i of small) {
          widths.set(i, natural[i]!);
          room -= natural[i]!;
        }
        left = left.filter((i) => !small.includes(i));
      }
    }
  }
  return ids.map((i) => ({ index: i, width: isText[i] ? widths.get(i)! : natural[i]! }));
}

/**
 * A table: headers in secondary ink, hairline rules, numbers right-aligned in
 * tabular figures, text left-aligned and cut with an ellipsis. Cells with a
 * state are filled or colored.
 */
export function TableBody({ data, width, height, onFill }: WidgetProps<'table'>) {
  const rem = useRem();
  const mode = useListMode();
  if (data.columns.length === 0 || data.rows.length === 0) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  const headerHeight = 2 * rem;
  const moreHeight = 1.75 * rem;
  const fit = fitRows(
    data.rows.length,
    height - headerHeight,
    2.25 * rem,
    2.25 * rem,
    moreHeight,
    mode === 'all' ? FLOOR_ROW_REM * rem : undefined,
  );
  const rowHeight = fit.rowHeight;
  const fontPx = rowType(rowHeight, 0.875 * rem, rem);
  const rows = data.rows.slice(0, fit.visible);

  const cellPad = 0.5 * rem; // room for a filled cell's padding
  const isText = data.columns.map((c) => c.type === 'text');
  const natural = data.columns.map((c, i) => {
    const header = textWidth(c.label, fontPx, 500);
    const cells = rows.reduce(
      (w, r) =>
        Math.max(w, textWidth(cellText(r.cells[i], c), fontPx, isText[i] ? 400 : 500, !isText[i])),
      0,
    );
    const toned = rows.some((r) => r.cells[i]?.tone?.emphasis === 'fill');
    return Math.ceil(Math.max(header, cells + (toned ? 2 * cellPad : 0)) + 2);
  });
  const plan = planColumns(natural, isText, width, 1.25 * rem, 6 * rem);
  const template = plan.map((p, k) =>
    k === 0 && isText[p.index] ? `minmax(0, 1fr)` : `${p.width}px`,
  );
  // The first text column absorbs leftover width so the table spans its tile.
  const firstText = plan.findIndex((p) => isText[p.index]);
  if (firstText > 0) template[firstText] = 'minmax(0, 1fr)';
  if (firstText < 0) template[0] = `minmax(${plan[0]!.width}px, 1fr)`;
  const grid = { gridTemplateColumns: template.join(' '), columnGap: '1.25rem' };
  const hiddenColumns = data.columns.length - plan.length;

  return (
    <div
      className={`chart cw-table${onFill ? ' chart--on-fill' : ''}`}
      style={{ width, height, fontSize: fontPx }}
    >
      <div className="cw-table__row cw-table__head" style={{ ...grid, height: headerHeight }}>
        {plan.map(({ index }) => {
          const c = data.columns[index]!;
          return (
            <span
              key={c.key}
              className={isText[index] ? 'cw-table__cell' : 'cw-table__cell cw-table__cell--num'}
              title={c.label}
            >
              {c.label}
            </span>
          );
        })}
      </div>
      {rows.map((row) => (
        <div key={row.key} className="cw-table__row" style={{ ...grid, height: rowHeight }}>
          {plan.map(({ index }) => {
            const c = data.columns[index]!;
            const cell = row.cells[index];
            const text = cellText(cell, c);
            const tone = cell?.tone;
            const cls = [
              'cw-table__cell',
              isText[index] ? '' : 'cw-table__cell--num tabular',
              tone?.emphasis === 'fill' ? `cw-table__cell--fill cw-fill--${tone.level}` : '',
            ]
              .filter(Boolean)
              .join(' ');
            const style =
              tone?.emphasis === 'text' ? { color: `var(--${tone.level}-text)` } : undefined;
            return (
              <span key={c.key} className={cls} style={style} title={text}>
                {tone?.emphasis === 'fill' ? <span className="cw-table__chip">{text}</span> : text}
              </span>
            );
          })}
        </div>
      ))}
      {(fit.hidden > 0 || hiddenColumns > 0) && (
        <div className="cw-more" style={{ height: moreHeight }}>
          {[
            fit.hidden > 0 ? `and ${fit.hidden} more ${fit.hidden === 1 ? 'row' : 'rows'}` : '',
            hiddenColumns > 0
              ? `${fit.hidden > 0 ? '' : 'and '}${hiddenColumns} more ${hiddenColumns === 1 ? 'column' : 'columns'}`
              : '',
          ]
            .filter(Boolean)
            .join(', ')}
        </div>
      )}
    </div>
  );
}
