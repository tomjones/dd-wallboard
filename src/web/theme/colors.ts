/**
 * Data colors, for canvas and SVG code. src/web/styles/tokens.css carries the
 * same values for plain CSS; change both together.
 *
 * The categorical order is fixed. It was validated for color-blind separation
 * between neighbors against both wall colors, so series take slots in order
 * and never skip or shuffle.
 */
import { interpolateLab, piecewise } from 'd3-interpolate';
import type { Hue, Palette, ToneLevel } from '../../shared/model';

export type Theme = 'dark' | 'light';

export const WALL: Record<Theme, string> = { dark: '#0f1724', light: '#f5f7fa' };

export const INK: Record<Theme, { primary: string; secondary: string; tertiary: string }> = {
  dark: { primary: '#eef2f7', secondary: '#a3afbf', tertiary: '#6b788c' },
  light: { primary: '#131b28', secondary: '#4d596b', tertiary: '#7e899b' },
};

/** Categorical slots: blue, orange, aqua, yellow, magenta, green, violet, red. */
export const SERIES: Record<Theme, readonly string[]> = {
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
};

/** Shown for every series past the eighth. A ninth hue is never generated. */
export const SERIES_OVERFLOW: Record<Theme, string> = { dark: '#6b788c', light: '#7e899b' };

/** Slot indexes used by Datadog's "cool" and "warm" palettes. */
const COOL_SLOTS = [0, 2, 6, 5];
const WARM_SLOTS = [1, 3, 7, 4];

/**
 * One-hue ramps from "almost nothing" to "the most". On the dark wall the low
 * end recedes into the wall; on the light wall it is a pale tint.
 */
const RAMP: Record<Theme, Record<Exclude<Hue, 'pink' | 'yellow'>, [string, string, string]>> = {
  dark: {
    blue: ['#1b3554', '#338ced', '#9dc8f7'],
    orange: ['#4a2a18', '#e76624', '#f8b089'],
    green: ['#143d1f', '#0aac23', '#74dc85'],
    purple: ['#2b2456', '#7a66e6', '#c0b5f7'],
    red: ['#4d1f22', '#dc4a4b', '#f5a3a4'],
    gray: ['#273142', '#6b788c', '#c3ccd8'],
  },
  light: {
    blue: ['#cce3fd', '#338ced', '#0e3d7e'],
    orange: ['#fde0cf', '#f47230', '#9c3d0c'],
    green: ['#cdefd2', '#22a838', '#005c0d'],
    purple: ['#e0d9fb', '#7c62e8', '#3a249e'],
    red: ['#fbd5d5', '#ec4647', '#9c1c1d'],
    gray: ['#e3e7ec', '#8f9aab', '#3d4758'],
  },
};

const STATUS: Record<Theme, Record<ToneLevel, { fill: string; on: string; text: string }>> = {
  dark: {
    good: { fill: '#0d9a2a', on: '#ffffff', text: '#53c556' },
    warning: { fill: '#f2a90f', on: '#1c1400', text: '#fbb315' },
    critical: { fill: '#d93a3b', on: '#ffffff', text: '#f47a7b' },
    info: { fill: '#2a7fe0', on: '#ffffff', text: '#6aabf1' },
    neutral: { fill: '#2a364a', on: '#eef2f7', text: '#a3afbf' },
  },
  light: {
    good: { fill: '#0a9a22', on: '#ffffff', text: '#006c10' },
    warning: { fill: '#fbb315', on: '#1c1400', text: '#8a5a00' },
    critical: { fill: '#dc3c3d', on: '#ffffff', text: '#c22d2e' },
    info: { fill: '#257de0', on: '#ffffff', text: '#1757ac' },
    neutral: { fill: '#dfe4eb', on: '#131b28', text: '#4d596b' },
  },
};

type RampHue = keyof (typeof RAMP)['dark'];

function rampHue(palette: Palette): RampHue {
  switch (palette) {
    case 'orange':
    case 'warm':
      return 'orange';
    case 'green':
      return 'green';
    case 'purple':
      return 'purple';
    case 'red':
      return 'red';
    case 'gray':
      return 'gray';
    default:
      return 'blue';
  }
}

/** The color of a status, as a tile fill, the ink on that fill, or a text color. */
export function statusColor(theme: Theme, level: ToneLevel) {
  return STATUS[theme][level];
}

/**
 * A magnitude color: `t` runs from 0 (least) to 1 (most) along one hue.
 * Use for heatmap cells, map regions and host tiles.
 */
export function rampColor(theme: Theme, palette: Palette, t: number): string {
  const stops = RAMP[theme][rampHue(palette)];
  return piecewise(interpolateLab, stops)(Math.min(1, Math.max(0, t)));
}

/**
 * The colors for `count` series drawn with one palette, in series order.
 * Categorical palettes hand out the fixed slots and then the overflow gray;
 * one-hue palettes spread the series along the upper part of the ramp.
 */
export function seriesColors(theme: Theme, palette: Palette, count: number): string[] {
  const slots = SERIES[theme];
  if (palette === 'categorical' || palette === 'semantic') {
    return Array.from({ length: count }, (_, i) => slots[i] ?? SERIES_OVERFLOW[theme]);
  }
  if (palette === 'cool' || palette === 'warm') {
    const order = palette === 'cool' ? COOL_SLOTS : WARM_SLOTS;
    return Array.from({ length: count }, (_, i) => {
      const slot = order[i];
      return slot === undefined ? SERIES_OVERFLOW[theme] : slots[slot]!;
    });
  }
  if (count <= 1) return [RAMP[theme][rampHue(palette)][1]];
  // Stay clear of the end that fades into the wall, so every series is visible.
  return Array.from({ length: count }, (_, i) =>
    rampColor(theme, palette, 0.4 + (0.6 * i) / (count - 1)),
  );
}

/**
 * The color a "semantic" palette gives a series, from what its label says:
 * errors red, warnings yellow, successes green. Undefined when the label
 * carries no status, in which case the series takes its categorical slot.
 */
export function semanticColor(theme: Theme, label: string): string | undefined {
  const text = label.toLowerCase();
  const status = STATUS[theme];
  if (
    /(^|[^a-z])(error|err|critical|emergency|fail(ed|ure)?|alert|5\d\d|5xx|denied|deny)([^a-z]|$)/.test(
      text,
    )
  )
    return status.critical.fill;
  if (/(^|[^a-z])(warn(ing)?|4\d\d|4xx|throttl\w*|retry)([^a-z]|$)/.test(text))
    return status.warning.fill;
  if (/(^|[^a-z])(ok|success(ful)?|pass(ed)?|2\d\d|2xx|healthy|allow(ed)?)([^a-z]|$)/.test(text))
    return status.good.fill;
  if (/(^|[^a-z])(info|notice|3\d\d|3xx)([^a-z]|$)/.test(text)) return status.info.fill;
  return undefined;
}
