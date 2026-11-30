/**
 * Time ticks: picks a step from the range and the room available, aligns ticks
 * to whole minutes, hours, days or months in local time, and labels them.
 */
import {
  timeDay,
  timeHour,
  timeMinute,
  timeMonday,
  timeMonth,
  type CountableTimeInterval,
  type TimeInterval,
} from 'd3-time';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type TimeUnit = 'minute' | 'hour' | 'day' | 'week' | 'month';

export interface TimeStep {
  unit: TimeUnit;
  count: number;
  /** Approximate length in ms. */
  ms: number;
}

/** Candidate steps, smallest first. */
export const TIME_STEPS: readonly TimeStep[] = [
  { unit: 'minute', count: 1, ms: MIN },
  { unit: 'minute', count: 2, ms: 2 * MIN },
  { unit: 'minute', count: 5, ms: 5 * MIN },
  { unit: 'minute', count: 10, ms: 10 * MIN },
  { unit: 'minute', count: 15, ms: 15 * MIN },
  { unit: 'minute', count: 30, ms: 30 * MIN },
  { unit: 'hour', count: 1, ms: HOUR },
  { unit: 'hour', count: 2, ms: 2 * HOUR },
  { unit: 'hour', count: 3, ms: 3 * HOUR },
  { unit: 'hour', count: 6, ms: 6 * HOUR },
  { unit: 'hour', count: 12, ms: 12 * HOUR },
  { unit: 'day', count: 1, ms: DAY },
  { unit: 'day', count: 2, ms: 2 * DAY },
  { unit: 'week', count: 1, ms: 7 * DAY },
  { unit: 'week', count: 2, ms: 14 * DAY },
  { unit: 'month', count: 1, ms: 30 * DAY },
  { unit: 'month', count: 3, ms: 91 * DAY },
  { unit: 'month', count: 6, ms: 182 * DAY },
];

/**
 * The smallest step whose ticks stay at least `minSpacing` pixels apart and
 * number no more than `maxTicks`.
 */
export function pickTimeStep(
  from: number,
  to: number,
  width: number,
  minSpacing: number,
  maxTicks = 6,
): TimeStep {
  const span = Math.max(1, to - from);
  for (const step of TIME_STEPS) {
    const spacing = (width * step.ms) / span;
    if (spacing >= minSpacing && span / step.ms <= maxTicks + 0.5) return step;
  }
  return TIME_STEPS[TIME_STEPS.length - 1]!;
}

function interval(step: TimeStep): TimeInterval {
  const every = (base: CountableTimeInterval, n: number): TimeInterval =>
    n === 1 ? base : (base.every(n) ?? base);
  switch (step.unit) {
    case 'minute':
      return every(timeMinute, step.count);
    case 'hour':
      return every(timeHour, step.count);
    case 'day':
      return every(timeDay, step.count);
    case 'week':
      return step.count === 1
        ? timeMonday
        : timeMonday.filter((d) => Math.floor(timeMonday.count(new Date(0), d)) % step.count === 0);
    case 'month':
      return every(timeMonth, step.count);
  }
}

export interface TimeTick {
  t: number;
  label: string;
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, options);
const clockMinutes = fmt({ hour: 'numeric', minute: '2-digit' });
const clockHours = fmt({ hour: 'numeric' });
const weekday = fmt({ weekday: 'short' });
/** "Mon 30": Intl would write "30 Mon" in English, which reads backwards on an axis. */
const weekdayDay = { format: (d: Date) => `${weekday.format(d)} ${d.getDate()}` };
const monthDay = fmt({ month: 'short', day: 'numeric' });
const monthOnly = fmt({ month: 'short' });
const monthYear = fmt({ month: 'short', year: 'numeric' });

/** The label of one tick, chosen by the step and the length of the range. */
export function timeLabel(t: number, step: TimeStep, span: number): string {
  const date = new Date(t);
  const midnight = date.getHours() === 0 && date.getMinutes() === 0;
  switch (step.unit) {
    case 'minute':
      return midnight ? weekdayDay.format(date) : clockMinutes.format(date);
    case 'hour':
      if (midnight) return span > 7 * DAY ? monthDay.format(date) : weekdayDay.format(date);
      return date.getMinutes() === 0 ? clockHours.format(date) : clockMinutes.format(date);
    case 'day':
      return span > 8 * DAY ? monthDay.format(date) : weekdayDay.format(date);
    case 'week':
      return monthDay.format(date);
    case 'month':
      return date.getMonth() === 0 ? monthYear.format(date) : monthOnly.format(date);
  }
}

/**
 * Ticks for the range [from, to] drawn across `width` pixels, at least
 * `minSpacing` pixels apart.
 */
export function timeTicks(
  from: number,
  to: number,
  width: number,
  minSpacing: number,
  maxTicks = 6,
): TimeTick[] {
  if (!(to > from) || width <= 0) return [];
  const step = pickTimeStep(from, to, width, minSpacing, maxTicks);
  const dates = interval(step).range(new Date(from), new Date(to + 1));
  return dates.map((d) => ({ t: d.getTime(), label: timeLabel(d.getTime(), step, to - from) }));
}
