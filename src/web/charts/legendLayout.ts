/**
 * Legend layout math: where the legend goes and how many entries fit before
 * the rest collapse into "and N more".
 */

export interface ColumnFit {
  visible: number;
  hidden: number;
}

/** A vertical legend of `count` rows in `height` pixels. "And N more" takes a row. */
export function fitColumn(count: number, height: number, rowHeight: number): ColumnFit {
  const rows = Math.max(0, Math.floor((height + 0.5) / rowHeight));
  if (count <= rows) return { visible: count, hidden: 0 };
  const visible = Math.max(0, rows - 1);
  return { visible, hidden: count - visible };
}

export interface FlowFit {
  /** Entry indexes on each line. */
  lines: number[][];
  hidden: number;
}

/**
 * Packs entries of the given widths into at most `maxLines` lines of
 * `available` pixels, `gap` apart. When they do not all fit, the last line
 * ends with an "and N more" entry `moreWidth(N)` wide.
 */
export function flowLegend(
  widths: number[],
  available: number,
  gap: number,
  maxLines: number,
  moreWidth: (hidden: number) => number,
): FlowFit {
  const lines: number[][] = [];
  let line: number[] = [];
  let used = 0;
  let i = 0;
  for (; i < widths.length; i += 1) {
    const w = Math.min(widths[i]!, available);
    const need = line.length ? used + gap + w : w;
    if (need <= available || line.length === 0) {
      line.push(i);
      used = need;
      continue;
    }
    lines.push(line);
    if (lines.length === maxLines) break;
    line = [i];
    used = w;
  }
  if (i >= widths.length) {
    if (line.length) lines.push(line);
    if (lines.length <= maxLines) return { lines, hidden: 0 };
  }
  // Too many: keep maxLines lines and make room on the last for "and N more".
  const kept = lines.slice(0, Math.max(1, maxLines));
  const last = kept[kept.length - 1]!;
  const lineWidth = (ids: number[]) =>
    ids.reduce((sum, id, k) => sum + Math.min(widths[id]!, available) + (k ? gap : 0), 0);
  let shown = kept.reduce((n, l) => n + l.length, 0);
  while (last.length > 0) {
    const hidden = widths.length - shown;
    if (lineWidth(last) + gap + moreWidth(hidden) <= available) break;
    last.pop();
    shown -= 1;
  }
  if (last.length === 0 && kept.length > 1) kept.pop();
  return { lines: kept.filter((l) => l.length > 0), hidden: widths.length - shown };
}

export type LegendPlacement = 'right' | 'below' | 'none';

/**
 * Right of the chart when the chart is wide enough to give the legend a
 * column and keep a broad plot; below otherwise.
 */
export function legendPlacement(
  count: number,
  width: number,
  height: number,
  columnWidth: number,
  rem: number,
): LegendPlacement {
  if (count < 2) return 'none';
  const plotWidth = width - columnWidth - 1.5 * rem;
  if (width / Math.max(1, height) >= 1.7 && plotWidth >= 20 * rem) return 'right';
  return 'below';
}
