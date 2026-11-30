import type { TimeframeId, TimeRange, TimeSpan } from '../../shared/model';
import { rangeFor } from '../../shared/timeframes';
import type { RawTime } from './raw';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const UNIT_MS: Record<string, number> = {
  s: SECOND,
  m: MINUTE,
  h: HOUR,
  d: DAY,
  w: WEEK,
  mo: 30 * DAY,
  y: 365 * DAY,
};

const UNIT_NAMES: Record<string, string> = {
  second: 's',
  minute: 'm',
  hour: 'h',
  day: 'd',
  week: 'w',
  month: 'mo',
  year: 'y',
};

/** A widget's own time setting, reduced to a label and a way to compute its window. */
export interface PinnedSpan {
  label: string;
  range(now: number): TimeRange;
}

function startOfWeek(now: number): number {
  const date = new Date(now);
  const day = (date.getDay() + 6) % 7; // Monday is 0
  date.setHours(0, 0, 0, 0);
  return date.getTime() - day * DAY;
}

function startOfMonth(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(1);
  return date.getTime();
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Reads `time` from a widget definition. Undefined when the widget follows the board timeframe. */
export function pinnedSpan(time: RawTime | undefined): PinnedSpan | undefined {
  if (!time || typeof time !== 'object') return undefined;
  if (time.type === 'fixed' && typeof time.from === 'number' && typeof time.to === 'number') {
    const from = time.from;
    const to = time.to;
    return { label: `${shortDate(from)} to ${shortDate(to)}`, range: () => ({ from, to }) };
  }
  if (time.type === 'live' && typeof time.value === 'number' && time.unit) {
    const unit = UNIT_NAMES[time.unit];
    if (unit && time.value > 0) return liveSpan(`${time.value}${unit}`);
  }
  if (typeof time.live_span === 'string') return liveSpan(time.live_span);
  return undefined;
}

function liveSpan(span: string): PinnedSpan | undefined {
  if (span === 'alert') return undefined;
  if (span === 'week_to_date') {
    return { label: 'Week to date', range: (now) => ({ from: startOfWeek(now), to: now }) };
  }
  if (span === 'month_to_date') {
    return { label: 'Month to date', range: (now) => ({ from: startOfMonth(now), to: now }) };
  }
  const match = /^(\d+)(s|m|h|d|w|mo|y)$/.exec(span);
  if (!match) return undefined;
  const ms = Number(match[1]) * UNIT_MS[match[2]!]!;
  if (!(ms > 0)) return undefined;
  return { label: span, range: (now) => ({ from: now - ms, to: now }) };
}

/**
 * The window a widget's data covers: its pinned span, or the board timeframe.
 * `default` is the dashboard's own default span, passed as `boardDefault`.
 */
export function windowFor(
  time: RawTime | undefined,
  timeframe: TimeframeId,
  now: number = Date.now(),
  boardDefault?: TimeSpan,
): TimeRange {
  const pinned = pinnedSpan(time);
  return pinned ? pinned.range(now) : rangeFor(timeframe, now, boardDefault);
}

const ROUND_INTERVALS = [
  SECOND,
  2 * SECOND,
  5 * SECOND,
  10 * SECOND,
  15 * SECOND,
  20 * SECOND,
  30 * SECOND,
  MINUTE,
  2 * MINUTE,
  5 * MINUTE,
  10 * MINUTE,
  15 * MINUTE,
  20 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  3 * HOUR,
  4 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  WEEK,
];

/**
 * A round bucket width for a window: about 60 to 150 points for a line, and
 * about 30 to 60 buckets for bars.
 */
export function intervalFor(range: TimeRange, display: 'line' | 'area' | 'bars' = 'line'): number {
  const span = Math.max(range.to - range.from, MINUTE);
  const maxPoints = display === 'bars' ? 60 : 150;
  const wanted = span / maxPoints;
  return ROUND_INTERVALS.find((interval) => interval >= wanted) ?? WEEK;
}

/** How long to wait before refreshing, from the window length. */
export function refreshFor(range: TimeRange): number {
  const span = range.to - range.from;
  if (span <= HOUR) return 30 * SECOND;
  if (span <= 4 * HOUR) return MINUTE;
  if (span <= 2 * DAY) return 2 * MINUTE;
  return 5 * MINUTE;
}

/** The comparison offset of a change widget. */
export function compareOffset(compareTo: string | undefined): { ms: number; label: string } {
  switch (compareTo) {
    case 'hour_before':
      return { ms: HOUR, label: 'an hour before' };
    case 'week_before':
      return { ms: WEEK, label: 'a week before' };
    case 'month_before':
      return { ms: 30 * DAY, label: 'a month before' };
    case 'day_before':
    default:
      return { ms: DAY, label: 'a day before' };
  }
}

export const TIME = { SECOND, MINUTE, HOUR, DAY, WEEK };
