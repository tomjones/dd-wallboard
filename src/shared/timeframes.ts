import type { PresetTimeframeId, TimeframeId, TimeRange, TimeSpan } from './model';

export interface Timeframe extends TimeSpan {
  id: PresetTimeframeId;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;

/** The presets the wall offers, shortest first. */
export const TIMEFRAMES: readonly Timeframe[] = [
  { id: '15m', label: 'Past 15 minutes', short: '15m', ms: 15 * MIN },
  { id: '1h', label: 'Past hour', short: '1h', ms: HOUR },
  { id: '4h', label: 'Past 4 hours', short: '4h', ms: 4 * HOUR },
  { id: '1d', label: 'Past day', short: '1d', ms: DAY },
  { id: '2d', label: 'Past 2 days', short: '2d', ms: 2 * DAY },
  { id: '1w', label: 'Past week', short: '1w', ms: WEEK },
  { id: '1mo', label: 'Past month', short: '1mo', ms: MONTH },
  { id: '3mo', label: 'Past 3 months', short: '3mo', ms: 90 * DAY },
];

/** Datadog opens a dashboard without a default of its own on the past hour, so the wallboard does too. */
export const DEFAULT_TIMEFRAME: PresetTimeframeId = '1h';

export function timeframe(id: PresetTimeframeId): Timeframe {
  const found = TIMEFRAMES.find((t) => t.id === id);
  if (!found) throw new Error(`Unknown timeframe: ${id}`);
  return found;
}

/** A preset id. The CLI and the desktop settings accept only these. */
export function isPresetId(value: unknown): value is PresetTimeframeId {
  return typeof value === 'string' && TIMEFRAMES.some((t) => t.id === value);
}

/** A preset id or `default`. */
export function isTimeframeId(value: unknown): value is TimeframeId {
  return value === 'default' || isPresetId(value);
}

const UNITS: Record<string, { ms: number; one: string; many: string; short: string }> = {
  minute: { ms: MIN, one: 'minute', many: 'minutes', short: 'm' },
  hour: { ms: HOUR, one: 'hour', many: 'hours', short: 'h' },
  day: { ms: DAY, one: 'day', many: 'days', short: 'd' },
  week: { ms: WEEK, one: 'week', many: 'weeks', short: 'w' },
  month: { ms: MONTH, one: 'month', many: 'months', short: 'mo' },
};

/**
 * A dashboard's live default timeframe (`{type: 'live', unit: 'week', value: 2}`)
 * as a span: `{ms, label: 'Past 2 weeks', short: '2w'}`. Undefined for anything else.
 */
export function liveSpan(unit: unknown, value: unknown): TimeSpan | undefined {
  const u = typeof unit === 'string' ? UNITS[unit.toLowerCase().replace(/s$/, '')] : undefined;
  if (!u || typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return undefined;
  const preset = TIMEFRAMES.find((t) => t.ms === value * u.ms);
  if (preset) return { ms: preset.ms, label: preset.label, short: preset.short };
  return {
    ms: value * u.ms,
    label: value === 1 ? `Past ${u.one}` : `Past ${value} ${u.many}`,
    short: `${value}${u.short}`,
  };
}

/** The preset with the same length as `span`, when there is one. */
export function presetFor(span: TimeSpan | undefined): PresetTimeframeId | undefined {
  return span ? TIMEFRAMES.find((t) => t.ms === span.ms)?.id : undefined;
}

/**
 * What a timeframe id means on a board: a preset is itself, and `default` is
 * the board's own default, or the past hour when the board has none.
 */
export function resolveTimeframe(id: TimeframeId, boardDefault?: TimeSpan): TimeSpan {
  if (id === 'default') {
    if (boardDefault) return boardDefault;
    const { ms, label, short } = timeframe(DEFAULT_TIMEFRAME);
    return { ms, label, short };
  }
  const { ms, label, short } = timeframe(id);
  return { ms, label, short };
}

/** The preset a demo or fixed-grid source should use for an id on a board. */
export function resolvePreset(id: TimeframeId, boardDefault?: TimeSpan): PresetTimeframeId {
  if (id !== 'default') return id;
  return presetFor(boardDefault) ?? DEFAULT_TIMEFRAME;
}

export function rangeFor(
  id: TimeframeId,
  now: number = Date.now(),
  boardDefault?: TimeSpan,
): TimeRange {
  return { from: now - resolveTimeframe(id, boardDefault).ms, to: now };
}
