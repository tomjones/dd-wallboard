import { describe, expect, it } from 'vitest';
import { formatValue } from '../../src/shared/format';
import type { Unit } from '../../src/shared/model';
import { tickBase } from '../../src/web/charts/axes';

const request: Unit = { name: 'request', short: 'req', family: 'network', scaleFactor: 1 };
const byte: Unit = { name: 'byte', short: 'B', family: 'bytes', scaleFactor: 1 };
const gigabit: Unit = { name: 'gigabit', short: 'Gb', family: 'bytes', scaleFactor: 125_000_000 };
const fraction: Unit = { name: 'fraction', family: 'percentage', scaleFactor: 100 };

describe('formatValue units', () => {
  it('counts requests in the network family', () => {
    expect(formatValue(12_400, request).text).toBe('12.4K req');
    expect(formatValue(12, { ...request, per: { name: 'second', short: 's' } }).text).toBe(
      '12 req/s',
    );
  });

  it('scales bytes by 1024 and bits by 1000', () => {
    expect(formatValue(2048, byte).text).toBe('2 KiB');
    expect(formatValue(2, gigabit).text).toBe('2 Gb');
    // A byte unit Datadog files under network still scales as bytes.
    expect(formatValue(2048, { ...byte, family: 'network' }).text).toBe('2 KiB');
  });

  it('shows a fraction as a percentage', () => {
    expect(formatValue(0.95, fraction).text).toBe('95%');
    expect(formatValue(0.9512, fraction, { precision: 1 }).text).toBe('95.1%');
  });

  it('rounds axis steps in 1024s only for data sizes', () => {
    expect(tickBase(byte, 3 * 1024 ** 3)).toBe(1024 ** 3);
    expect(tickBase(request, 3_000_000)).toBe(1);
  });
});
