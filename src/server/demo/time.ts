/**
 * Deterministic signal building blocks for the demo boards.
 *
 * Every value is a pure function of time and a seed, so a refresh extends the
 * same line and two widgets that show the same quantity agree.
 */
import type { PresetTimeframeId, TimeRange } from '../../shared/model';
import { timeframe } from '../../shared/timeframes';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// ---------------------------------------------------------------- hashing

/** FNV-1a, for turning names into seeds. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function fmix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A uniform number in [0, 1) for an integer `i` (which may exceed 32 bits) under `seed`. */
export function rand(seed: number, i: number): number {
  const lo = i >>> 0;
  const hi = Math.floor(i / 4294967296) >>> 0;
  let h = fmix(seed ^ 0x9e3779b9);
  h = fmix(h ^ lo);
  h = fmix(h ^ Math.imul(hi, 0x27d4eb2d));
  return h / 4294967296;
}

/** Picks one entry of `items` for slot `i`. */
export function pick<T>(seed: number, i: number, items: readonly T[]): T {
  return items[Math.floor(rand(seed, i) * items.length) % items.length]!;
}

// ---------------------------------------------------------------- noise

/** Smooth value noise in [-1, 1] with features about `period` ms apart. */
export function noise(seed: number, t: number, period: number): number {
  const x = t / period;
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = rand(seed, i) * 2 - 1;
  const b = rand(seed, i + 1) * 2 - 1;
  return a + (b - a) * u;
}

const OCTAVES: readonly [period: number, amplitude: number][] = [
  [25 * SECOND, 0.16],
  [2 * MINUTE + 10 * SECOND, 0.2],
  [13 * MINUTE, 0.26],
  [73 * MINUTE, 0.24],
  [9 * HOUR, 0.14],
];

/**
 * Layered noise in roughly [-1, 1]. Octaves finer than the sampling
 * resolution `res` fade out, which is what averaging into wider buckets does
 * to real data.
 */
export function fbm(seed: number, t: number, res: number): number {
  let sum = 0;
  for (let k = 0; k < OCTAVES.length; k += 1) {
    const [period, amplitude] = OCTAVES[k]!;
    const ratio = period / res;
    if (ratio <= 1) continue;
    const weight = Math.min(1, (ratio - 1) / 2);
    sum += amplitude * weight * noise(seed + k * 7919, t, period);
  }
  return sum;
}

// ---------------------------------------------------------------- seasonality

function bump(hour: number, center: number, width: number): number {
  let d = Math.abs(hour - center);
  if (d > 12) d = 24 - d;
  return Math.exp(-(d * d) / (2 * width * width));
}

/** Local hour of day, 0 to 24, for a UTC offset in hours. */
export function localHour(t: number, tz: number): number {
  const h = (t / HOUR + tz) % 24;
  return h < 0 ? h + 24 : h;
}

/**
 * How busy a grocery storefront is at a given local time of day: quiet
 * overnight, a lunchtime rise and a larger evening peak. About 0.2 to 1.2.
 */
export function daily(t: number, tz: number): number {
  const h = localHour(t, tz);
  return 0.16 + 0.32 * bump(h, 9.5, 1.8) + 0.52 * bump(h, 12.8, 1.9) + 0.92 * bump(h, 18.6, 2.3);
}

/** Sunday first. Weekends carry the big weekly shop. */
const WEEKDAY = [1.16, 0.9, 0.93, 0.95, 1.0, 1.07, 1.19];

/** Day-of-week factor, eased between neighboring days. */
export function weekly(t: number, tz: number): number {
  const days = (t / HOUR + tz) / 24 - 0.5;
  const i = Math.floor(days);
  const f = days - i;
  const u = (1 - Math.cos(Math.PI * f)) / 2;
  // 1970-01-01 was a Thursday.
  const a = WEEKDAY[(((i + 4) % 7) + 7) % 7]!;
  const b = WEEKDAY[(((i + 5) % 7) + 7) % 7]!;
  return a + (b - a) * u;
}

// ---------------------------------------------------------------- incidents

export interface Incident {
  /** 0 when calm, up to 1 at the worst of an incident. */
  level: number;
  /** Start of the incident in progress, when there is one. */
  start?: number;
  end?: number;
}

const INCIDENT_SLOT = 5 * HOUR;

function incidentIn(seed: number, slot: number, chance: number) {
  if (rand(seed, slot * 4) >= chance) return undefined;
  const start = slot * INCIDENT_SLOT + rand(seed, slot * 4 + 1) * (INCIDENT_SLOT - HOUR);
  const length = 12 * MINUTE + rand(seed, slot * 4 + 2) * 36 * MINUTE;
  const peak = 0.45 + rand(seed, slot * 4 + 3) * 0.55;
  return { start, end: start + length, peak };
}

/** The occasional incident: a short, deterministic bump. */
export function incident(seed: number, t: number, chance = 0.24): Incident {
  const slot = Math.floor(t / INCIDENT_SLOT);
  for (const s of [slot, slot - 1]) {
    const found = incidentIn(seed, s, chance);
    if (found && t >= found.start && t < found.end) {
      const x = (t - found.start) / (found.end - found.start);
      // A fast rise and a slower recovery.
      const shape = x < 0.15 ? x / 0.15 : Math.pow(1 - (x - 0.15) / 0.85, 1.4);
      return { level: found.peak * shape, start: found.start, end: found.end };
    }
  }
  return { level: 0 };
}

/** Every incident that started inside `range`, oldest first. */
export function incidentsIn(seed: number, range: TimeRange, chance = 0.24) {
  const out: { start: number; end: number; peak: number }[] = [];
  const first = Math.floor(range.from / INCIDENT_SLOT) - 1;
  const last = Math.floor(range.to / INCIDENT_SLOT);
  for (let s = first; s <= last; s += 1) {
    const found = incidentIn(seed, s, chance);
    if (found && found.start >= range.from && found.start <= range.to) out.push(found);
  }
  return out;
}

// ---------------------------------------------------------------- grids

export interface Grid {
  /** Bucket width in ms. */
  step: number;
  /** Bucket start times, oldest first. A bucket covers [t, t + step). */
  times: number[];
}

/** Point spacing for lines and areas: 90 to 288 points per window. */
const LINE_STEP: Record<PresetTimeframeId, number> = {
  '15m': 10 * SECOND,
  '1h': 20 * SECOND,
  '4h': MINUTE,
  '1d': 5 * MINUTE,
  '2d': 10 * MINUTE,
  '1w': HOUR,
  '1mo': 4 * HOUR,
  '3mo': DAY,
};

/** Bucket width for bars: 24 to 30 bars per window. */
const BAR_STEP: Record<PresetTimeframeId, number> = {
  '15m': 30 * SECOND,
  '1h': 2 * MINUTE,
  '4h': 10 * MINUTE,
  '1d': HOUR,
  '2d': 2 * HOUR,
  '1w': 6 * HOUR,
  '1mo': DAY,
  '3mo': 3 * DAY,
};

/** Column width for heatmaps: 30 to 96 columns per window. */
const HEAT_STEP: Record<PresetTimeframeId, number> = {
  '15m': 30 * SECOND,
  '1h': MINUTE,
  '4h': 3 * MINUTE,
  '1d': 15 * MINUTE,
  '2d': 30 * MINUTE,
  '1w': 2 * HOUR,
  '1mo': 8 * HOUR,
  '3mo': DAY,
};

export function gridFor(range: TimeRange, step: number): Grid {
  const end = Math.floor(range.to / step) * step;
  const times: number[] = [];
  for (let t = end - step; t >= range.from; t -= step) times.push(t);
  times.reverse();
  return { step, times };
}

export function lineGrid(id: PresetTimeframeId, range: TimeRange): Grid {
  return gridFor(range, LINE_STEP[id]);
}

export function barGrid(id: PresetTimeframeId, range: TimeRange): Grid {
  return gridFor(range, BAR_STEP[id]);
}

export function heatGrid(id: PresetTimeframeId, range: TimeRange): Grid {
  return gridFor(range, HEAT_STEP[id]);
}

export function windowMs(id: PresetTimeframeId): number {
  return timeframe(id).ms;
}

/** An instantaneous signal: value at time `t`, sampled at resolution `res` ms. */
export type Signal = (t: number, res: number) => number;

/**
 * The mean of `signal` over the bucket [start, start + step), from evenly
 * spaced samples. Wide buckets average out daily cycles and short spikes the
 * way a Datadog rollup does.
 */
export function bucketMean(signal: Signal, start: number, step: number): number {
  const k = Math.min(6, Math.max(1, Math.ceil(step / (2 * MINUTE))));
  const res = step / k;
  let sum = 0;
  for (let i = 0; i < k; i += 1) sum += signal(start + (i + 0.5) * res, res);
  return sum / k;
}

/** One rolled-up point per bucket of `grid`. */
export function sampleGrid(signal: Signal, grid: Grid): [number, number][] {
  return grid.times.map((t) => [t, bucketMean(signal, t, grid.step)]);
}

/** Rounds to `digits` decimal places, so payloads stay small and figures look measured. */
export function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
