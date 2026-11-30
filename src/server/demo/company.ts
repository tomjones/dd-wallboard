/**
 * Mossgrove, an invented online grocery delivery service, and the signals its
 * operations wall shows. Every name here is fictional.
 */
import type { Unit } from '../../shared/model';
import { type Signal, daily, fbm, incident, seedOf, weekly } from './time';

export const COMPANY = 'Mossgrove';

// ---------------------------------------------------------------- scope

export type Env = 'prod' | 'staging';
export const ENVS: readonly Env[] = ['prod', 'staging'];

export interface Region {
  id: string;
  /** Two-letter code used in host and pod names. */
  code: string;
  /** UTC offset of the region's customers, in hours. */
  tz: number;
  /** Orders per minute at an ordinary weekday peak. */
  opm: number;
  /** Average basket in dollars. */
  basket: number;
}

export const REGIONS: readonly Region[] = [
  { id: 'us-east', code: 'ue', tz: -5, opm: 215, basket: 66.4 },
  { id: 'us-west', code: 'uw', tz: -8, opm: 150, basket: 71.2 },
  { id: 'eu-central', code: 'ec', tz: 1, opm: 135, basket: 58.9 },
  { id: 'ap-southeast', code: 'as', tz: 8, opm: 80, basket: 54.3 },
];

/** What the template variables select. */
export interface Scope {
  envs: Env[];
  regions: Region[];
}

const TRAFFIC: Record<Env, number> = { prod: 1, staging: 0.012 };

// ---------------------------------------------------------------- units

export const UNITS = {
  ms: { name: 'millisecond', short: 'ms', family: 'time', scaleFactor: 0.001 },
  minutes: { name: 'minute', short: 'min', family: 'time', scaleFactor: 60 },
  percent: { name: 'percent', short: '%', family: 'percentage' },
  dollars: { name: 'dollar', short: '$', family: 'money' },
  rps: { name: 'request', short: 'req', family: 'general', per: { name: 'second', short: 's' } },
  requests: { name: 'request', short: 'req', family: 'general' },
  opm: { name: 'order', short: 'orders', family: 'general', per: { name: 'minute', short: 'min' } },
  orders: { name: 'order', short: 'orders', family: 'general' },
  bytes: { name: 'byte', short: 'B', family: 'bytes', scaleFactor: 1 },
  bytesPerSecond: {
    name: 'byte',
    short: 'B',
    family: 'bytes',
    scaleFactor: 1,
    per: { name: 'second', short: 's' },
  },
  connections: { name: 'connection', short: 'conn', family: 'general' },
  hosts: { name: 'host', short: 'hosts', family: 'general' },
  itemsPerHour: {
    name: 'item',
    short: 'items',
    family: 'general',
    per: { name: 'hour', short: 'h' },
  },
  celsius: { name: 'degree celsius', short: '°C', family: 'temperature' },
  searches: { name: 'search', short: 'searches', family: 'general' },
} satisfies Record<string, Unit>;

export type UnitName = keyof typeof UNITS;

/** A fresh copy, so no two payloads share an object. */
export function unit(name: UnitName): Unit {
  const u: Unit = UNITS[name];
  return { ...u, ...(u.per ? { per: { ...u.per } } : {}) };
}

// ---------------------------------------------------------------- per-region signals

function seed(...parts: string[]): number {
  return seedOf(parts.join('|'));
}

/** Demand, about 0.2 overnight to 1.3 at a weekend evening peak. */
export function load(r: Region, t: number, res: number): number {
  return daily(t, r.tz) * weekly(t, r.tz) * (1 + 0.09 * fbm(seed('load', r.id), t, res));
}

/** Demand mapped to 0 (night) .. 1 (an ordinary peak). */
export function busy(r: Region, t: number, res: number): number {
  return Math.min(1.2, Math.max(0, (load(r, t, res) - 0.2) / 0.95));
}

export function trouble(r: Region, env: Env, t: number) {
  return incident(seed('incident', r.id, env), t, env === 'prod' ? 0.24 : 0.12);
}

export function incidentSeed(r: Region, env: Env): number {
  return seed('incident', r.id, env);
}

export function ordersPerMinute(r: Region, env: Env, t: number, res: number): number {
  return r.opm * load(r, t, res) * TRAFFIC[env];
}

export function requestsPerSecond(r: Region, env: Env, t: number, res: number): number {
  return ordersPerMinute(r, env, t, res) * 4.3 * (1 + 0.06 * fbm(seed('rps', r.id, env), t, res));
}

/** Share of responses by status class. */
export function statusShares(r: Region, env: Env, t: number, res: number) {
  const s5 =
    0.0009 * (1 + 0.45 * fbm(seed('5xx', r.id, env), t, res)) + 0.012 * trouble(r, env, t).level;
  const s4 = 0.021 * (1 + 0.18 * fbm(seed('4xx', r.id, env), t, res));
  const s3 = 0.046 * (1 + 0.1 * fbm(seed('3xx', r.id, env), t, res));
  return { '2xx': 1 - s3 - s4 - s5, '3xx': s3, '4xx': s4, '5xx': s5 };
}

export type StatusClass = keyof ReturnType<typeof statusShares>;
export const STATUS_CLASSES: readonly StatusClass[] = ['2xx', '3xx', '4xx', '5xx'];

/** Checkout p95 latency in ms. Sits just above the 450 ms warning line at prod load. */
export function checkoutP95(r: Region, env: Env, t: number, res: number): number {
  const base =
    468 +
    68 * busy(r, t, res) +
    26 * fbm(seed('p95', r.id, env), t, res) +
    400 * trouble(r, env, t).level;
  return env === 'staging' ? base * 0.48 : base;
}

/** Picker app crash-free sessions in percent. Release 4.18 has a crash in the scanner. */
export function crashFree(r: Region, env: Env, t: number, res: number): number {
  const base = env === 'staging' ? 99.6 : 96.7 + REGIONS.indexOf(r) * 0.12;
  return Math.min(99.99, base + 0.35 * fbm(seed('crash', r.id, env), t, res));
}

export function basket(r: Region, env: Env, t: number, res: number): number {
  return (
    r.basket * (1 + 0.55 * (weekly(t, r.tz) - 1)) + 1.4 * fbm(seed('basket', r.id, env), t, res)
  );
}

/** Orders waiting for a courier. */
export function courierQueue(r: Region, env: Env, t: number, res: number): number {
  return Math.max(
    0,
    (r.opm / 215) *
      (5 + 46 * busy(r, t, res)) *
      (1 + 0.12 * fbm(seed('queue', r.id), t, res)) *
      TRAFFIC[env] +
      40 * trouble(r, env, t).level * TRAFFIC[env],
  );
}

// ---------------------------------------------------------------- scope aggregates

function pairs(scope: Scope): [Region, Env][] {
  const out: [Region, Env][] = [];
  for (const r of scope.regions) for (const e of scope.envs) out.push([r, e]);
  return out;
}

export type RegionSignal = (r: Region, env: Env, t: number, res: number) => number;

/** The sum of a per-region signal over the scope. */
export function total(scope: Scope, fn: RegionSignal): Signal {
  const list = pairs(scope);
  return (t, res) => list.reduce((sum, [r, e]) => sum + fn(r, e, t, res), 0);
}

/** A per-region signal averaged over the scope, weighted by orders. */
export function weighted(scope: Scope, fn: RegionSignal): Signal {
  const list = pairs(scope);
  return (t, res) => {
    let sum = 0;
    let weight = 0;
    for (const [r, e] of list) {
      const w = ordersPerMinute(r, e, t, res);
      sum += w * fn(r, e, t, res);
      weight += w;
    }
    return weight > 0 ? sum / weight : NaN;
  };
}

/** A per-region signal summed over the selected environments of one region. */
export function inRegion(scope: Scope, r: Region, fn: RegionSignal): Signal {
  return (t, res) => scope.envs.reduce((sum, e) => sum + fn(r, e, t, res), 0);
}

/** Traffic factor of the scope relative to prod: 1 for prod, tiny for staging. */
export function trafficOf(scope: Scope): number {
  return scope.envs.reduce((sum, e) => sum + TRAFFIC[e], 0);
}

export function isProd(scope: Scope): boolean {
  return scope.envs.includes('prod');
}

/** `busy` in the shape the scope aggregates take. */
export const busyness: RegionSignal = (r, _env, t, res) => busy(r, t, res);
