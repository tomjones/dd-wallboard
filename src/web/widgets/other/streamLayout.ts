/**
 * Pure layout for the event stream: which rows and columns fit, and how a
 * row's time reads.
 */
import { formatClock } from '../../../shared/format';
import type { StreamRow } from '../../../shared/model';

/** How many whole rows fit below an optional header. Rows that do not fit are dropped. */
export function fitRowCount(
  count: number,
  height: number,
  rowHeight: number,
  headerHeight = 0,
): number {
  if (count <= 0 || rowHeight <= 0) return 0;
  const room = height - headerHeight;
  if (room < rowHeight) return 0;
  return Math.min(count, Math.floor((room + 1e-6) / rowHeight));
}

/**
 * Rows for a list that says how many it left out: when not every row fits,
 * the last line becomes "N more", so one fewer row shows.
 */
export function fitListRows(
  count: number,
  height: number,
  rowHeight: number,
  moreHeight: number,
): { visible: number; hidden: number } {
  const all = fitRowCount(count, height, rowHeight);
  if (all >= count) return { visible: count, hidden: 0 };
  const visible = Math.max(0, Math.floor((height - moreHeight + 1e-6) / rowHeight));
  return { visible: Math.min(visible, count), hidden: count - Math.min(visible, count) };
}

/** Newest first, with a stable order for rows that share a time. */
export function newestFirst(rows: readonly StreamRow[]): StreamRow[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => b.row.time - a.row.time || a.index - b.index)
    .map(({ row }) => row);
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Clock time for today ("14:02:37"), a short date with the time otherwise ("28 Nov 14:02"). */
export function streamTime(time: number, now: number = Date.now()): string {
  const date = new Date(time);
  if (sameDay(date, new Date(now))) return formatClock(time, true);
  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day} ${formatClock(time)}`;
}

export interface ColumnPlan {
  showOrigin: boolean;
  /** Keys of the extra columns that fit, in the author's order. */
  extras: string[];
  /** CSS grid-template-columns for bar, time, [origin], [message], extras. */
  template: string;
}

export interface ColumnInput {
  width: number;
  gap: number;
  bar: number;
  time: number;
  /** Width the origin column needs, or 0 when no row has one. */
  origin: number;
  showMessage: boolean;
  /** Narrowest the message may get before a column gives way. */
  messageMin: number;
  extras: { key: string; width: number }[];
}

/**
 * Chooses the columns that fit beside the message: origin first, then the
 * extra columns in order, each only while the message keeps its minimum.
 */
export function planColumns(input: ColumnInput): ColumnPlan {
  const { width, gap, bar, time, origin, showMessage, messageMin } = input;
  let used = bar + gap + time;
  const reserve = showMessage ? messageMin + gap : 0;
  let showOrigin = false;
  if (origin > 0 && used + gap + origin + reserve <= width) {
    showOrigin = true;
    used += gap + origin;
  }
  const extras: string[] = [];
  const widths: number[] = [];
  for (const extra of input.extras) {
    if (used + gap + extra.width + reserve > width) break;
    extras.push(extra.key);
    widths.push(extra.width);
    used += gap + extra.width;
  }
  const parts = [`${bar}px`, `${Math.ceil(time)}px`];
  if (showOrigin) parts.push(`${Math.ceil(origin)}px`);
  if (showMessage) parts.push('minmax(0, 1fr)');
  widths.forEach((w, i) => {
    // Without a message the last column takes the remaining room.
    parts.push(!showMessage && i === widths.length - 1 ? 'minmax(0, 1fr)' : `${Math.ceil(w)}px`);
  });
  if (!showMessage && widths.length === 0 && showOrigin) {
    parts[parts.length - 1] = 'minmax(0, 1fr)';
  }
  return { showOrigin, extras, template: parts.join(' ') };
}
