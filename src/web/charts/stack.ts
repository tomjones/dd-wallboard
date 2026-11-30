/**
 * Stacking for bar series. Positive values stack up from zero and negative
 * values stack down from zero, each in series order.
 */

export interface StackSegment {
  /** Index into the input series. */
  series: number;
  /** Index of the time slot. */
  slot: number;
  /** Value at the segment's baseline end and at its data end. */
  y0: number;
  y1: number;
  /** True for the outermost segment in its direction: it gets the rounded data end. */
  outer: boolean;
}

export interface StackResult {
  segments: StackSegment[];
  /** Lowest and highest stacked totals, for the scale. */
  min: number;
  max: number;
}

/**
 * Stacks `values[series][slot]`. Nulls and zeros draw nothing and do not
 * interrupt the stack.
 */
export function stackSeries(values: (number | null)[][]): StackResult {
  const slots = values.reduce((n, row) => Math.max(n, row.length), 0);
  const segments: StackSegment[] = [];
  let min = 0;
  let max = 0;
  for (let slot = 0; slot < slots; slot += 1) {
    let up = 0;
    let down = 0;
    let lastUp = -1;
    let lastDown = -1;
    for (let series = 0; series < values.length; series += 1) {
      const v = values[series]![slot];
      if (v === null || v === undefined || !Number.isFinite(v) || v === 0) continue;
      if (v > 0) {
        segments.push({ series, slot, y0: up, y1: up + v, outer: false });
        up += v;
        lastUp = segments.length - 1;
      } else {
        segments.push({ series, slot, y0: down, y1: down + v, outer: false });
        down += v;
        lastDown = segments.length - 1;
      }
    }
    if (lastUp >= 0) segments[lastUp]!.outer = true;
    if (lastDown >= 0) segments[lastDown]!.outer = true;
    max = Math.max(max, up);
    min = Math.min(min, down);
  }
  return { segments, min, max };
}

/**
 * Aligns series onto one shared list of times. Returns the sorted times and,
 * per series, its value at each time (null where it has none).
 */
export function alignSeries(series: { points: [number, number | null][] }[]): {
  times: number[];
  values: (number | null)[][];
} {
  const set = new Set<number>();
  for (const s of series) for (const [t] of s.points) set.add(t);
  const times = [...set].sort((a, b) => a - b);
  const index = new Map(times.map((t, i) => [t, i]));
  const values = series.map((s) => {
    const row: (number | null)[] = new Array(times.length).fill(null);
    for (const [t, v] of s.points) row[index.get(t)!] = v;
    return row;
  });
  return { times, values };
}

/**
 * The path of a bar from `base` to `end` (pixel y values; either may be the
 * larger), `width` wide, centered on `cx`, with the data end rounded.
 */
export function barPath(
  cx: number,
  base: number,
  end: number,
  width: number,
  radius: number,
): string {
  const x0 = cx - width / 2;
  const x1 = cx + width / 2;
  const height = Math.abs(end - base);
  const r = Math.max(0, Math.min(radius, width / 2, height));
  const dir = end < base ? 1 : -1; // 1 when the bar grows upward on screen
  if (r === 0) {
    const top = Math.min(base, end);
    return `M${x0},${top}h${width}v${height}h${-width}Z`;
  }
  // Start at the baseline left corner, go to the data end, round both corners, come back.
  const endInner = end + dir * r;
  return [
    `M${x0},${base}`,
    `L${x0},${endInner}`,
    `Q${x0},${end} ${x0 + r},${end}`,
    `L${x1 - r},${end}`,
    `Q${x1},${end} ${x1},${endInner}`,
    `L${x1},${base}`,
    'Z',
  ].join('');
}
