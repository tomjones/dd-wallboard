import { formatValue } from '../../../shared/format';
import type { RankedRow } from '../../../shared/model';
import { Empty, singleColor, textWidth, useRem, valueText } from '../../charts';
import { statusColor } from '../../theme/colors';
import type { WidgetProps } from '../types';

export interface RowFit {
  visible: number;
  hidden: number;
  rowHeight: number;
}

/**
 * How many rows fit, and how tall each is: rows share the height between a
 * comfortable minimum and a maximum; when they do not all fit, the last line
 * says how many more there are.
 */
export function fitRows(
  count: number,
  height: number,
  minRow: number,
  maxRow: number,
  moreHeight: number,
): RowFit {
  if (count <= 0) return { visible: 0, hidden: 0, rowHeight: minRow };
  if (count * minRow <= height) {
    return { visible: count, hidden: 0, rowHeight: Math.min(maxRow, height / count) };
  }
  const visible = Math.max(1, Math.floor((height - moreHeight) / minRow));
  return {
    visible: Math.min(visible, count),
    hidden: Math.max(0, count - visible),
    rowHeight: minRow,
  };
}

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
  const moreHeight = 1.5 * rem;
  const stacked = fitRows(rows.length, height, 2.625 * rem, 4 * rem, moreHeight);
  const inline = width >= 34 * rem || (stacked.hidden > 0 && width >= 16 * rem);
  const fit = inline ? fitRows(rows.length, height, 2 * rem, 3 * rem, moreHeight) : stacked;
  const shown = rows.slice(0, fit.visible);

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

  const fontPx = (big ? 1 : 0.875) * rem;
  const valueWidth = Math.ceil(
    shown.reduce(
      (w, r) => Math.max(w, textWidth(valueText(r.value, data.unit), fontPx, 500, true)),
      0,
    ) + 2,
  );
  const labelWidth = Math.ceil(
    shown.reduce((w, r) => Math.max(w, textWidth(r.label, fontPx)), 0) + 2,
  );
  const columns = inline
    ? `minmax(0, ${Math.min(labelWidth, Math.round(width * (width >= 34 * rem ? 0.3 : 0.4)))}px) minmax(0, 1fr) ${valueWidth}px`
    : `minmax(0, 1fr) auto`;

  return (
    <div
      className={`chart cw-toplist${inline ? ' cw-toplist--inline' : ''}${onFill ? ' chart--on-fill' : ''}`}
      style={{ width, height, fontSize: big ? 'var(--fs-title)' : undefined }}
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
        <div className="cw-more" style={{ height: moreHeight }}>
          and {fit.hidden} more
        </div>
      )}
    </div>
  );
}
