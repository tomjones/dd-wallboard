/**
 * Value scales and nice ticks.
 */
import { scaleLinear, scaleLog, scalePow, scaleSqrt } from 'd3-scale';
import type { AxisSpec } from '../../shared/model';

export interface NiceTicks {
  /** The domain, widened to the outer ticks. */
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

const STEP_FACTORS = [1, 2, 2.5, 5, 10];

/**
 * Round ticks covering [min, max] with at most `maxTicks` ticks (gridlines).
 * Steps are 1, 2, 2.5 or 5 times a power of ten, and the domain is widened to
 * whole steps so the outer gridlines sit on the data's bounds.
 */
export function niceTicks(min: number, max: number, maxTicks = 5): NiceTicks {
  if (!Number.isFinite(min) || !Number.isFinite(max))
    return { min: 0, max: 1, step: 1, ticks: [0, 1] };
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    if (min === 0) return { min: 0, max: 1, step: 0.5, ticks: [0, 0.5, 1] };
    const pad = Math.abs(min) * 0.1;
    min -= pad;
    max += pad;
    if (min < 0 && max > 0 && Math.abs(min) < 1e-12) min = 0;
  }
  const limit = Math.max(2, Math.floor(maxTicks));
  const span = max - min;
  const raw = span / (limit - 1);
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  for (let p = power / 10; p <= power * 10; p *= 10) {
    for (const factor of STEP_FACTORS) {
      const step = p * factor;
      const lo = Math.floor(min / step + 1e-9) * step;
      const hi = Math.ceil(max / step - 1e-9) * step;
      const count = Math.round((hi - lo) / step) + 1;
      if (count <= limit && step >= raw * 0.999) {
        return { min: clean(lo), max: clean(hi), step, ticks: range(lo, step, count) };
      }
    }
  }
  return { min, max, step: span, ticks: [min, max] };
}

function clean(value: number): number {
  const rounded = Number(value.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function range(start: number, step: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => clean(start + i * step));
}

/** Powers of ten across a positive domain, thinned to at most `maxTicks`. */
export function logTicks(min: number, max: number, maxTicks = 5): NiceTicks {
  const lo = Math.floor(Math.log10(Math.max(min, Number.MIN_VALUE)));
  const hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(max, Number.MIN_VALUE))));
  const every = Math.max(1, Math.ceil((hi - lo + 1) / Math.max(2, maxTicks)));
  const ticks: number[] = [];
  for (let e = lo; e <= hi; e += every) ticks.push(clean(Math.pow(10, e)));
  return { min: Math.pow(10, lo), max: ticks[ticks.length - 1]!, step: every, ticks };
}

export interface ValueScale {
  (value: number): number;
  domain: [number, number];
  ticks: number[];
  kind: AxisSpec['scale'];
}

/**
 * Builds the y (or x) scale for data spanning [dataMin, dataMax], honoring
 * the author's axis settings, mapped onto [rangeStart, rangeEnd] pixels.
 */
export function valueScale(
  dataMin: number,
  dataMax: number,
  axis: Partial<AxisSpec> | undefined,
  rangeStart: number,
  rangeEnd: number,
  maxTicks: number,
  /** Ticks fall on round multiples of this (1024 for bytes shown in KiB, 60 for minutes). */
  base = 1,
): ValueScale {
  const kind = axis?.scale ?? 'linear';
  let lo = Number.isFinite(dataMin) ? dataMin : 0;
  let hi = Number.isFinite(dataMax) ? dataMax : 1;
  if (kind === 'log') {
    lo =
      axis?.min !== undefined && axis.min > 0 ? axis.min : lo > 0 ? lo : Math.max(hi / 1000, 1e-6);
    hi = axis?.max !== undefined && axis.max > lo ? axis.max : Math.max(hi, lo * 10);
    const nice = logTicks(lo, hi, maxTicks);
    const domain: [number, number] = [axis?.min ?? nice.min, axis?.max ?? nice.max];
    const s = scaleLog().domain(domain).range([rangeStart, rangeEnd]).clamp(true);
    return wrap((v) => s(Math.max(v, domain[0])), domain, nice.ticks.filter(inside(domain)), kind);
  }
  if (axis?.includeZero !== false || kind === 'sqrt') {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  if (axis?.min !== undefined) lo = axis.min;
  if (axis?.max !== undefined) hi = axis.max;
  if (hi < lo) [lo, hi] = [hi, lo];
  const b = base > 0 && Number.isFinite(base) ? base : 1;
  const scaled = niceTicks(lo / b, hi / b, maxTicks);
  const nice = {
    min: clean(scaled.min * b),
    max: clean(scaled.max * b),
    ticks: scaled.ticks.map((t) => clean(t * b)),
  };
  const domain: [number, number] = [axis?.min ?? nice.min, axis?.max ?? nice.max];
  if (domain[0] === domain[1]) domain[1] = domain[0] + 1;
  const scale =
    kind === 'sqrt' ? scaleSqrt() : kind === 'pow' ? scalePow().exponent(2) : scaleLinear();
  const s = scale.domain(domain).range([rangeStart, rangeEnd]);
  const ticks = nice.ticks.filter(inside(domain));
  return wrap((v) => s(v), domain, ticks.length >= 2 ? ticks : domain, kind);
}

function inside(domain: [number, number]) {
  const [a, b] = domain;
  const eps = Math.abs(b - a) * 1e-9;
  return (t: number) => t >= Math.min(a, b) - eps && t <= Math.max(a, b) + eps;
}

function wrap(
  fn: (v: number) => number,
  domain: [number, number],
  ticks: number[],
  kind: AxisSpec['scale'],
): ValueScale {
  const scale = fn as ValueScale;
  scale.domain = domain;
  scale.ticks = ticks;
  scale.kind = kind;
  return scale;
}

/** How many gridlines fit a plot of this height: three to five, fewer on short plots. */
export function gridlineCount(plotHeight: number, rem: number): number {
  return Math.max(2, Math.min(5, Math.floor(plotHeight / (2.75 * rem)) + 1));
}
