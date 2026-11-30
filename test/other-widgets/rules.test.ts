import { describe, expect, it } from 'vitest';
import atlas from 'world-atlas/countries-110m.json';
import type { MonitorState, MonitorsData, WidgetOf } from '../../src/shared/model';
import {
  alpha2ToNumeric,
  countryName,
  normalizeAlpha2,
  numericToAlpha2,
} from '../../src/web/widgets/other/countries';
import {
  allOk,
  countEntries,
  monitorsTone,
  worstFirst,
} from '../../src/web/widgets/other/monitorRules';
import {
  budgetText,
  formatAchieved,
  targetDecimals,
  windowLabel,
} from '../../src/web/widgets/other/sloRules';
import { checkTone } from '../../src/web/widgets/other/Check';
import { geoPosition } from '../../src/web/widgets/other/Geomap';
import { rampPosition } from '../../src/web/widgets/other/ScaleLegend';

function monitorsWidget(emphasis: 'fill' | 'text'): WidgetOf<'monitors'> {
  return {
    id: 'm',
    type: 'monitors',
    sourceType: 'manage_status',
    rect: { x: 0, y: 0, w: 3, h: 2 },
    needsData: true,
    spec: { display: 'counts', unit: 'monitors', hideOk: false, emphasis },
  };
}

function data(counts: Partial<Record<MonitorState, number>>): MonitorsData {
  return {
    kind: 'monitors',
    counts: { alert: 0, warn: 0, no_data: 0, ok: 0, muted: 0, unknown: 0, ...counts },
    items: [],
  };
}

describe('monitors tone', () => {
  const fill = monitorsWidget('fill');

  it('is critical when any monitor alerts', () => {
    expect(monitorsTone(fill, data({ alert: 1, warn: 3, ok: 40 }))).toEqual({
      level: 'critical',
      emphasis: 'fill',
    });
  });

  it('is warning when any warns and none alert', () => {
    expect(monitorsTone(fill, data({ warn: 2, ok: 40 }))?.level).toBe('warning');
  });

  it('is good when everything is OK', () => {
    expect(monitorsTone(fill, data({ ok: 12 }))?.level).toBe('good');
    expect(monitorsTone(fill, data({ ok: 12, muted: 2 }))?.level).toBe('good');
  });

  it('paints nothing for missing data, no monitors, or text emphasis', () => {
    expect(monitorsTone(fill, data({ no_data: 1, ok: 10 }))).toBeUndefined();
    expect(monitorsTone(fill, data({}))).toBeUndefined();
    expect(monitorsTone(monitorsWidget('text'), data({ alert: 4 }))).toBeUndefined();
  });

  it('counts only the states that have any, and OK hides on request', () => {
    const d = data({ alert: 1, no_data: 2, ok: 9 });
    expect(countEntries(d, false).map((e) => e.state)).toEqual(['alert', 'no_data', 'ok']);
    expect(countEntries(d, true).map((e) => e.state)).toEqual(['alert', 'no_data']);
    expect(countEntries(data({ ok: 9 }), true).map((e) => e.state)).toEqual(['ok']);
    expect(allOk(data({ ok: 9 }))).toBe(true);
  });

  it('orders monitors worst first, then by priority, then newest', () => {
    const items = worstFirst([
      { id: 'ok', name: '', state: 'ok' },
      { id: 'warn', name: '', state: 'warn' },
      { id: 'alert-p3', name: '', state: 'alert', priority: 3 },
      { id: 'alert-p1-old', name: '', state: 'alert', priority: 1, since: 100 },
      { id: 'alert-p1-new', name: '', state: 'alert', priority: 1, since: 200 },
      { id: 'nodata', name: '', state: 'no_data' },
    ]);
    expect(items.map((item) => item.id)).toEqual([
      'alert-p1-new',
      'alert-p1-old',
      'alert-p3',
      'warn',
      'nodata',
      'ok',
    ]);
  });
});

describe('check tone', () => {
  const widget = {} as WidgetOf<'check'>;
  it('fills the tile for critical and warning only', () => {
    expect(checkTone(widget, { kind: 'check', state: 'critical' })?.level).toBe('critical');
    expect(checkTone(widget, { kind: 'check', state: 'warn' })?.level).toBe('warning');
    expect(checkTone(widget, { kind: 'check', state: 'ok' })).toBeUndefined();
    expect(checkTone(widget, { kind: 'check', state: 'unknown' })).toBeUndefined();
  });
});

describe('slo formatting', () => {
  it('reads the precision from the target', () => {
    expect(targetDecimals(99.9)).toBe(1);
    expect(targetDecimals(99.95)).toBe(2);
    expect(targetDecimals(99)).toBe(0);
  });

  it('cuts the achieved figure so a miss never rounds up to the target', () => {
    expect(formatAchieved(99.949, 99.95)).toBe('99.94');
    expect(formatAchieved(99.962, 99.9)).toBe('99.9');
    expect(formatAchieved(99.31, 99.5)).toBe('99.3');
    expect(formatAchieved(97.46, 95)).toBe('97.4');
    expect(formatAchieved(null, 99.9)).toBe('–');
  });

  it('names windows and budgets plainly', () => {
    expect(windowLabel('30d')).toBe('30 days');
    expect(windowLabel('1w')).toBe('1 week');
    expect(budgetText(62)).toBe('62% of budget left');
    expect(budgetText(-38)).toBe('Over budget by 38%');
    expect(budgetText(0)).toBe('Budget spent');
    expect(budgetText(null)).toBe('No budget data');
  });
});

describe('country codes', () => {
  it('maps alpha-2 to the numeric ids world-atlas uses', () => {
    expect(alpha2ToNumeric('US')).toBe('840');
    expect(alpha2ToNumeric('gb')).toBe('826');
    expect(alpha2ToNumeric('UK')).toBe('826');
    expect(alpha2ToNumeric('AF')).toBe('004');
    expect(alpha2ToNumeric('ZZ')).toBeUndefined();
    expect(numericToAlpha2('36')).toBe('AU');
    expect(normalizeAlpha2(' de ')).toBe('DE');
  });

  it('covers every country the atlas draws with an id', () => {
    const geometries = (
      atlas as unknown as { objects: { countries: { geometries: { id?: string }[] } } }
    ).objects.countries.geometries;
    const missing = geometries
      .filter((g) => g.id !== undefined && !numericToAlpha2(g.id))
      .map((g) => g.id);
    expect(missing).toEqual([]);
    for (const g of geometries) {
      if (g.id === undefined) continue;
      expect(alpha2ToNumeric(numericToAlpha2(g.id)!)).toBe(g.id);
    }
  });

  it('names countries for the top-three list', () => {
    expect(countryName('DE')).toBe('Germany');
  });
});

describe('ramp positions', () => {
  it('spreads host values from min to max and reverses on flip', () => {
    expect(rampPosition(10, 10, 20)).toBe(0);
    expect(rampPosition(20, 10, 20)).toBe(1);
    expect(rampPosition(15, 10, 20, true)).toBe(0.5);
    expect(rampPosition(5, 5, 5)).toBe(0.5);
  });

  it('lifts the smallest country value clear of the track color', () => {
    expect(geoPosition(1, 1, 100, false)).toBeGreaterThan(0.1);
    expect(geoPosition(100, 1, 100, false)).toBe(1);
    expect(geoPosition(100, 1, 100, true)).toBe(0);
  });
});
