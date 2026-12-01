import { formatValue } from '../../../shared/format';
import type { RankedRow } from '../../../shared/model';
import {
  Empty,
  fitColumns,
  fitRows,
  FLOOR_ROW_REM,
  rowType,
  singleColor,
  textWidth,
  useListMode,
  useRem,
  valueText,
  type ColumnFit,
} from '../../charts';
import { statusColor } from '../../theme/colors';
import type { WidgetProps } from '../types';

/**
 * Ranked horizontal bars: label left, value right in tabular figures, a thin
 * bar on a track below, sorted as the author asked.
 */
export function ToplistBody({
  widget,
  data,
  width,
  height,
  theme,
  onFill,
}: WidgetProps<'toplist'>) {
  const rem = useRem();
  const rows = data.rows;
  if (rows.length === 0 || rows.every((r) => r.value === null)) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  // Wide tiles put label, bar and value on one line; others stack the bar under
  // the label, unless one line per row is what lets every row fit.
  const mode = useListMode();
  const moreHeight = 1.5 * rem;
  const gap = 1.75 * rem;
  const stacked = fitRows(rows.length, height, 2.625 * rem, 4 * rem, moreHeight);
  const one = (f: { visible: number; hidden: number; rowHeight: number }): ColumnFit => ({
    ...f,
    columns: 1,
    perColumn: f.visible,
  });
  let inline: boolean;
  let fit: ColumnFit;
  if (mode === 'top') {
    inline = width >= 34 * rem || (stacked.hidden > 0 && width >= 16 * rem);
    fit = one(inline ? fitRows(rows.length, height, 2 * rem, 3 * rem, moreHeight) : stacked);
  } else {
    // Every row shows: the rows get shorter, then wrap into columns.
    inline = width >= 34 * rem || stacked.hidden > 0;
    fit = inline
      ? fitColumns(rows.length, width, height, {
          minRow: 2 * rem,
          maxRow: 3 * rem,
          tightRow: 1.375 * rem,
          floorRow: FLOOR_ROW_REM * rem,
          minColumn: 12 * rem,
          gap,
          maxColumns: 3,
          moreHeight,
        })
      : one(stacked);
  }
  const shown = rows.slice(0, fit.visible);
  const columnWidth = (width - (fit.columns - 1) * gap) / fit.columns;

  let lo = 0;
  let hi = 0;
  for (const r of rows) {
    if (r.value === null) continue;
    lo = Math.min(lo, r.value);
    hi = Math.max(hi, r.value);
  }
  const span = hi - lo || 1;
  const zero = (-lo / span) * 100;

  const big = fit.rowHeight >= 3.25 * rem && !inline;
  const barColor = (row: RankedRow) => {
    if (row.tone) return statusColor(theme, row.tone.level).fill;
    return singleColor(theme, widget.spec.palette, row.label);
  };

  const fontPx = inline ? rowType(fit.rowHeight, 0.875 * rem, rem) : (big ? 1 : 0.875) * rem;
  const valueWidth = Math.ceil(
    shown.reduce(
      (w, r) => Math.max(w, textWidth(valueText(r.value, data.unit), fontPx, 500, true)),
      0,
    ) + 2,
  );
  const labelWidth = Math.ceil(
    shown.reduce((w, r) => Math.max(w, textWidth(r.label, fontPx)), 0) + 2,
  );
  // The label takes what it needs up to a share of the column. A column that
  // would leave under 3rem for the bar keeps the label and the value.
  const share = mode === 'all' ? 0.5 : columnWidth >= 34 * rem ? 0.3 : 0.4;
  const labelColumn = Math.min(labelWidth, Math.round(columnWidth * share));
  const bare = inline && columnWidth - labelColumn - valueWidth - 2 * rem < 3 * rem;
  const columns = bare
    ? `minmax(0, 1fr) ${valueWidth}px`
    : inline
      ? `minmax(0, ${labelColumn}px) minmax(0, 1fr) ${valueWidth}px`
      : `minmax(0, 1fr) auto`;
  const wrapped = fit.columns > 1;

  return (
    <div
      className={`chart cw-toplist${inline ? ' cw-toplist--inline' : ''}${bare ? ' cw-toplist--bare' : ''}${onFill ? ' chart--on-fill' : ''}`}
      style={{
        width,
        height,
        fontSize: inline ? fontPx : big ? 'var(--fs-title)' : undefined,
        ...(wrapped
          ? {
              display: 'grid',
              gridAutoFlow: 'column',
              gridTemplateColumns: `repeat(${fit.columns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${fit.perColumn}, ${fit.rowHeight}px)`,
              columnGap: gap,
              alignContent: 'start',
            }
          : {}),
      }}
    >
      {shown.map((row) => {
        const value = valueText(row.value, data.unit);
        const pct = row.value === null ? 0 : (Math.abs(row.value) / span) * 100;
        const start = row.value !== null && row.value < 0 ? zero - pct : zero;
        const valueColor =
          row.tone?.emphasis === 'text' ? `var(--${row.tone.level}-text)` : undefined;
        return (
          <div
            key={row.key}
            className="cw-toplist__row"
            style={{ height: fit.rowHeight, gridTemplateColumns: columns }}
          >
            <span className="cw-toplist__label" title={row.label}>
              {row.label}
            </span>
            <span className="cw-toplist__track">
              {row.value !== null && pct > 0 && (
                <span
                  className="cw-toplist__bar"
                  style={{
                    left: `${start}%`,
                    width: `max(${pct}%, 3px)`,
                    background: barColor(row),
                  }}
                />
              )}
            </span>
            <span className="cw-toplist__value tabular" style={{ color: valueColor }}>
              {value}
            </span>
          </div>
        );
      })}
      {fit.hidden > 0 && (
        <div
          className="cw-more"
          style={{
            height: moreHeight,
            ...(wrapped ? { gridRow: fit.perColumn + 1, gridColumn: '1 / -1' } : {}),
          }}
        >
          and {fit.hidden} more
        </div>
      )}
    </div>
  );
}
