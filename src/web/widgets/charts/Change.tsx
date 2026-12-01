import { formatValue, NO_VALUE } from '../../../shared/format';
import type { Unit } from '../../../shared/model';
import {
  Empty,
  fitRows,
  FitText,
  FLOOR_ROW_REM,
  minusSign,
  rowType,
  textWidth,
  useListMode,
  useRem,
  valueText,
} from '../../charts';
import type { WidgetProps } from '../types';

export type Direction = 'up' | 'down' | 'flat' | 'none';

export interface ChangeFigures {
  direction: Direction;
  /** "+340" or "−1.2 s"; empty when there is nothing to compare. */
  absolute: string;
  /** "12%" without a sign; empty when the previous value is zero or missing. */
  percent: string;
  /** Good, bad or neither, from the direction and whether a rise is good. */
  sentiment: 'good' | 'bad' | 'neutral';
}

const MINUS = '−';

/** The change from `previous` to `value`, ready to print. */
export function changeFigures(
  value: number | null,
  previous: number | null,
  unit: Unit | undefined,
  increaseGood: boolean,
): ChangeFigures {
  if (
    value === null ||
    previous === null ||
    !Number.isFinite(value) ||
    !Number.isFinite(previous)
  ) {
    return { direction: 'none', absolute: '', percent: '', sentiment: 'neutral' };
  }
  const delta = value - previous;
  const scale = Math.max(Math.abs(value), Math.abs(previous), 1e-12);
  const direction: Direction = Math.abs(delta) / scale < 1e-9 ? 'flat' : delta > 0 ? 'up' : 'down';
  const sign = direction === 'up' ? '+' : direction === 'down' ? MINUS : '';
  const absolute = sign + formatValue(Math.abs(delta), unit).text;
  let percent = '';
  if (previous !== 0) {
    const p = Math.abs((delta / Math.abs(previous)) * 100);
    percent = `${p >= 100 ? Math.round(p).toLocaleString('en-US') : p >= 10 ? p.toFixed(0) : p.toFixed(1)}%`;
  }
  const sentiment =
    direction === 'flat' ? 'neutral' : (direction === 'up') === increaseGood ? 'good' : 'bad';
  return { direction, absolute, percent, sentiment };
}

function sentimentColor(sentiment: ChangeFigures['sentiment']): string {
  return sentiment === 'good'
    ? 'var(--good-text)'
    : sentiment === 'bad'
      ? 'var(--critical-text)'
      : 'var(--ink-3)';
}

/** An up or down triangle, or a flat bar, sized to the text beside it. */
export function DirectionGlyph({ direction, size }: { direction: Direction; size: number }) {
  if (direction === 'none') return null;
  const s = size;
  const path =
    direction === 'up'
      ? `M${s / 2},${s * 0.12} L${s * 0.94},${s * 0.84} L${s * 0.06},${s * 0.84} Z`
      : direction === 'down'
        ? `M${s * 0.06},${s * 0.16} L${s * 0.94},${s * 0.16} L${s / 2},${s * 0.88} Z`
        : `M${s * 0.12},${s * 0.42} h${s * 0.76} v${s * 0.16} h${-s * 0.76} Z`;
  return (
    <svg width={s} height={s} className="cw-change__glyph" aria-hidden="true">
      <path d={path} fill="currentColor" strokeLinejoin="round" />
    </svg>
  );
}

function ChangeLine({
  f,
  showAbsolute,
  size,
}: {
  f: ChangeFigures;
  showAbsolute: boolean;
  size: number;
}) {
  if (f.direction === 'none')
    return (
      <span className="cw-change__delta" style={{ color: 'var(--ink-3)' }}>
        {NO_VALUE}
      </span>
    );
  if (f.direction === 'flat') {
    return (
      <span className="cw-change__delta" style={{ color: 'var(--ink-3)' }}>
        No change
      </span>
    );
  }
  const label = f.direction === 'up' ? 'Up' : 'Down';
  return (
    <span
      className="cw-change__delta"
      style={{ color: sentimentColor(f.sentiment) }}
      aria-label={`${label} ${f.percent || f.absolute}`}
    >
      <DirectionGlyph direction={f.direction} size={size} />
      {f.percent && <span className="tabular">{f.percent}</span>}
      {showAbsolute && f.absolute && <span className="tabular cw-change__abs">{f.absolute}</span>}
    </span>
  );
}

/**
 * Per row, the current value and its change from the comparison period, with
 * an up or down glyph colored good or bad by whether a rise is wanted.
 */
export function ChangeBody({ widget, data, width, height, onFill }: WidgetProps<'change'>) {
  const rem = useRem();
  const mode = useListMode();
  const spec = widget.spec;
  const rows = data.rows;
  if (rows.length === 0 || rows.every((r) => r.value === null)) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  const caption = spec.compareLabel ? `Change from ${spec.compareLabel}` : '';
  const cls = `chart cw-change${onFill ? ' chart--on-fill' : ''}`;

  // One row on a roomy tile: the value is the hero with the change beneath it.
  if (rows.length === 1 && height >= 5 * rem) {
    const row = rows[0]!;
    const f = changeFigures(row.value, row.previous, data.unit, spec.increaseGood);
    const v = formatValue(row.value, data.unit);
    const lineHeight = Math.min(2.25 * rem, Math.max(1.5 * rem, height * 0.2));
    const deltaPx = lineHeight * 0.62;
    const figureHeight = height - lineHeight - 0.5 * rem;
    return (
      <div className={cls} style={{ width, height }}>
        <FitText
          text={minusSign(v.number)}
          unit={v.unit}
          unitFirst={v.unitFirst}
          width={width}
          height={figureHeight * 0.86}
          align="left"
          minUnitPx={Math.min(0.875 * rem, figureHeight * 0.4)}
          unitStyle={{ fill: onFill ? 'currentColor' : 'var(--ink-2)' }}
        />
        <div
          className="cw-change__hero-line"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: lineHeight,
            fontSize: deltaPx,
          }}
        >
          <HeroDelta f={f} showAbsolute={spec.showAbsolute} size={deltaPx} />
          {caption && (
            <span className="cw-change__caption">{caption.replace(/^Change from/, 'from')}</span>
          )}
        </div>
      </div>
    );
  }

  // One row on a short tile: the figure on the left, the change beside it.
  if (rows.length === 1) {
    const row = rows[0]!;
    const f = changeFigures(row.value, row.previous, data.unit, spec.increaseGood);
    const v = formatValue(row.value, data.unit);
    const deltaPx = Math.max(0.875 * rem, Math.min(1.25 * rem, height * 0.3));
    const text = [f.percent, spec.showAbsolute ? f.absolute : ''].filter(Boolean).join('  ');
    const deltaWidth = textWidth(text || 'No change', deltaPx, 500, true) + deltaPx * 1.6;
    return (
      <div className={cls} style={{ width, height, flexDirection: 'row', alignItems: 'center' }}>
        <FitText
          text={minusSign(v.number)}
          unit={v.unit}
          unitFirst={v.unitFirst}
          width={Math.max(0, width - deltaWidth - rem)}
          height={height * 0.9}
          align="left"
          minUnitPx={Math.min(0.875 * rem, height * 0.4)}
          unitStyle={{ fill: onFill ? 'currentColor' : 'var(--ink-2)' }}
        />
        <div style={{ marginLeft: 'auto', fontSize: deltaPx }} title={caption}>
          <HeroDelta f={f} showAbsolute={spec.showAbsolute} size={deltaPx * 0.8} />
        </div>
      </div>
    );
  }

  const captionHeight = caption ? 1.5 * rem : 0;
  const fit = fitRows(
    rows.length,
    height - captionHeight,
    2.25 * rem,
    3.5 * rem,
    1.5 * rem,
    mode === 'all' ? FLOOR_ROW_REM * rem : undefined,
  );
  const shown = rows.slice(0, fit.visible);
  const fontPx = fit.rowHeight >= 3 * rem ? rem : rowType(fit.rowHeight, 0.875 * rem, rem);
  const valueWidth = Math.ceil(
    shown.reduce(
      (w, r) => Math.max(w, textWidth(valueText(r.value, data.unit), fontPx, 600, true)),
      0,
    ),
  );
  const figures = shown.map((r) =>
    changeFigures(r.value, r.previous, data.unit, spec.increaseGood),
  );
  const deltaWidth = Math.ceil(
    figures.reduce((w, f) => {
      const text =
        f.direction === 'flat' || f.direction === 'none'
          ? 'No change'
          : [f.percent, spec.showAbsolute ? f.absolute : ''].filter(Boolean).join('  ');
      return Math.max(w, textWidth(text, fontPx, 500, true) + fontPx * 1.4);
    }, 0),
  );
  const columns = `minmax(0, 1fr) ${valueWidth + 4}px ${deltaWidth + 4}px`;
  return (
    <div className={cls} style={{ width, height, fontSize: fontPx }}>
      {caption && (
        <div
          className="cw-change__caption cw-change__caption--top"
          style={{ height: captionHeight }}
        >
          {caption}
        </div>
      )}
      {shown.map((row, i) => (
        <div
          key={row.key}
          className="cw-change__row"
          style={{ height: fit.rowHeight, gridTemplateColumns: columns }}
        >
          <span className="cw-change__label" title={row.label}>
            {row.label}
          </span>
          <span className="cw-change__value tabular">{valueText(row.value, data.unit)}</span>
          <ChangeLine
            f={figures[i]!}
            showAbsolute={spec.showAbsolute}
            size={Math.round(fontPx * 0.78)}
          />
        </div>
      ))}
      {fit.hidden > 0 && (
        <div className="cw-more" style={{ height: 1.5 * rem }}>
          and {fit.hidden} more
        </div>
      )}
    </div>
  );
}

function HeroDelta({
  f,
  showAbsolute,
  size,
}: {
  f: ChangeFigures;
  showAbsolute: boolean;
  size: number;
}) {
  if (f.direction === 'none')
    return <span style={{ color: 'var(--ink-3)' }}>No earlier value to compare</span>;
  if (f.direction === 'flat') return <span style={{ color: 'var(--ink-3)' }}>No change</span>;
  return (
    <span className="cw-change__delta" style={{ color: sentimentColor(f.sentiment) }}>
      <DirectionGlyph direction={f.direction} size={size * 0.8} />
      {f.percent && <span className="tabular">{f.percent}</span>}
      {showAbsolute && f.absolute && <span className="tabular cw-change__abs">{f.absolute}</span>}
    </span>
  );
}
