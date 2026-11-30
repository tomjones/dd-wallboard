import { describe, expect, it } from 'vitest';
import { changeFigures } from '../../src/web/widgets/charts/Change';
import { histogram } from '../../src/web/widgets/charts/Distribution';
import { heatGrid } from '../../src/web/widgets/charts/Heatmap';
import { OTHER_KEY, shareText, slicesOf } from '../../src/web/widgets/charts/Pie';
import { cellText, planColumns } from '../../src/web/widgets/charts/Table';
import { latestValue } from '../../src/web/widgets/charts/Timeseries';
import { fitRows } from '../../src/web/widgets/charts/Toplist';
import { valueTone } from '../../src/web/widgets/charts/Value';
import { chartFixtures } from '../../src/web/widgets/charts/fixtures';
import { chartWidgets } from '../../src/web/widgets/charts';

describe('fitRows', () => {
  it('shares the height when every row fits, within the maximum', () => {
    expect(fitRows(4, 200, 30, 40, 20)).toEqual({ visible: 4, hidden: 0, rowHeight: 40 });
    expect(fitRows(5, 175, 30, 40, 20)).toEqual({ visible: 5, hidden: 0, rowHeight: 35 });
  });
  it('keeps room for "and N more" when rows do not fit', () => {
    expect(fitRows(25, 200, 30, 40, 20)).toEqual({ visible: 6, hidden: 19, rowHeight: 30 });
    expect(fitRows(0, 200, 30, 40, 20).visible).toBe(0);
  });
});

describe('table columns', () => {
  it('gives numbers their width, shares the rest among text, drops what cannot fit', () => {
    const plan = planColumns([200, 60, 80], [true, false, false], 400, 10, 50);
    expect(plan.map((p) => p.width)).toEqual([200, 60, 80]);
    const tight = planColumns([300, 60, 80], [true, false, false], 250, 10, 50);
    expect(tight[0]!.width).toBe(250 - 60 - 80 - 20);
    const dropped = planColumns([300, 60, 80, 90], [true, false, false, false], 200, 10, 50);
    expect(dropped.length).toBe(2);
  });
  it('formats numbers with their unit and gaps as a dash', () => {
    const col = {
      key: 'p',
      label: 'p95',
      type: 'number' as const,
      unit: { name: 'millisecond', short: 'ms', family: 'time', scaleFactor: 0.001 },
    };
    expect(cellText({ value: 1500 }, col)).toBe('1.5 s');
    expect(cellText({ value: null }, col)).toBe('–');
    expect(cellText({ value: -3 }, { key: 'n', label: 'n', type: 'number' })).toBe('−3');
  });
});

describe('changeFigures', () => {
  it('colors a rise good when a rise is wanted, and bad otherwise', () => {
    expect(changeFigures(110, 100, undefined, true)).toEqual({
      direction: 'up',
      absolute: '+10',
      percent: '10%',
      sentiment: 'good',
    });
    expect(changeFigures(110, 100, undefined, false).sentiment).toBe('bad');
    expect(changeFigures(90, 100, undefined, true)).toMatchObject({
      direction: 'down',
      absolute: '−10',
      sentiment: 'bad',
    });
  });
  it('handles no change, a missing value and a zero baseline', () => {
    expect(changeFigures(5, 5, undefined, true)).toMatchObject({
      direction: 'flat',
      sentiment: 'neutral',
    });
    expect(changeFigures(5, null, undefined, true).direction).toBe('none');
    expect(changeFigures(5, 0, undefined, true)).toMatchObject({ direction: 'up', percent: '' });
  });
});

describe('pie slices', () => {
  it('keeps eight slices and folds the rest into Other', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      key: `r${i}`,
      label: `R${i}`,
      value: 12 - i,
    }));
    const slices = slicesOf(rows);
    expect(slices.length).toBe(9);
    expect(slices[8]).toMatchObject({
      key: OTHER_KEY,
      value: 4 + 3 + 2 + 1,
      other: true,
      label: 'Other (4)',
    });
  });
  it('drops rows without a positive value', () => {
    expect(
      slicesOf([
        { key: 'a', label: 'a', value: null },
        { key: 'b', label: 'b', value: 0 },
        { key: 'c', label: 'c', value: 2 },
      ]),
    ).toHaveLength(1);
  });
  it('writes shares as whole percents with a floor', () => {
    expect(shareText(1, 3)).toBe('33%');
    expect(shareText(1, 1000)).toBe('<1%');
  });
});

describe('histogram and heat grid', () => {
  it('bins every value into round-edged bins', () => {
    const h = histogram([1, 2, 2, 3, 9.5], 5);
    expect(h.counts.reduce((a, b) => a + b, 0)).toBe(5);
    expect(h.edges[0]).toBeLessThanOrEqual(1);
    expect(h.edges[h.edges.length - 1]).toBeGreaterThan(9.5);
  });
  it('counts series per time column and value bucket', () => {
    const g = heatGrid(
      [0, 1, 2, 3],
      [
        [1, 1, 5, 5],
        [1, null, 5, 9],
      ],
      2,
      10,
      (v) => v,
    );
    expect(g.counts[0]![1]).toBe(3);
    expect(g.counts[1]![5]).toBe(3);
    expect(g.counts[1]![9]).toBe(1);
    expect(g.max).toBe(3);
  });
});

describe('registry and fixtures', () => {
  it('registers all nine chart widgets', () => {
    expect(Object.keys(chartWidgets).sort()).toEqual(
      [
        'change',
        'distribution',
        'heatmap',
        'pie',
        'table',
        'timeseries',
        'toplist',
        'treemap',
        'value',
      ].sort(),
    );
  });
  it('has several fixtures for every chart widget', () => {
    for (const type of Object.keys(chartWidgets)) {
      expect(chartFixtures.filter((f) => f.widget.type === type).length).toBeGreaterThanOrEqual(2);
    }
  });
  it('fills the tile with the value tone', () => {
    const item = chartFixtures.find((f) => f.name.startsWith('value, critical fill'))!;
    expect(valueTone(item.widget as never, item.data as never)).toEqual({
      level: 'critical',
      emphasis: 'fill',
    });
  });
  it('finds the latest value past trailing gaps', () => {
    expect(
      latestValue([
        [1, 3],
        [2, 4],
        [3, null],
      ]),
    ).toBe(4);
    expect(latestValue([[1, null]])).toBeNull();
  });
});
