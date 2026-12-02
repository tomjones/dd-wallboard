import { describe, expect, it } from 'vitest';
import { tickBase, valueTickLabel } from '../../src/web/charts/axes';
import { fitFigure, STRETCH_STEPS } from '../../src/web/charts/fit';
import { fitValue } from '../../src/web/charts/valueFit';
import { barWidthFor, stackAreas } from '../../src/web/widgets/charts/Timeseries';
import { treemapHue, treemapShade } from '../../src/web/widgets/charts/Treemap';
import { inkOn } from '../../src/web/charts/ink';
import { fitColumn, flowLegend, legendPlacement } from '../../src/web/charts/legendLayout';
import { tweenAt } from '../../src/web/charts/motion';
import { logTicks, niceTicks, valueScale } from '../../src/web/charts/scale';
import {
  assignSeriesColors,
  assignSlots,
  type SlotMemory,
} from '../../src/web/charts/seriesColors';
import { alignSeries, barPath, stackSeries } from '../../src/web/charts/stack';
import { pickTimeStep, timeTicks } from '../../src/web/charts/timeAxis';
import { INK, SERIES, SERIES_OVERFLOW, statusColor } from '../../src/web/theme/colors';
import type { Unit } from '../../src/shared/model';

describe('niceTicks', () => {
  it('covers the data with round steps and at most the asked number of ticks', () => {
    expect(niceTicks(0, 87, 5)).toEqual({
      min: 0,
      max: 100,
      step: 25,
      ticks: [0, 25, 50, 75, 100],
    });
    const t = niceTicks(3.2, 9.7, 4);
    expect(t.ticks.length).toBeLessThanOrEqual(4);
    expect(t.min).toBeLessThanOrEqual(3.2);
    expect(t.max).toBeGreaterThanOrEqual(9.7);
  });

  it('uses steps of 1, 2, 2.5 or 5 times a power of ten', () => {
    for (const [lo, hi, n] of [
      [0, 1234, 5],
      [-40, 260, 4],
      [0.001, 0.0173, 5],
      [12, 13, 3],
    ] as const) {
      const t = niceTicks(lo, hi, n);
      const mantissa = t.step / Math.pow(10, Math.floor(Math.log10(t.step)));
      expect([1, 2, 2.5, 5]).toContain(Number(mantissa.toFixed(6)));
      expect(t.ticks.length).toBeLessThanOrEqual(n);
      expect(t.ticks.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('handles a flat series and reversed bounds', () => {
    expect(niceTicks(0, 0).ticks).toEqual([0, 0.5, 1]);
    const flat = niceTicks(50, 50, 5);
    expect(flat.min).toBeLessThan(50);
    expect(flat.max).toBeGreaterThan(50);
    expect(niceTicks(10, 0, 3).min).toBe(0);
  });

  it('gives log ticks at powers of ten', () => {
    expect(logTicks(2, 9000, 5).ticks).toEqual([1, 10, 100, 1000, 10000]);
    expect(logTicks(2, 9000, 3).ticks).toEqual([1, 100, 10000]);
  });
});

describe('valueScale', () => {
  it('includes zero unless told not to, and honors min and max', () => {
    expect(valueScale(40, 80, { scale: 'linear', includeZero: true }, 100, 0, 5).domain[0]).toBe(0);
    expect(valueScale(40, 80, { scale: 'linear', includeZero: false }, 100, 0, 5).domain[0]).toBe(
      40,
    );
    const fixed = valueScale(40, 80, { scale: 'linear', includeZero: true, max: 100 }, 100, 0, 5);
    expect(fixed.domain).toEqual([0, 100]);
    expect(fixed(100)).toBe(0);
    expect(fixed(0)).toBe(100);
  });

  it('puts ticks on round multiples of a base', () => {
    const GiB = 1024 ** 3;
    const s = valueScale(0, 2.79 * GiB, { scale: 'linear', includeZero: true }, 100, 0, 4, GiB);
    expect(s.ticks).toEqual([0, GiB, 2 * GiB, 3 * GiB]);
  });

  it('draws log scales over positive domains', () => {
    const s = valueScale(2, 9000, { scale: 'log', includeZero: false }, 100, 0, 5);
    expect(s.domain).toEqual([1, 10000]);
    expect(s(100)).toBeCloseTo(50);
  });
});

describe('tickBase and tick labels', () => {
  const bytes: Unit = { name: 'byte', short: 'B', family: 'bytes', scaleFactor: 1 };
  const ms: Unit = { name: 'millisecond', short: 'ms', family: 'time', scaleFactor: 0.001 };
  it('steps bytes by powers of 1024 and long times by minutes or hours', () => {
    expect(tickBase(bytes, 3e9)).toBe(1024 ** 3);
    expect(tickBase(bytes, 500)).toBe(1);
    expect(tickBase(ms, 900)).toBe(1);
    expect(tickBase(ms, 5 * 60_000)).toBe(60_000);
    expect(tickBase(ms, 3 * 3_600_000)).toBe(3_600_000);
    expect(tickBase(undefined, 1e6)).toBe(1);
  });
  it('writes negative ticks with a true minus sign', () => {
    expect(valueTickLabel(-200)).toBe('−200');
    expect(valueTickLabel(1024 ** 3, bytes)).toBe('1 GiB');
  });
});

describe('time ticks', () => {
  const HOUR = 3_600_000;
  it('picks wider steps as the range grows or the room shrinks', () => {
    // Ten-minute steps make six ticks 167 px apart: both limits hold.
    expect(pickTimeStep(0, HOUR, 1000, 100, 6).ms).toBe(10 * 60_000);
    expect(pickTimeStep(0, HOUR, 1000, 100, 4).ms).toBe(15 * 60_000);
    expect(pickTimeStep(0, HOUR, 300, 100, 6).ms).toBe(30 * 60_000);
    expect(pickTimeStep(0, 7 * 24 * HOUR, 1500, 100, 8)).toMatchObject({ unit: 'day', count: 1 });
    expect(pickTimeStep(0, 90 * 24 * HOUR, 1500, 100, 6)).toMatchObject({ unit: 'week', count: 2 });
    expect(pickTimeStep(0, 90 * 24 * HOUR, 1500, 100, 4)).toMatchObject({
      unit: 'month',
      count: 1,
    });
  });
  it('keeps ticks apart and inside the range', () => {
    const from = Date.UTC(2026, 10, 30, 9, 7);
    const to = from + 4 * HOUR;
    const ticks = timeTicks(from, to, 800, 100, 6);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThanOrEqual(7);
    for (const t of ticks) {
      expect(t.t).toBeGreaterThanOrEqual(from);
      expect(t.t).toBeLessThanOrEqual(to);
      expect(t.label.length).toBeGreaterThan(0);
    }
    for (let i = 1; i < ticks.length; i += 1) {
      expect(((ticks[i]!.t - ticks[i - 1]!.t) / (to - from)) * 800).toBeGreaterThanOrEqual(100);
    }
  });
  it('returns nothing for an empty range', () => {
    expect(timeTicks(10, 10, 500, 50)).toEqual([]);
  });
});

describe('stacking', () => {
  it('stacks positives up and negatives down, skipping gaps and zeros', () => {
    const r = stackSeries([
      [1, -2, null],
      [3, -1, 4],
      [0, 5, 2],
    ]);
    expect(r.max).toBe(6);
    expect(r.min).toBe(-3);
    const slot0 = r.segments.filter((s) => s.slot === 0);
    expect(slot0.map((s) => [s.y0, s.y1])).toEqual([
      [0, 1],
      [1, 4],
    ]);
    expect(slot0.map((s) => s.outer)).toEqual([false, true]);
    const slot1 = r.segments.filter((s) => s.slot === 1);
    expect(slot1.map((s) => [s.series, s.y0, s.y1, s.outer])).toEqual([
      [0, 0, -2, false],
      [1, -2, -3, true],
      [2, 0, 5, true],
    ]);
  });

  it('aligns series onto one list of times', () => {
    const { times, values } = alignSeries([
      {
        points: [
          [1, 10],
          [3, 30],
        ],
      },
      {
        points: [
          [2, 2],
          [3, null],
        ],
      },
    ]);
    expect(times).toEqual([1, 2, 3]);
    expect(values).toEqual([
      [10, null, 30],
      [null, 2, null],
    ]);
  });

  it('rounds only the data end of a bar', () => {
    expect(barPath(10, 100, 50, 20, 4)).toBe('M0,100L0,54Q0,50 4,50L16,50Q20,50 20,54L20,100Z');
    expect(barPath(10, 100, 50, 20, 0)).toBe('M0,50h20v50h-20Z');
  });
});

describe('series colors', () => {
  it('keeps a key in its slot while others come and go', () => {
    let memory: SlotMemory = assignSlots(new Map(), ['a', 'b', 'c'], 8);
    expect([...memory.entries()]).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 2],
    ]);
    memory = assignSlots(memory, ['c', 'd'], 8);
    expect(memory.get('c')).toBe(2);
    // 'd' avoids the slots 'a' and 'b' held, so they can come back to them.
    expect(memory.get('d')).toBe(3);
    memory = assignSlots(memory, ['a', 'b', 'c', 'd'], 8);
    expect([memory.get('a'), memory.get('b'), memory.get('c'), memory.get('d')]).toEqual([
      0, 1, 2, 3,
    ]);
  });

  it('sends keys past the capacity to overflow', () => {
    const keys = Array.from({ length: 10 }, (_, i) => `k${i}`);
    const memory = assignSlots(new Map(), keys, 8);
    expect(memory.get('k7')).toBe(7);
    expect(memory.get('k8')).toBe(-1);
    expect(memory.get('k9')).toBe(-1);
  });

  it('colors categorical series by slot, overflow in gray, and semantic labels by meaning', () => {
    const memory = new Map<string, SlotMemory>();
    const series = Array.from({ length: 9 }, (_, i) => ({
      key: `s${i}`,
      label: `host-${i}`,
      palette: 'categorical' as const,
      group: 0,
    }));
    const colors = assignSeriesColors('dark', series, memory);
    expect(colors.get('s0')).toBe(SERIES.dark[0]);
    expect(colors.get('s7')).toBe(SERIES.dark[7]);
    expect(colors.get('s8')).toBe(SERIES_OVERFLOW.dark);

    const semantic = assignSeriesColors(
      'light',
      [
        { key: 'ok', label: '2xx', palette: 'semantic', group: 0 },
        { key: 'err', label: '5xx', palette: 'semantic', group: 0 },
        { key: 'other', label: 'GET /parcels', palette: 'semantic', group: 0 },
      ],
      new Map(),
    );
    expect(semantic.get('ok')).toBe(statusColor('light', 'good').fill);
    expect(semantic.get('err')).toBe(statusColor('light', 'critical').fill);
    expect(semantic.get('other')).toBe(SERIES.light[0]);
  });

  it('keeps colors stable across refreshes when an earlier series drops out', () => {
    const memory = new Map<string, SlotMemory>();
    const mk = (keys: string[]) =>
      keys.map((key) => ({ key, label: key, palette: 'categorical' as const, group: 0 }));
    const first = assignSeriesColors('dark', mk(['a', 'b', 'c']), memory);
    const second = assignSeriesColors('dark', mk(['b', 'c']), memory);
    expect(second.get('b')).toBe(first.get('b'));
    expect(second.get('c')).toBe(first.get('c'));
  });

  it('shares the categorical slots across requests', () => {
    const colors = assignSeriesColors(
      'dark',
      [
        { key: 'q0', label: 'a', palette: 'categorical', group: 0 },
        { key: 'q1', label: 'b', palette: 'categorical', group: 1 },
      ],
      new Map(),
    );
    expect(colors.get('q0')).not.toBe(colors.get('q1'));
  });
});

describe('fitFigure', () => {
  // A line 2 px wide per px of font size at 100% stretch, narrowing in proportion.
  const widthPerPx = (stretch: number) => 2 * (stretch / 100);

  it('takes the height-limited size when the line fits at full width', () => {
    const r = fitFigure({ width: 1000, height: 72, inkPerPx: 0.72, widthPerPx });
    expect(r).toEqual({ size: 100, stretch: 100, overflow: false });
  });

  it('narrows the width step by step before shrinking', () => {
    // At size 100 the line is 200 px at 100%; 170 px of room needs 85% or less.
    const r = fitFigure({ width: 170, height: 72, inkPerPx: 0.72, widthPerPx });
    expect(r.size).toBe(100);
    expect(r.stretch).toBe(82);
  });

  it('shrinks at the narrowest step when narrowing is not enough', () => {
    const r = fitFigure({ width: 70, height: 72, inkPerPx: 0.72, widthPerPx });
    const narrowest = STRETCH_STEPS[STRETCH_STEPS.length - 1]!;
    expect(r.stretch).toBe(narrowest);
    // The size at which the narrowest line is exactly 70 px wide.
    expect(r.size).toBeCloseTo(70 / widthPerPx(narrowest));
    expect(widthPerPx(r.stretch) * r.size).toBeLessThanOrEqual(70 + 1e-9);
  });

  it('honors the maximum size and reports overflow below the minimum', () => {
    expect(
      fitFigure({ width: 1000, height: 720, inkPerPx: 0.72, widthPerPx, maxSize: 300 }).size,
    ).toBe(300);
    expect(
      fitFigure({ width: 5, height: 72, inkPerPx: 0.72, widthPerPx, minSize: 8 }),
    ).toMatchObject({
      size: 8,
      overflow: true,
    });
  });
});

describe('legend layout', () => {
  it('fits a column and keeps a row for "and N more"', () => {
    expect(fitColumn(5, 200, 24)).toEqual({ visible: 5, hidden: 0 });
    expect(fitColumn(12, 100, 24)).toEqual({ visible: 3, hidden: 9 });
    expect(fitColumn(3, 10, 24)).toEqual({ visible: 0, hidden: 3 });
  });

  it('wraps entries into lines and caps them with room for "and N more"', () => {
    const widths = [100, 100, 100, 100, 100, 100, 100];
    expect(flowLegend(widths, 1000, 10, 2, () => 60)).toEqual({
      lines: [[0, 1, 2, 3, 4, 5, 6]],
      hidden: 0,
    });
    expect(flowLegend(widths.slice(0, 6), 330, 10, 2, () => 60)).toEqual({
      lines: [
        [0, 1, 2],
        [3, 4, 5],
      ],
      hidden: 0,
    });
    const capped = flowLegend(widths, 330, 10, 2, () => 60);
    expect(capped.lines).toEqual([
      [0, 1, 2],
      [3, 4],
    ]);
    expect(capped.hidden).toBe(2);
    // The last line plus the "more" entry fits.
    expect(100 + 10 + 100 + 10 + 60).toBeLessThanOrEqual(330);
  });

  it('puts the legend right only on wide charts', () => {
    expect(legendPlacement(1, 1000, 300, 150, 16)).toBe('none');
    expect(legendPlacement(3, 1000, 300, 150, 16)).toBe('right');
    expect(legendPlacement(3, 400, 300, 150, 16)).toBe('below');
    expect(legendPlacement(3, 450, 200, 150, 16)).toBe('below');
  });
});

describe('motion and ink', () => {
  it('tweens from the old value to the new one and lands exactly', () => {
    expect(tweenAt(0, 100, 0, 450)).toBe(0);
    expect(tweenAt(0, 100, 225, 450)).toBeGreaterThan(50);
    expect(tweenAt(0, 100, 450, 450)).toBe(100);
    expect(tweenAt(0, 100, 10, 0)).toBe(100);
  });

  it('puts dark ink on bright fills and light ink on the rest', () => {
    expect(inkOn(statusColor('dark', 'warning').fill)).toBe(INK.light.primary);
    expect(inkOn(statusColor('dark', 'critical').fill)).toBe(INK.dark.primary);
    expect(inkOn(SERIES.dark[0]!)).toBe(INK.dark.primary);
  });
});

describe('fitValue', () => {
  // Figures 0.55 px wide per px of size per character at 100% stretch; units 0.5.
  const input = (text: string, unit: string, width: number, height: number) => ({
    text,
    unit,
    unitFirst: false,
    width,
    height,
    maxSize: 1000,
    minUnitPx: 0,
    figureWidth: (stretch: number) => 0.55 * text.length * (stretch / 100),
    unitWidth: 0.5 * unit.length,
    ascent: 0.72,
    descent: 0,
    unitAscent: 0.55,
    unitDescent: 0,
  });

  it('keeps the figure at natural width with the unit at 36% when it fits', () => {
    const f = fitValue(input('62.98', '%', 1000, 72));
    expect(f).toMatchObject({ size: 100, stretch: 100, stacked: false });
    expect(f.unitSize).toBeCloseTo(36);
  });

  it('shrinks the unit before it narrows the figure', () => {
    // At size 100: figure 165, unit "req/s" 2.5 em. 36% needs 269 px; 26% needs 244.
    const f = fitValue(input('1.4', 'req/s', 250, 72));
    expect(f.stretch).toBe(100);
    expect(f.unitSize / f.size).toBeLessThan(0.36);
    expect(f.unitSize / f.size).toBeGreaterThanOrEqual(0.26);
  });

  it('narrows the figure, then shrinks it, only after the unit is at its smallest', () => {
    const narrowed = fitValue(input('1234', 'ms', 230, 72));
    expect(narrowed.size).toBe(100);
    expect(narrowed.stretch).toBeLessThan(100);
    expect(narrowed.unitSize / narrowed.size).toBeCloseTo(0.26);
    const shrunk = fitValue(input('1234', 'ms', 150, 72));
    expect(shrunk.stretch).toBe(75);
    expect(shrunk.size).toBeLessThan(100);
  });

  it('keeps a shrunk figure inside its box when the unit is at its floor size', () => {
    // A short tile beside its title: "0.0 down" in 54 px with a 14 px unit floor.
    const o = { ...input('0.0', 'down', 54, 40), minUnitPx: 14 };
    const f = fitValue(o);
    const width = f.size * o.figureWidth(f.stretch) + f.unitSize * o.unitWidth + f.gap;
    expect(f.unitSize).toBe(14);
    expect(width).toBeLessThanOrEqual(54);
    expect(width).toBeGreaterThan(53.9);
  });

  it('puts a long unit on its own line in a tall tile', () => {
    const f = fitValue(input('337', 'orders/min', 330, 200));
    expect(f.stacked).toBe(true);
    expect(f.stretch).toBe(100);
    expect(f.inkHeight).toBeLessThanOrEqual(200);
    // In a short tile the unit stays beside the figure.
    expect(fitValue(input('337', 'orders/min', 330, 60)).stacked).toBe(false);
  });
});

describe('stacked areas', () => {
  const series = (key: string, display: 'area' | 'line', group: number) =>
    ({
      key,
      label: key,
      display,
      group,
      palette: 'categorical',
      lineStyle: 'solid',
      lineWidth: 'normal',
      points: [],
    }) as never;

  it('piles areas of one request and leaves lone areas and lines alone', () => {
    const { plotted, floors } = stackAreas(
      [
        series('a', 'area', 0),
        series('b', 'area', 0),
        series('c', 'area', 1),
        series('d', 'line', 0),
      ],
      [
        [1, 2, null],
        [3, null, 4],
        [5, 5, 5],
        [7, 7, 7],
      ],
    );
    expect(plotted[0]).toEqual([1, 2, null]);
    expect(plotted[1]).toEqual([4, null, 4]);
    expect(floors[1]).toEqual([1, null, 0]);
    expect(floors[2]).toBeUndefined();
    expect(plotted[3]).toEqual([7, 7, 7]);
  });
});

describe('treemap color', () => {
  it('shades one hue by value, in blue unless the author picked a one-hue palette', () => {
    expect(treemapHue('categorical')).toBe('blue');
    expect(treemapHue('semantic')).toBe('blue');
    expect(treemapHue('green')).toBe('green');
    expect(treemapShade(100, 100)).toBeCloseTo(0.62);
    expect(treemapShade(0, 100)).toBeCloseTo(0.2);
    expect(treemapShade(50, 100)).toBeGreaterThan(treemapShade(20, 100));
  });
});

describe('bar width', () => {
  it('never lets neighboring bars overlap when the bucket is reported too wide', () => {
    // A bucket reported as 90 px, but three bars sit 10 px apart at the end.
    expect(barWidthFor([0, 200, 400, 410, 420], 90)).toBe(8);
    // Evenly spaced bars take the bucket, less the 2 px gap, up to 24 px.
    expect(barWidthFor([0, 12, 24], 12)).toBe(10);
    expect(barWidthFor([0, 100], 100)).toBe(24);
  });
});
