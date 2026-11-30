/**
 * Series color assignment. A series' color follows its key: once a key holds a
 * slot it keeps it while other series come and go, so a reader who learned
 * "checkout is blue" is never misled after a refresh.
 */
import { useRef } from 'react';
import type { Palette } from '../../shared/model';
import { SERIES, SERIES_OVERFLOW, semanticColor, seriesColors, type Theme } from '../theme/colors';

/** Slot memory: key to slot index. */
export type SlotMemory = Map<string, number>;

/**
 * Gives each key a slot below `capacity`, or -1 (overflow) when all are taken.
 * Keys keep the slot they held in `previous`. New keys take the lowest free
 * slot, preferring slots no absent key held, so a series that drops out and
 * comes back usually finds its old color.
 */
export function assignSlots(previous: SlotMemory, keys: string[], capacity: number): SlotMemory {
  const present = new Set(keys);
  const next: SlotMemory = new Map();
  const used = new Set<number>();
  for (const key of keys) {
    const slot = previous.get(key);
    if (slot !== undefined && slot >= 0 && slot < capacity && !used.has(slot)) {
      next.set(key, slot);
      used.add(slot);
    }
  }
  const reserved = new Set<number>();
  for (const [key, slot] of previous) if (!present.has(key)) reserved.add(slot);
  const free = (avoidReserved: boolean) => {
    for (let slot = 0; slot < capacity; slot += 1) {
      if (!used.has(slot) && !(avoidReserved && reserved.has(slot))) return slot;
    }
    return -1;
  };
  for (const key of keys) {
    if (next.has(key)) continue;
    const slot = free(true) >= 0 ? free(true) : free(false);
    next.set(key, slot);
    if (slot >= 0) used.add(slot);
  }
  // Remember absent keys whose slots nobody took, for when they return.
  for (const [key, slot] of previous) {
    if (!present.has(key) && !used.has(slot) && slot >= 0) next.set(key, slot);
  }
  return next;
}

export interface ColorableSeries {
  key: string;
  label: string;
  palette: Palette;
  group: number;
}

const CATEGORICAL_CAPACITY = 8;
const COOL_WARM_CAPACITY = 4;
const RAMP_CAPACITY = 8;

function poolOf(s: ColorableSeries): { id: string; capacity: number } {
  if (s.palette === 'categorical' || s.palette === 'semantic')
    return { id: 'categorical', capacity: CATEGORICAL_CAPACITY };
  if (s.palette === 'cool' || s.palette === 'warm')
    return { id: `${s.palette}:${s.group}`, capacity: COOL_WARM_CAPACITY };
  return { id: `${s.palette}:${s.group}`, capacity: RAMP_CAPACITY };
}

/**
 * Colors for a set of series. Semantic palettes color by meaning first;
 * categorical series share the eight fixed slots across requests; one-hue
 * palettes shade the series of one request along their ramp. `memory` holds
 * slot assignments per pool and is updated in place.
 */
export function assignSeriesColors(
  theme: Theme,
  series: ColorableSeries[],
  memory: Map<string, SlotMemory>,
): Map<string, string> {
  const colors = new Map<string, string>();
  const pools = new Map<string, { capacity: number; palette: Palette; keys: string[] }>();
  for (const s of series) {
    if (s.palette === 'semantic') {
      const color = semanticColor(theme, s.label);
      if (color) {
        colors.set(s.key, color);
        continue;
      }
    }
    const pool = poolOf(s);
    const entry = pools.get(pool.id) ?? { capacity: pool.capacity, palette: s.palette, keys: [] };
    entry.keys.push(s.key);
    pools.set(pool.id, entry);
  }
  for (const [id, pool] of pools) {
    const slots = assignSlots(memory.get(id) ?? new Map(), pool.keys, pool.capacity);
    memory.set(id, slots);
    const palette = pool.palette === 'semantic' ? 'categorical' : pool.palette;
    const ramp =
      palette === 'categorical'
        ? SERIES[theme]
        : seriesColors(
            theme,
            palette,
            palette === 'cool' || palette === 'warm'
              ? COOL_WARM_CAPACITY
              : Math.max(1, ...pool.keys.map((k) => (slots.get(k) ?? 0) + 1)),
          );
    for (const key of pool.keys) {
      const slot = slots.get(key) ?? -1;
      colors.set(key, slot >= 0 ? (ramp[slot] ?? SERIES_OVERFLOW[theme]) : SERIES_OVERFLOW[theme]);
    }
  }
  return colors;
}

/** Series colors that stay with their keys across renders of one chart. */
export function useSeriesColors(theme: Theme, series: ColorableSeries[]): Map<string, string> {
  const memory = useRef(new Map<string, SlotMemory>());
  return assignSeriesColors(theme, series, memory.current);
}

/** The one color of a single-series chart (toplist bars, a histogram) in a palette. */
export function singleColor(theme: Theme, palette: Palette, label = ''): string {
  if (palette === 'semantic') return semanticColor(theme, label) ?? SERIES[theme][0]!;
  if (palette === 'categorical' || palette === 'cool') return SERIES[theme][0]!;
  if (palette === 'warm') return SERIES[theme][1]!;
  return seriesColors(theme, palette, 1)[0]!;
}

/** Whether a color is the overflow gray every series past the eighth takes. */
export function isOverflow(theme: Theme, color: string): boolean {
  return color === SERIES_OVERFLOW[theme];
}
