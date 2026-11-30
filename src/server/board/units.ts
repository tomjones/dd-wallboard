import type { Unit } from '../../shared/model';
import type { RawNumberFormat, RawUnit, RawUnitPair } from './raw';

interface KnownUnit {
  family: string;
  short?: string;
  scaleFactor?: number;
}

/** Common Datadog units, for when only a name is known (number_format, legacy custom units). */
const KNOWN: Record<string, KnownUnit> = {
  // time, base second
  nanosecond: { family: 'time', short: 'ns', scaleFactor: 1e-9 },
  microsecond: { family: 'time', short: 'μs', scaleFactor: 1e-6 },
  millisecond: { family: 'time', short: 'ms', scaleFactor: 1e-3 },
  second: { family: 'time', short: 's', scaleFactor: 1 },
  minute: { family: 'time', short: 'min', scaleFactor: 60 },
  hour: { family: 'time', short: 'h', scaleFactor: 3600 },
  day: { family: 'time', short: 'd', scaleFactor: 86400 },
  week: { family: 'time', short: 'wk', scaleFactor: 604800 },
  // bytes, base byte
  bit: { family: 'bytes', short: 'b', scaleFactor: 0.125 },
  kilobit: { family: 'bytes', short: 'Kb', scaleFactor: 125 },
  megabit: { family: 'bytes', short: 'Mb', scaleFactor: 125e3 },
  gigabit: { family: 'bytes', short: 'Gb', scaleFactor: 125e6 },
  terabit: { family: 'bytes', short: 'Tb', scaleFactor: 125e9 },
  byte: { family: 'bytes', short: 'B', scaleFactor: 1 },
  kibibyte: { family: 'bytes', short: 'KiB', scaleFactor: 1024 },
  mebibyte: { family: 'bytes', short: 'MiB', scaleFactor: 1024 ** 2 },
  gibibyte: { family: 'bytes', short: 'GiB', scaleFactor: 1024 ** 3 },
  tebibyte: { family: 'bytes', short: 'TiB', scaleFactor: 1024 ** 4 },
  kilobyte: { family: 'bytes', short: 'KB', scaleFactor: 1e3 },
  megabyte: { family: 'bytes', short: 'MB', scaleFactor: 1e6 },
  gigabyte: { family: 'bytes', short: 'GB', scaleFactor: 1e9 },
  terabyte: { family: 'bytes', short: 'TB', scaleFactor: 1e12 },
  // percentages
  percent: { family: 'percentage', short: '%', scaleFactor: 1 },
  percent_nano: { family: 'percentage', short: '%', scaleFactor: 1e-9 },
  fraction: { family: 'percentage', scaleFactor: 100 },
  apdex: { family: 'percentage', scaleFactor: 1 },
  // money
  dollar: { family: 'money', short: '$', scaleFactor: 1 },
  cent: { family: 'money', short: '¢', scaleFactor: 0.01 },
  euro: { family: 'money', short: '€', scaleFactor: 1 },
  pound: { family: 'money', short: '£', scaleFactor: 1 },
  yen: { family: 'money', short: '¥', scaleFactor: 1 },
  // counts
  request: { family: 'general', short: 'req' },
  hit: { family: 'general', short: 'hits' },
  error: { family: 'general', short: 'errors' },
  event: { family: 'general', short: 'events' },
  operation: { family: 'general', short: 'ops' },
  query: { family: 'general', short: 'queries' },
  connection: { family: 'general', short: 'conn' },
  packet: { family: 'general', short: 'pkts' },
  message: { family: 'general', short: 'msgs' },
  item: { family: 'general', short: 'items' },
  record: { family: 'general', short: 'records' },
  row: { family: 'general', short: 'rows' },
  host: { family: 'general', short: 'hosts' },
  process: { family: 'general', short: 'procs' },
  thread: { family: 'general', short: 'threads' },
  file: { family: 'general', short: 'files' },
  session: { family: 'general', short: 'sessions' },
  user: { family: 'general', short: 'users' },
  page: { family: 'general', short: 'pages' },
  span: { family: 'general', short: 'spans' },
  log: { family: 'general', short: 'logs' },
  job: { family: 'general', short: 'jobs' },
  task: { family: 'general', short: 'tasks' },
  core: { family: 'general', short: 'cores' },
  // rates
  hertz: { family: 'frequency', short: 'Hz', scaleFactor: 1 },
};

/** Families whose figures the formatter scales by name, where a plural would only get in the way. */
const SCALED_FAMILIES = new Set(['time', 'bytes', 'percentage', 'money']);

function fromRaw(raw: RawUnit): Unit | undefined {
  const name = raw.name;
  // Datadog's generic "unit" says nothing about what is counted.
  if (!name || name === 'unit') return undefined;
  const known = KNOWN[name];
  const family = raw.family || known?.family;
  // Datadog names many count units with no short form ("entry", "invocation");
  // its plural reads like the short forms here ("hits", "errors").
  const plural =
    !known && family && !SCALED_FAMILIES.has(family) && raw.plural?.trim()
      ? raw.plural.trim()
      : undefined;
  const short = raw.short_name || known?.short || plural;
  const scaleFactor = raw.scale_factor ?? known?.scaleFactor;
  return {
    name,
    ...(short ? { short } : {}),
    ...(family ? { family } : {}),
    ...(scaleFactor !== undefined ? { scaleFactor } : {}),
  };
}

/** A unit from Datadog's response pair [unit, perUnit]. */
export function unitFromPair(pair: RawUnitPair): Unit | undefined {
  if (!Array.isArray(pair)) return undefined;
  const [main, per] = pair;
  const unit = main ? fromRaw(main) : undefined;
  const perUnit = per ? fromRaw(per) : undefined;
  if (!unit && !perUnit) return undefined;
  if (!unit) {
    // A rate with no numerator unit, such as "per second".
    return {
      name: '',
      per: { name: perUnit!.name, ...(perUnit!.short ? { short: perUnit!.short } : {}) },
    };
  }
  if (perUnit) {
    unit.per = { name: perUnit.name, ...(perUnit.short ? { short: perUnit.short } : {}) };
  }
  return unit;
}

/** A unit from a name alone, using the built-in table. */
export function unitFromName(name: string, perName?: string): Unit {
  const unit = fromRaw({ name }) ?? { name };
  if (perName) {
    const per = KNOWN[perName];
    unit.per = { name: perName, ...(per?.short ? { short: per.short } : {}) };
  }
  return unit;
}

/** The display unit a formula's number_format asks for, if any. */
export function unitFromNumberFormat(format: RawNumberFormat | undefined): Unit | undefined {
  const unit = format?.unit;
  if (!unit) return undefined;
  if (unit.type === 'custom_unit_label' && unit.label) {
    const label = unit.label.trim();
    if (label === '%') return unitFromName('percent');
    if (label === '$') return unitFromName('dollar');
    return { name: label, short: label };
  }
  if (unit.unit_name) return unitFromName(unit.unit_name, unit.per_unit_name);
  return undefined;
}
