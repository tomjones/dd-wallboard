/**
 * Discrete things that happen at Mossgrove: log lines, events, monitor
 * states, SLOs and checks. All derived from time alone.
 */
import type {
  CheckData,
  MonitorItem,
  MonitorsData,
  MonitorState,
  SloData,
  SloItem,
  StreamLevel,
  StreamRow,
} from '../../shared/model';
import {
  checkoutP95,
  courierQueue,
  crashFree,
  type Env,
  incidentSeed,
  REGIONS,
  type Region,
  type Scope,
  trouble,
  weighted,
} from './company';
import { bucketMean, DAY, HOUR, incidentsIn, MINUTE, pick, rand, round, seedOf } from './time';
import type { Ctx } from './widgets';

// ---------------------------------------------------------------- shared vocabulary

export const SEARCH_TERMS = [
  'oat milk barista',
  'gluten-free sourdough',
  'sparkling water 12 pack',
  'ripe avocados',
  'frozen dumplings',
  'almond butter',
  'lactose-free yoghurt',
  'birthday candles',
  'fresh basil',
  'decaf coffee beans',
] as const;

const SUPPLIERS = ['Hillcrest Dairy', 'Two Rivers Produce', 'Larchmont Bakery', 'Bluewater Fish'];

function digits(seed: number, i: number, count: number): string {
  return String(Math.floor(rand(seed, i) * 10 ** count)).padStart(count, '0');
}

function between(seed: number, i: number, lo: number, hi: number): number {
  return Math.round(lo + rand(seed, i) * (hi - lo));
}

function order(seed: number, i: number): string {
  return `MG-${digits(seed, i, 7)}`;
}

// ---------------------------------------------------------------- logs

interface LogTemplate {
  level: StreamLevel;
  service: string;
  weight: number;
  message: (seed: number, i: number, region: Region) => string;
}

const LOGS: LogTemplate[] = [
  {
    level: 'error',
    service: 'picker-app-api',
    weight: 3,
    message: (s, i) =>
      `Picker app 4.18.0 crashed in BarcodeScanner.decode on device PK-${digits(s, i, 4)}`,
  },
  {
    level: 'warn',
    service: 'checkout-api',
    weight: 3,
    message: (s, i) =>
      `Payment authorisation took ${between(s, i, 1200, 2900).toLocaleString('en-US')} ms for order ${order(s, i + 1)}`,
  },
  {
    level: 'warn',
    service: 'search-api',
    weight: 2,
    message: (s, i) =>
      `Slow catalogue query: ${between(s, i, 610, 1400)} ms for "${pick(s, i + 1, SEARCH_TERMS)}"`,
  },
  {
    level: 'warn',
    service: 'courier-dispatch',
    weight: 2,
    message: (s, i) =>
      `No courier accepted order ${order(s, i)} within 90 s, widening the search radius`,
  },
  {
    level: 'warn',
    service: 'inventory-sync',
    weight: 1,
    message: (s, i) =>
      `Stock feed from ${pick(s, i, SUPPLIERS)} arrived ${between(s, i + 1, 4, 11)} minutes late`,
  },
  {
    level: 'warn',
    service: 'cart-service',
    weight: 1,
    message: (s, i) =>
      `Price changed on ${between(s, i, 2, 5)} items in an open basket, customer notified`,
  },
  {
    level: 'error',
    service: 'payments-gateway',
    weight: 1,
    message: (s, i) => `Card network timed out after 3 retries for order ${order(s, i)}`,
  },
];

const LOG_WEIGHT = LOGS.reduce((a, l) => a + l.weight, 0);

function weightedTemplate(r: number): LogTemplate {
  let x = r * LOG_WEIGHT;
  for (const l of LOGS) {
    x -= l.weight;
    if (x < 0) return l;
  }
  return LOGS[LOGS.length - 1]!;
}

const LOG_SLOT = 13 * 1000;

/** The most recent warnings and errors in the window, newest first. */
export function warningLogs(ctx: Ctx, limit = 14): StreamRow[] {
  const { scope } = ctx;
  const rows: StreamRow[] = [];
  if (!scope.regions.length || !scope.envs.length) return rows;
  const seed = seedOf('logs');
  const chance = scope.envs.includes('prod') ? 0.55 : 0.12;
  for (let k = Math.floor(ctx.now / LOG_SLOT); rows.length < limit; k -= 1) {
    const time = Math.floor((k + rand(seed, k * 8)) * LOG_SLOT);
    if (time < ctx.range.from) break;
    if (time > ctx.now) continue;
    const region = pick(seed, k * 8 + 1, scope.regions);
    const env: Env = pick(seed, k * 8 + 2, scope.envs);
    const hit = trouble(region, env, time).level > 0.15;
    if (hit && rand(seed, k * 8 + 3) < 0.7) {
      rows.push({
        id: `log-${k}`,
        time,
        level: 'error',
        message: `502 from cart-service on POST /basket/items, upstream reset after ${between(seed, k * 8 + 4, 3, 9)} s`,
        origin: 'storefront-web',
        fields: { region: region.id, env },
      });
      continue;
    }
    if (rand(seed, k * 8 + 5) >= chance) continue;
    const template = weightedTemplate(rand(seed, k * 8 + 6));
    // Staging runs the fixed picker build.
    if (env === 'staging' && template.service === 'picker-app-api') continue;
    rows.push({
      id: `log-${k}`,
      time,
      level: template.level,
      message: template.message(seed, k * 8 + 7, region),
      origin: template.service,
      fields: { region: region.id, env },
    });
  }
  return rows;
}

// ---------------------------------------------------------------- events

interface EventTemplate {
  level: StreamLevel;
  source: string;
  message: (seed: number, i: number, region: Region) => string;
}

const SERVICES = [
  'checkout-api',
  'cart-service',
  'search-api',
  'storefront-web',
  'courier-dispatch',
  'inventory-sync',
  'payments-gateway',
];

const EVENTS: EventTemplate[] = [
  {
    level: 'ok',
    source: 'Deploys',
    message: (s, i, r) =>
      `Deployed ${pick(s, i, SERVICES)} build ${between(s, i + 1, 4100, 4399)} to ${r.id}`,
  },
  {
    level: 'ok',
    source: 'Deploys',
    message: (s, i, r) =>
      `Deployed ${pick(s, i, SERVICES)} build ${between(s, i + 1, 4100, 4399)} to ${r.id}`,
  },
  {
    level: 'info',
    source: 'Kubernetes',
    message: (s, i, r) => {
      const from = between(s, i, 8, 14);
      const up = rand(s, i + 1) < 0.6;
      return `Autoscaled courier-dispatch from ${from} to ${up ? from + 4 : from - 2} pods in ${r.id}`;
    },
  },
  {
    level: 'info',
    source: 'Feature flags',
    message: (s, i, r) =>
      `Flag one-page-checkout set to ${pick(s, i, [10, 25, 50])}% of sessions in ${r.id}`,
  },
  {
    level: 'info',
    source: 'Catalogue',
    message: (s, i) =>
      `Price update published for ${between(s, i, 300, 2400).toLocaleString('en-US')} items`,
  },
  {
    level: 'warn',
    source: 'Monitors',
    message: (_s, _i, r) => `Warning: inventory sync lag above 5 minutes in ${r.id}`,
  },
];

const EVENT_SLOT = 7 * MINUTE;

/** Deploys, scaling, flags and monitor transitions in the window, newest first. */
export function platformEvents(ctx: Ctx, limit = 16): StreamRow[] {
  const { scope } = ctx;
  if (!scope.regions.length || !scope.envs.length) return [];
  const seed = seedOf('events');
  const rows: StreamRow[] = [];
  const chance = scope.envs.includes('prod') ? 0.42 : 0.2;
  for (let k = Math.floor(ctx.now / EVENT_SLOT); rows.length < limit; k -= 1) {
    const time = Math.floor((k + rand(seed, k * 6)) * EVENT_SLOT);
    if (time < ctx.range.from) break;
    if (time > ctx.now || rand(seed, k * 6 + 1) >= chance) continue;
    const region = pick(seed, k * 6 + 2, scope.regions);
    const template = pick(seed, k * 6 + 3, EVENTS);
    rows.push({
      id: `evt-${k}`,
      time,
      level: template.level,
      message: template.message(seed, k * 6 + 4, region),
      origin: template.source,
      fields: { region: region.id },
    });
  }
  for (const r of scope.regions) {
    for (const env of scope.envs) {
      for (const found of incidentsIn(incidentSeed(r, env), ctx.range)) {
        const name = `5xx rate is high in ${r.id}${env === 'staging' ? ' (staging)' : ''}`;
        const triggered = found.start + 2 * MINUTE;
        const recovered = found.end + 3 * MINUTE;
        if (triggered <= ctx.now && triggered >= ctx.range.from) {
          rows.push({
            id: `inc-${r.id}-${env}-${found.start}-t`,
            time: triggered,
            level: 'error',
            message: `Triggered: ${name}`,
            origin: 'Monitors',
            fields: { region: r.id },
          });
        }
        if (recovered <= ctx.now && recovered >= ctx.range.from) {
          rows.push({
            id: `inc-${r.id}-${env}-${found.start}-r`,
            time: recovered,
            level: 'ok',
            message: `Recovered: ${name}`,
            origin: 'Monitors',
            fields: { region: r.id },
          });
        }
      }
    }
  }
  return rows.sort((a, b) => b.time - a.time).slice(0, limit);
}

// ---------------------------------------------------------------- courier arrivals

const ARRIVAL_SLOT = 40 * 1000;

/** Couriers arriving at the Northgate store, newest first. */
export function courierArrivals(ctx: Ctx, limit = 12): StreamRow[] {
  const seed = seedOf('arrivals');
  const r = REGIONS[0]!;
  const rows: StreamRow[] = [];
  for (let k = Math.floor(ctx.now / ARRIVAL_SLOT); rows.length < limit; k -= 1) {
    const time = Math.floor((k + rand(seed, k * 5)) * ARRIVAL_SLOT);
    if (time < ctx.range.from) break;
    const busy = bucketMean(
      (t, res) => courierQueue(r, 'prod', t, res) / 50,
      time - MINUTE,
      MINUTE,
    );
    if (time > ctx.now || rand(seed, k * 5 + 1) >= 0.25 + 0.6 * Math.min(1, busy)) continue;
    const bags = between(seed, k * 5 + 2, 1, 4);
    const late = rand(seed, k * 5 + 3) < 0.12;
    rows.push({
      id: `arr-${k}`,
      time,
      level: late ? 'warn' : 'info',
      message: late
        ? `Courier C-${digits(seed, k * 5 + 4, 4)} arrived ${between(seed, k * 5 + 5, 4, 9)} minutes after the pick was ready`
        : `Courier C-${digits(seed, k * 5 + 4, 4)} collected ${bags} ${bags === 1 ? 'order' : 'orders'}`,
      origin: 'Northgate',
      fields: { bay: `Bay ${between(seed, k * 5 + 6, 1, 6)}` },
    });
  }
  return rows;
}

// ---------------------------------------------------------------- monitors

const STATE_ORDER: MonitorState[] = ['alert', 'warn', 'no_data', 'unknown', 'muted', 'ok'];

const GLOBAL_OK = [
  'Storefront availability',
  'Search p95 latency above 300 ms',
  'Payments gateway reachability',
  'Order events consumer lag',
  'Kafka broker disk usage above 80%',
  'TLS certificate expires within 14 days',
  'CDN origin 5xx rate',
  'Nightly catalogue import failed',
  'Picker app API error rate',
];

const REGIONAL_OK = [
  'Cart service error rate',
  'Postgres replica lag above 2 s',
  'Redis memory above 85%',
  'Courier dispatch error rate',
  'Pod restarts in checkout-api',
  'Inventory sync throughput',
  'Node CPU above 90%',
];

function sinceEvery(now: number, period: number, offset: number): number {
  return Math.floor(now / period) * period - offset;
}

function recent(signal: (t: number, res: number) => number, now: number): number {
  return bucketMean(signal, now - 15 * MINUTE, 15 * MINUTE);
}

/** Monitor states for the scope, worst first. */
export function monitorList(ctx: Ctx): MonitorItem[] {
  const { now, scope } = ctx;
  const prod = scope.envs.includes('prod');
  const items: MonitorItem[] = [];
  const add = (item: MonitorItem) => items.push(item);
  const prodScope: Scope = { envs: ['prod'], regions: scope.regions };

  if (prod && scope.regions.length) {
    const crash = recent(weighted(prodScope, crashFree), now);
    add({
      id: 'mon-crash-free',
      name: 'Picker app crash-free sessions below 98%',
      state: crash < 98 ? 'alert' : 'ok',
      since: sinceEvery(now, 3 * DAY, 5 * HOUR + 20 * MINUTE),
      priority: 1,
    });
    const p95 = recent(weighted(prodScope, checkoutP95), now);
    add({
      id: 'mon-checkout-p95',
      name: 'Checkout p95 latency above 450 ms',
      state: p95 >= 900 ? 'alert' : p95 >= 450 ? 'warn' : 'ok',
      since: sinceEvery(now, 6 * HOUR, 70 * MINUTE),
      priority: 2,
    });
    GLOBAL_OK.forEach((name, i) =>
      add({ id: `mon-g${i}`, name, state: 'ok', since: sinceEvery(now, 4 * DAY, i * 3 * HOUR) }),
    );
    add({
      id: 'mon-reindex',
      name: 'Search reindex takes longer than 40 minutes',
      state: 'muted',
      since: sinceEvery(now, DAY, 2 * HOUR),
    });
    add({
      id: 'mon-export',
      name: 'Nightly basket export missing',
      state: 'muted',
      since: sinceEvery(now, DAY, 9 * HOUR),
    });
  }

  for (const r of scope.regions) {
    for (const env of scope.envs) {
      const suffix = env === 'staging' ? ' (staging)' : '';
      const trip = trouble(r, env, now);
      add({
        id: `mon-5xx-${r.id}-${env}`,
        name: `5xx rate is high${suffix}`,
        scope: `region:${r.id}`,
        state: trip.level > 0.15 ? 'alert' : trip.level > 0.04 ? 'warn' : 'ok',
        since: trip.start !== undefined ? trip.start + 2 * MINUTE : sinceEvery(now, DAY, 6 * HOUR),
        priority: 1,
      });
      if (env !== 'prod') continue;
      const queue = recent((t, res) => courierQueue(r, env, t, res), now);
      add({
        id: `mon-queue-${r.id}`,
        name: 'Courier queue above 80 orders',
        scope: `region:${r.id}`,
        state: queue >= 80 ? 'alert' : queue >= 60 ? 'warn' : 'ok',
        since: sinceEvery(now, 2 * HOUR, 25 * MINUTE),
        priority: 2,
      });
      REGIONAL_OK.forEach((name, i) =>
        add({
          id: `mon-r${i}-${r.id}`,
          name,
          scope: `region:${r.id}`,
          state: 'ok',
          since: sinceEvery(now, 5 * DAY, i * 5 * HOUR),
        }),
      );
      if (r.id === 'ap-southeast') {
        add({
          id: 'mon-inventory-lag',
          name: 'Inventory sync lag above 5 minutes',
          scope: 'region:ap-southeast',
          state: 'warn',
          since: sinceEvery(now, 8 * HOUR, 40 * MINUTE),
          priority: 3,
        });
      }
      if (r.id === 'us-west') {
        add({
          id: 'mon-printer',
          name: 'Label printer heartbeat',
          scope: 'store:harbourside',
          state: 'no_data',
          since: sinceEvery(now, DAY, 3 * HOUR),
          priority: 4,
        });
      }
    }
  }

  if (scope.envs.includes('staging')) {
    add({
      id: 'mon-smoke',
      name: 'Staging smoke tests failing',
      state: 'muted',
      since: sinceEvery(now, DAY, 4 * HOUR),
    });
    ['Staging deploy pipeline', 'Staging database backups'].forEach((name, i) =>
      add({ id: `mon-s${i}`, name, state: 'ok', since: sinceEvery(now, 2 * DAY, i * HOUR) }),
    );
  }

  return items.sort(
    (a, b) =>
      STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
      (a.priority ?? 9) - (b.priority ?? 9) ||
      (b.since ?? 0) - (a.since ?? 0),
  );
}

export function monitorsData(ctx: Ctx, cap = 24): MonitorsData {
  const items = monitorList(ctx);
  const counts: Record<MonitorState, number> = {
    alert: 0,
    warn: 0,
    no_data: 0,
    ok: 0,
    muted: 0,
    unknown: 0,
  };
  for (const item of items) counts[item.state] += 1;
  return { kind: 'monitors', counts, items: items.slice(0, cap) };
}

/** The handful of monitors on the Northgate store screen. */
export function storeMonitors(ctx: Ctx): MonitorsData {
  const { now } = ctx;
  const r = REGIONS[0]!;
  const queue = recent((t, res) => courierQueue(r, 'prod', t, res) * 0.12, now);
  const items: MonitorItem[] = [
    {
      id: 'store-scale-3',
      name: 'Packing scale 3 not reporting',
      state: 'warn',
      since: sinceEvery(now, 6 * HOUR, 50 * MINUTE),
      priority: 3,
    },
    {
      id: 'store-couriers',
      name: 'Orders waiting for a courier above 8',
      state: queue >= 8 ? 'alert' : 'ok',
      since: sinceEvery(now, HOUR, 12 * MINUTE),
      priority: 2,
    },
    { id: 'store-freezer', name: 'Freezer aisle above -15 °C', state: 'ok' },
    { id: 'store-chiller', name: 'Chiller room above 5 °C', state: 'ok' },
    { id: 'store-printers', name: 'Label printer heartbeat', state: 'ok' },
    { id: 'store-doors', name: 'Loading door open over 10 minutes', state: 'ok' },
    { id: 'store-wifi', name: 'Handheld Wi-Fi packet loss', state: 'ok' },
  ];
  items.sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
  const counts: Record<MonitorState, number> = {
    alert: 0,
    warn: 0,
    no_data: 0,
    ok: 0,
    muted: 0,
    unknown: 0,
  };
  for (const item of items) counts[item.state] += 1;
  return { kind: 'monitors', counts, items };
}

// ---------------------------------------------------------------- SLOs

interface SloDef {
  id: string;
  name: string;
  target: number;
  window: '7d' | '30d' | '90d';
  /** Typical achieved percent. */
  typical: number;
}

const SLOS: SloDef[] = [
  {
    id: 'slo-crash',
    name: 'Picker app crash-free sessions',
    target: 99,
    window: '7d',
    typical: 96.9,
  },
  {
    id: 'slo-courier',
    name: 'Courier assigned within 2 minutes',
    target: 98,
    window: '30d',
    typical: 98.31,
  },
  {
    id: 'slo-search',
    name: 'Search answers under 300 ms',
    target: 99,
    window: '7d',
    typical: 99.44,
  },
  {
    id: 'slo-checkout',
    name: 'Checkout availability',
    target: 99.5,
    window: '30d',
    typical: 99.86,
  },
  {
    id: 'slo-payments',
    name: 'Payment authorisation success',
    target: 99.9,
    window: '30d',
    typical: 99.952,
  },
  {
    id: 'slo-storefront',
    name: 'Storefront availability',
    target: 99.95,
    window: '90d',
    typical: 99.972,
  },
];

export function sloData(ctx: Ctx): SloData {
  const prod = ctx.scope.envs.includes('prod') && ctx.scope.regions.length > 0;
  const seed = seedOf('slo');
  const items: SloItem[] = SLOS.map((def, i) => {
    if (!prod) {
      return {
        id: def.id,
        name: def.name,
        target: def.target,
        value: null,
        budgetRemaining: null,
        window: def.window,
        state: 'no_data',
      };
    }
    // Drifts slowly with the hour; the regions in scope nudge it.
    const hour = Math.floor(ctx.now / HOUR);
    const wobble = (rand(seed, hour * 8 + i) - 0.5) * (100 - def.typical) * 0.08;
    const regional = ctx.scope.regions.length === REGIONS.length ? 0 : (100 - def.typical) * 0.05;
    const value = round(Math.min(99.999, def.typical + wobble - regional), 3);
    const budgetRemaining = round(100 * (1 - (100 - value) / (100 - def.target)), 1);
    const state: SloItem['state'] =
      value < def.target ? 'breached' : budgetRemaining < 25 ? 'warning' : 'ok';
    return {
      id: def.id,
      name: def.name,
      target: def.target,
      value,
      budgetRemaining,
      window: def.window,
      state,
    };
  });
  return { kind: 'slo', items };
}

// ---------------------------------------------------------------- checks

function checkState(counts: NonNullable<CheckData['counts']>): CheckData['state'] {
  if (counts.critical > 0) return 'critical';
  if (counts.warn > 0) return 'warn';
  if (counts.ok === 0 && counts.unknown > 0) return 'unknown';
  return 'ok';
}

/** Payments gateway HTTP check: three probes per region. */
export function gatewayCheck(ctx: Ctx): CheckData {
  const n = ctx.scope.envs.includes('prod') ? ctx.scope.regions.length * 3 : 0;
  const counts = { ok: n, warn: 0, critical: 0, unknown: 0 };
  return { kind: 'check', state: n ? checkState(counts) : 'unknown', counts };
}

/** Label printers at the stores: twelve per region, a couple always out of paper. */
export function printerCheck(ctx: Ctx): CheckData {
  const counts = { ok: 0, warn: 0, critical: 0, unknown: 0 };
  if (!ctx.scope.envs.includes('prod')) return { kind: 'check', state: 'unknown', counts };
  for (const r of ctx.scope.regions) {
    const warn = r.id === 'us-east' || r.id === 'ap-southeast' ? 1 : 0;
    const unknown = r.id === 'us-west' ? 1 : 0;
    counts.warn += warn;
    counts.unknown += unknown;
    counts.ok += 12 - warn - unknown;
  }
  return { kind: 'check', state: checkState(counts), counts };
}

/** Packing scales at Northgate: eight, one of them silent. */
export function scalesCheck(): CheckData {
  const counts = { ok: 7, warn: 1, critical: 0, unknown: 0 };
  return { kind: 'check', state: checkState(counts), counts };
}
