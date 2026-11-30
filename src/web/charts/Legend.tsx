import type { CSSProperties } from 'react';
import { fitColumn, flowLegend, type LegendPlacement } from './legendLayout';
import { textWidth } from './measure';

export interface LegendEntry {
  key: string;
  label: string;
  color: string;
  /** A line key for line series, a square for bars, areas and slices. */
  mark: 'line' | 'square';
  /** Latest value or the slice's value, ready to print. */
  value?: string;
  /** Share of the whole, ready to print: "42%". */
  share?: string;
}

export interface LegendLayout {
  placement: Exclude<LegendPlacement, 'none'>;
  width: number;
  height: number;
  /** Entry indexes per line (flow) or one per row (column). */
  lines: number[][];
  hidden: number;
  rowHeight: number;
}

/** Sizes, in rem, shared by every legend. */
const ROW = 1.5;
const SWATCH_GAP = 0.375;
const SWATCH = 0.625;
const LINE_KEY = 0.875;
const ENTRY_GAP = 1.25;
const VALUE_GAP = 0.875; // the entry gap plus the value margin
const MAX_LABEL = 16;

export function moreText(hidden: number): string {
  return `and ${hidden} more`;
}

function entryWidth(entry: LegendEntry, fontPx: number, rem: number, maxLabel: number): number {
  const mark = entry.mark === 'line' ? LINE_KEY : SWATCH;
  const label = Math.min(textWidth(entry.label, fontPx), maxLabel);
  const value = entry.value ? VALUE_GAP * rem + textWidth(entry.value, fontPx, 500, true) : 0;
  const share = entry.share ? VALUE_GAP * rem + textWidth('100%', fontPx, 400, true) : 0;
  return (mark + SWATCH_GAP) * rem + label + value + share + 2;
}

/** The natural width of a legend column: the widest entry, within bounds. */
export function legendColumnWidth(entries: LegendEntry[], rem: number, maxWidth: number): number {
  const fontPx = 0.875 * rem;
  const widest = entries.reduce(
    (w, e) => Math.max(w, entryWidth(e, fontPx, rem, MAX_LABEL * rem)),
    0,
  );
  return Math.max(Math.min(8 * rem, maxWidth), Math.min(widest, maxWidth));
}

/**
 * Lays out a legend. A column takes `width` and as many rows as fit
 * `maxHeight`; a flow wraps entries across `width` in at most `maxLines` lines.
 */
export function layoutLegend(
  entries: LegendEntry[],
  placement: Exclude<LegendPlacement, 'none'>,
  width: number,
  maxHeight: number,
  rem: number,
  maxLines = 2,
): LegendLayout {
  const rowHeight = ROW * rem;
  const fontPx = 0.875 * rem;
  if (placement === 'right') {
    const fit = fitColumn(entries.length, maxHeight, rowHeight);
    const lines = Array.from({ length: fit.visible }, (_, i) => [i]);
    const rows = fit.visible + (fit.hidden ? 1 : 0);
    return { placement, width, height: rows * rowHeight, lines, hidden: fit.hidden, rowHeight };
  }
  const widths = entries.map((e) => entryWidth(e, fontPx, rem, MAX_LABEL * rem));
  const lineCap = Math.max(1, Math.min(maxLines, Math.floor(maxHeight / rowHeight)));
  const fit = flowLegend(widths, width, ENTRY_GAP * rem, lineCap, (n) =>
    textWidth(moreText(n), fontPx),
  );
  return {
    placement,
    width,
    height: fit.lines.length * rowHeight,
    lines: fit.lines,
    hidden: fit.hidden,
    rowHeight,
  };
}

export function Swatch({ color, mark }: { color: string; mark: 'line' | 'square' }) {
  return (
    <span
      className={mark === 'line' ? 'chart-swatch chart-swatch--line' : 'chart-swatch'}
      style={{ background: color }}
    />
  );
}

export interface LegendProps {
  entries: LegendEntry[];
  layout: LegendLayout;
  /** Position inside the chart box, in pixels. */
  x: number;
  y: number;
}

/** Swatch, ink label and value per entry, capped to its space with "and N more". */
export function Legend({ entries, layout, x, y }: LegendProps) {
  const style: CSSProperties = { left: x, top: y, width: layout.width };
  const right = layout.placement === 'right';
  return (
    <div
      className={`chart-legend ${right ? 'chart-legend--right' : 'chart-legend--below'}`}
      style={style}
    >
      {layout.lines.map((ids, i) => (
        <div
          key={i}
          className="chart-legend__line"
          style={{ height: layout.rowHeight, gap: right ? 0 : `${ENTRY_GAP}rem` }}
        >
          {ids.map((id) => {
            const e = entries[id]!;
            return (
              <span key={e.key} className="chart-legend__entry" title={e.label}>
                <Swatch color={e.color} mark={e.mark} />
                <span
                  className="chart-legend__label"
                  style={right ? undefined : { maxWidth: `${MAX_LABEL}rem` }}
                >
                  {e.label}
                </span>
                {e.value !== undefined && <span className="chart-legend__value">{e.value}</span>}
                {e.share !== undefined && <span className="chart-legend__share">{e.share}</span>}
              </span>
            );
          })}
          {!right && i === layout.lines.length - 1 && layout.hidden > 0 && (
            <span className="chart-legend__more">{moreText(layout.hidden)}</span>
          )}
        </div>
      ))}
      {right && layout.hidden > 0 && (
        <div className="chart-legend__line chart-legend__more" style={{ height: layout.rowHeight }}>
          {moreText(layout.hidden)}
        </div>
      )}
    </div>
  );
}
