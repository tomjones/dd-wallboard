import { formatValue, isBitUnit, isDataSize } from '../../shared/format';
import type { Unit } from '../../shared/model';
import { textWidth } from './measure';
import type { ValueScale } from './scale';
import type { TimeTick } from './timeAxis';

/** Replaces a leading hyphen with a true minus sign, which matches the figures' width. */
export function minusSign(text: string): string {
  return text.replace(/^-/, '\u2212');
}

/** formatValue's text with a true minus sign. */
export function valueText(value: number | null | undefined, unit?: Unit): string {
  return minusSign(formatValue(value, unit).text);
}

/** Tick text for a value axis: the value with its unit, compact. */
export function valueTickLabel(value: number, unit?: Unit): string {
  return valueText(value, unit);
}

/**
 * The step ticks should be round multiples of, in the data's own unit, so an
 * axis in bytes reads 0, 512 MiB, 1 GiB rather than 954 MiB, 1.86 GiB.
 */
export function tickBase(unit: Unit | undefined, maxAbs: number): number {
  if (!unit || !Number.isFinite(maxAbs) || maxAbs <= 0) return 1;
  const factor = unit.scaleFactor ?? 1;
  const isBits = isBitUnit(unit);
  if (isDataSize(unit)) {
    const step = isBits ? 1000 : 1024;
    const amount = maxAbs * factor * (isBits ? 8 : 1);
    const k = Math.max(0, Math.floor(Math.log(amount) / Math.log(step)));
    return Math.pow(step, k) / (factor * (isBits ? 8 : 1));
  }
  if (unit.family === 'time') {
    const seconds = maxAbs * factor;
    if (seconds >= 2 * 86400) return 86400 / factor;
    if (seconds >= 2 * 3600) return 3600 / factor;
    if (seconds >= 120) return 60 / factor;
  }
  return 1;
}

/** Width the value tick labels need, in pixels, including the gap to the plot. */
export function valueAxisWidth(labels: string[], rem: number): number {
  const px = 0.75 * rem;
  const widest = labels.reduce((w, l) => Math.max(w, textWidth(l, px, 400, true)), 0);
  return Math.ceil(widest + 0.5 * rem);
}

export interface ValueAxisProps {
  scale: ValueScale;
  labels: string[];
  /** Plot bounds in pixels. */
  left: number;
  right: number;
  /** Where the baseline sits, as a value; the axis bottom when zero is off the scale. */
  baseline?: number;
  /** Draw tick labels (false on tiny charts). */
  showLabels?: boolean;
  rem: number;
}

/**
 * Horizontal gridlines with value ticks on the left, and one baseline in the
 * stronger rule.
 */
export function ValueAxis({
  scale,
  labels,
  left,
  right,
  baseline,
  showLabels = true,
  rem,
}: ValueAxisProps) {
  const [d0, d1] = scale.domain;
  const base =
    baseline !== undefined && baseline >= Math.min(d0, d1) && baseline <= Math.max(d0, d1)
      ? baseline
      : Math.min(d0, d1);
  const baseY = Math.round(scale(base)) + 0.5;
  return (
    <g>
      {scale.ticks.map((t, i) => {
        const y = Math.round(scale(t)) + 0.5;
        const onBase = Math.abs(y - baseY) < 1;
        return (
          <g key={t}>
            {!onBase && <line className="chart__grid" x1={left} x2={right} y1={y} y2={y} />}
            {showLabels && (
              <text
                className="chart__tick"
                x={left - 0.5 * rem}
                y={y}
                textAnchor="end"
                dominantBaseline="central"
              >
                {labels[i]}
              </text>
            )}
          </g>
        );
      })}
      <line className="chart__baseline" x1={left} x2={right} y1={baseY} y2={baseY} />
    </g>
  );
}

export interface TimeAxisProps {
  ticks: TimeTick[];
  x: (t: number) => number;
  /** Baseline of the labels. */
  y: number;
  left: number;
  right: number;
  rem: number;
}

/** Time labels along the bottom. Labels at the ends are pulled inside the plot. */
export function TimeAxis({ ticks, x, y, left, right, rem }: TimeAxisProps) {
  const px = 0.75 * rem;
  let lastEnd = -Infinity;
  return (
    <g>
      {ticks.map((tick) => {
        const cx = x(tick.t);
        const w = textWidth(tick.label, px, 400, true);
        let start = cx - w / 2;
        if (start < left - 0.25 * rem) start = left;
        if (start + w > right + 0.25 * rem) start = right - w;
        if (start < lastEnd + 0.75 * rem) return null;
        lastEnd = start + w;
        return (
          <text key={tick.t} className="chart__tick" x={start} y={y} textAnchor="start">
            {tick.label}
          </text>
        );
      })}
    </g>
  );
}
