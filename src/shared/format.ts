import type { Unit } from './model';

export interface Formatted {
  /** The figure alone: "1.5", "12,340", "–". */
  number: string;
  /** The unit alone: "ms", "GiB", "req/s", "%", "$". Empty when there is none. */
  unit: string;
  /** True when the unit is written before the figure, as with "$". */
  unitFirst: boolean;
  /** Both, ready to print: "1.5 s", "$12.3K", "42%". */
  text: string;
}

export interface FormatOptions {
  /** Fixed decimal places. Without it the figure keeps about three significant digits. */
  precision?: number;
  /** Scale to a readable magnitude (1,500 ms becomes 1.5 s; 1,200,000 becomes 1.2M). Default true. */
  autoscale?: boolean;
  /** Replaces the unit text. */
  customUnit?: string;
}

export const NO_VALUE = '–';

const TIME_STEPS: [number, string][] = [
  [1e-9, 'ns'],
  [1e-6, 'μs'],
  [1e-3, 'ms'],
  [1, 's'],
  [60, 'min'],
  [3600, 'h'],
  [86400, 'd'],
];

const BYTE_STEPS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
const BIT_STEPS = ['b', 'Kb', 'Mb', 'Gb', 'Tb', 'Pb'];
const COUNT_STEPS: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

const CURRENCY: Record<string, string> = { dollar: '$', euro: '€', pound: '£', yen: '¥' };

/**
 * True for units that scale in steps of 1024 bytes or 1000 bits. Datadog's
 * "network" family also holds counts (request, packet, connection), so the
 * unit name decides there.
 */
export function isDataSize(unit: Unit): boolean {
  return unit.family === 'bytes' || /(bit|byte)$/.test(unit.name);
}

/** True for bit units (bit, kilobit, gibibit), which scale in steps of 1000. */
export function isBitUnit(unit: Unit): boolean {
  return /bit$/.test(unit.name) && !/byte/.test(unit.name);
}

/** Formats a number to a fixed precision, or to about three significant digits. */
export function formatNumber(value: number, precision?: number): string {
  if (!Number.isFinite(value)) return NO_VALUE;
  const abs = Math.abs(value);
  let digits: number;
  if (precision !== undefined) digits = Math.max(0, Math.min(precision, 10));
  else if (abs === 0 || Number.isInteger(value)) digits = 0;
  else if (abs >= 100) digits = 0;
  else if (abs >= 10) digits = 1;
  else if (abs >= 1) digits = 2;
  else digits = Math.min(6, Math.max(2, 1 - Math.floor(Math.log10(abs)) + 1));
  const text = value.toLocaleString('en-US', {
    minimumFractionDigits: precision !== undefined ? digits : 0,
    maximumFractionDigits: digits,
  });
  return text === '-0' ? '0' : text;
}

function scaleCount(value: number): { value: number; suffix: string } {
  const abs = Math.abs(value);
  for (const [size, suffix] of COUNT_STEPS) {
    if (abs >= size) return { value: value / size, suffix };
  }
  return { value, suffix: '' };
}

function perSuffix(unit: Unit | undefined): string {
  if (!unit?.per) return '';
  return `/${unit.per.short || unit.per.name}`;
}

function join(number: string, unit: string, unitFirst: boolean): string {
  if (!unit) return number;
  if (unitFirst) return number.startsWith('-') ? `-${unit}${number.slice(1)}` : `${unit}${number}`;
  return unit === '%' ? `${number}%` : `${number} ${unit}`;
}

function result(number: string, unit: string, unitFirst = false): Formatted {
  return { number, unit, unitFirst, text: join(number, unit, unitFirst) };
}

/** Formats a value with its Datadog unit for display on the wall. */
export function formatValue(
  value: number | null | undefined,
  unit?: Unit,
  options: FormatOptions = {},
): Formatted {
  const { precision, customUnit } = options;
  const autoscale = options.autoscale ?? true;
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return result(NO_VALUE, '');
  }

  if (customUnit !== undefined && customUnit !== '') {
    if (!autoscale) return result(formatNumber(value, precision), customUnit);
    const scaled = scaleCount(value);
    return result(formatNumber(scaled.value, precision) + scaled.suffix, customUnit);
  }

  const family = unit?.family;
  const per = perSuffix(unit);

  if (unit && family === 'time' && autoscale) {
    const seconds = value * (unit.scaleFactor ?? 1);
    const abs = Math.abs(seconds);
    let step = TIME_STEPS[0]!;
    for (const candidate of TIME_STEPS) {
      if (abs >= candidate[0]) step = candidate;
    }
    if (abs === 0) step = [1, unit.short || 's'];
    return result(formatNumber(seconds / step[0], precision), step[1] + per);
  }

  if (unit && isDataSize(unit) && autoscale) {
    const isBits = isBitUnit(unit);
    const steps = isBits ? BIT_STEPS : BYTE_STEPS;
    const base = isBits ? 1000 : 1024;
    // scaleFactor is relative to the byte; bits carry 0.125.
    let amount = value * (unit.scaleFactor ?? 1) * (isBits ? 8 : 1);
    let index = 0;
    while (Math.abs(amount) >= base && index < steps.length - 1) {
      amount /= base;
      index += 1;
    }
    return result(formatNumber(amount, precision), steps[index]! + per);
  }

  if (unit && (unit.name === 'percent' || unit.short === '%')) {
    return result(formatNumber(value, precision), '%');
  }

  // A fraction of 0.95 reads as 95% on the wall.
  if (unit && unit.name === 'fraction') {
    return result(formatNumber(value * 100, precision), '%');
  }

  if (unit && family === 'money') {
    const symbol = CURRENCY[unit.name];
    if (symbol) {
      const scaled =
        autoscale && Math.abs(value) >= 1e4 ? scaleCount(value) : { value, suffix: '' };
      const digits = precision ?? (scaled.suffix || Math.abs(value) >= 100 ? undefined : 2);
      return result(formatNumber(scaled.value, digits) + scaled.suffix, symbol + '', true);
    }
  }

  const unitText = unit ? (unit.short || unit.name) + per : '';
  if (!autoscale) return result(formatNumber(value, precision), unitText);
  const scaled = scaleCount(value);
  return result(formatNumber(scaled.value, precision) + scaled.suffix, unitText);
}

/** Short axis-tick text: "0", "500", "10K", "1.5M". */
export function formatTick(value: number, unit?: Unit): string {
  return formatValue(value, unit).text;
}

/** "3:42 PM" or "15:42", following the viewer's locale. */
export function formatClock(time: number | Date, withSeconds = false): string {
  return new Date(time).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
  });
}

/** How long ago, in the shortest honest form: "now", "4m", "3h", "2d". */
export function formatAgo(time: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 45) return 'now';
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}
