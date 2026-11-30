import { describe, expect, it } from 'vitest';
import {
  isPresetId,
  isTimeframeId,
  liveSpan,
  presetFor,
  rangeFor,
  resolvePreset,
  resolveTimeframe,
} from '../../src/shared/timeframes';
import { formatRoute, parseRoute } from '../../src/web/lib/route';
import { initialTimeframe, parseTab } from '../../src/web/board/Wall';

const HOUR = 3_600_000;
const TWO_WEEKS = { ms: 14 * 24 * HOUR, label: 'Past 2 weeks', short: '2w' };
const ONE_DAY = { ms: 24 * HOUR, label: 'Past day', short: '1d' };

describe('timeframes', () => {
  it('accepts "default" as an id but not as a preset', () => {
    expect(isTimeframeId('default')).toBe(true);
    expect(isPresetId('default')).toBe(false);
    expect(isPresetId('4h')).toBe(true);
    expect(isTimeframeId('2w')).toBe(false);
  });

  it('resolves "default" to the board default, or the past hour', () => {
    expect(resolveTimeframe('default', TWO_WEEKS)).toEqual(TWO_WEEKS);
    expect(resolveTimeframe('default')).toEqual({ ms: HOUR, label: 'Past hour', short: '1h' });
    expect(resolveTimeframe('4h', TWO_WEEKS).label).toBe('Past 4 hours');
    expect(rangeFor('default', 1_000_000_000_000, TWO_WEEKS)).toEqual({
      from: 1_000_000_000_000 - TWO_WEEKS.ms,
      to: 1_000_000_000_000,
    });
  });

  it('names live spans and finds matching presets', () => {
    expect(liveSpan('week', 2)).toEqual(TWO_WEEKS);
    expect(liveSpan('day', 1)).toEqual(ONE_DAY);
    expect(liveSpan('hour', 1)?.label).toBe('Past hour');
    expect(liveSpan('fortnight', 1)).toBeUndefined();
    expect(liveSpan('day', 0)).toBeUndefined();
    expect(presetFor(ONE_DAY)).toBe('1d');
    expect(presetFor(TWO_WEEKS)).toBeUndefined();
    expect(resolvePreset('default', ONE_DAY)).toBe('1d');
    expect(resolvePreset('default', TWO_WEEKS)).toBe('1h');
  });
});

describe('the timeframe a board opens on', () => {
  it('uses the dashboard default when nothing was chosen', () => {
    expect(initialTimeframe(undefined, TWO_WEEKS)).toBe('default');
    expect(initialTimeframe(undefined, ONE_DAY)).toBe('1d');
    expect(initialTimeframe(undefined, undefined)).toBe('1h');
  });

  it('keeps a choice from the address or from before', () => {
    expect(initialTimeframe('4h', TWO_WEEKS)).toBe('4h');
    expect(initialTimeframe('default', ONE_DAY)).toBe('1d');
    expect(initialTimeframe('default', undefined)).toBe('1h');
  });
});

describe('tabs in the address', () => {
  const tabs = [
    { id: 'a', name: 'Overview' },
    { id: 'b', name: 'Latency and hosts' },
    { id: 'c', name: '3' },
  ];

  it('reads a name in any case, a position, or "all"', () => {
    expect(parseTab('overview', tabs)).toBe(0);
    expect(parseTab('LATENCY AND HOSTS', tabs)).toBe(1);
    expect(parseTab('2', tabs)).toBe(1);
    // A tab named "3" wins over the third position.
    expect(parseTab('3', tabs)).toBe(2);
    expect(parseTab('all', tabs)).toBe('all');
    expect(parseTab('9', tabs)).toBeUndefined();
    expect(parseTab('Nope', tabs)).toBeUndefined();
    expect(parseTab('all', [])).toBeUndefined();
  });

  it('round-trips through the route', () => {
    const route = parseRoute('#/board/abc?tf=default&tab=Latency%20and%20hosts');
    expect(route).toMatchObject({
      name: 'board',
      params: { timeframe: 'default', tab: 'Latency and hosts' },
    });
    expect(formatRoute(route)).toBe('#/board/abc?tf=default&tab=Latency%20and%20hosts');
  });
});
