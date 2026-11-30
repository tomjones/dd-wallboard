/**
 * The tall platform board. It uses every widget type the service board does
 * not, and the wall splits it into pages.
 */
import type { RankedRow, Series, TableData, TemplateVariable, Tone } from '../../../shared/model';
import {
  basket,
  busy,
  busyness,
  checkoutP95,
  courierQueue,
  inRegion,
  ordersPerMinute,
  REGIONS,
  type Region,
  requestsPerSecond,
  type Scope,
  total,
  trafficOf,
  unit,
  weighted,
} from '../company';
import { gatewayCheck, platformEvents, printerCheck, SEARCH_TERMS, sloData } from '../events';
import { LOGO_DARK, LOGO_LIGHT } from '../logo';
import { DAY, fbm, HOUR, rand, round, sampleGrid, seedOf, type Signal } from '../time';
import {
  at,
  type Ctx,
  type DemoBoard,
  makeBoard,
  makeCtx,
  maybeRound,
  mean,
  series,
  sum,
} from '../widgets';
import { liveSpan } from '../../../shared/timeframes';
import { envVariable, regionVariable } from './variables';

export const PLATFORM_ID = 'demo-platform';

// ---------------------------------------------------------------- shared figures

function hasScope(ctx: Ctx): boolean {
  return ctx.scope.regions.length > 0 && ctx.scope.envs.length > 0;
}

/** Mean of a signal over the window, from the bar buckets. */
function windowMean(ctx: Ctx, signal: Signal): number {
  return mean(sampleGrid(signal, ctx.bars)) ?? 0;
}

/** Orders placed in the window. */
function ordersInWindow(ctx: Ctx, scope: Scope = ctx.scope): number {
  const minutes = ctx.bars.step / 60_000;
  return (sum(sampleGrid(total(scope, ordersPerMinute), ctx.bars)) ?? 0) * minutes;
}

// ---------------------------------------------------------------- geography

const COUNTRIES: Record<string, [code: string, weight: number][]> = {
  'us-east': [
    ['US', 0.55],
    ['CA', 0.2],
    ['MX', 0.06],
    ['BR', 0.08],
    ['CO', 0.04],
    ['CL', 0.04],
    ['AR', 0.03],
  ],
  'us-west': [
    ['US', 0.78],
    ['CA', 0.12],
    ['MX', 0.1],
  ],
  'eu-central': [
    ['DE', 0.22],
    ['FR', 0.17],
    ['GB', 0.16],
    ['NL', 0.08],
    ['ES', 0.08],
    ['IT', 0.08],
    ['PL', 0.06],
    ['SE', 0.04],
    ['BE', 0.04],
    ['AT', 0.03],
    ['CH', 0.02],
    ['IE', 0.02],
  ],
  'ap-southeast': [
    ['AU', 0.26],
    ['JP', 0.18],
    ['SG', 0.14],
    ['IN', 0.12],
    ['KR', 0.1],
    ['ID', 0.08],
    ['MY', 0.05],
    ['PH', 0.04],
    ['NZ', 0.03],
  ],
};

// ---------------------------------------------------------------- hosts and pods

const ROLES: [role: string, count: number, cpu: number][] = [
  ['web', 3, 34],
  ['api', 3, 49],
  ['worker', 2, 61],
  ['db', 2, 38],
];

function hostsOf(regions: readonly Region[]) {
  const out: { name: string; role: string; region: Region; cpu: number }[] = [];
  for (const [role, count, cpu] of ROLES) {
    for (const region of regions) {
      for (let n = 1; n <= count; n += 1) {
        out.push({
          name: `${role}-${region.code}-${String(n).padStart(2, '0')}`,
          role,
          region,
          cpu,
        });
      }
    }
  }
  return out;
}

function podSeries(
  ctx: Ctx,
  service: string,
  perRegion: number,
  grid: Ctx['line'],
  value: (r: Region, pod: number, seed: number) => Signal,
  palette: Series['palette'],
): Series[] {
  const out: Series[] = [];
  for (const r of ctx.scope.regions) {
    for (let n = 1; n <= perRegion; n += 1) {
      const name = `${service}-${r.code}-${n}`;
      const seed = seedOf(`pod|${name}`);
      out.push(
        series(`q0|pod:${name}`, name, sampleGrid(value(r, n, seed), grid), 1, {
          palette,
          unit: unit('ms'),
        }),
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------- tables

interface ClusterDef {
  name: string;
  /** Bytes at the start of 2026 across all four regions. */
  storage: number;
  /** Bytes provisioned across all four regions. */
  capacity: number;
  connections: number;
  lag: number;
}

const TIB = 1024 ** 4;
const GIB = 1024 ** 3;
const YEAR_START = Date.UTC(2026, 0, 1);

const CLUSTERS: ClusterDef[] = [
  { name: 'orders-db', storage: 2.2 * TIB, capacity: 4 * TIB, connections: 410, lag: 38 },
  { name: 'catalogue-db', storage: 560 * GIB, capacity: 1.5 * TIB, connections: 260, lag: 22 },
  { name: 'inventory-db', storage: 1.1 * TIB, capacity: 2 * TIB, connections: 330, lag: 140 },
  { name: 'customers-db', storage: 820 * GIB, capacity: 2 * TIB, connections: 190, lag: 30 },
  { name: 'events-db', storage: 3.2 * TIB, capacity: 4 * TIB, connections: 120, lag: 610 },
];

function clusterTable(ctx: Ctx): TableData {
  const columns: TableData['columns'] = [
    { key: 'cluster', label: 'Cluster', type: 'text' },
    { key: 'storage', label: 'Storage', type: 'number', unit: unit('bytes') },
    { key: 'used', label: 'Used', type: 'number', unit: unit('percent'), precision: 0 },
    { key: 'connections', label: 'Connections', type: 'number', precision: 0 },
    { key: 'lag', label: 'Replica lag', type: 'number', unit: unit('ms'), precision: 0 },
  ];
  if (!hasScope(ctx)) return { kind: 'table', columns, rows: [] };
  const share =
    ctx.scope.regions.reduce((a, r) => a + r.opm, 0) / REGIONS.reduce((a, r) => a + r.opm, 0);
  const staging = !ctx.scope.envs.includes('prod');
  const size = share * (staging ? 0.03 : 1);
  const days = (ctx.range.to - YEAR_START) / DAY;
  const load = windowMean(ctx, weighted(ctx.scope, busyness));
  const rows = CLUSTERS.map((c) => {
    const seed = seedOf(`cluster|${c.name}`);
    const wobble = windowMean(ctx, (t, res) => fbm(seed, t, res));
    const storage = Math.round(c.storage * size * (1 + 0.0002 * days));
    const used = round((100 * storage) / (c.capacity * size), 1);
    const connections = Math.round(c.connections * size * (0.45 + 0.7 * load) * (1 + 0.1 * wobble));
    const lag = round(c.lag * (0.8 + 0.4 * load) * (1 + 0.3 * wobble), 0);
    let usedTone: Tone | undefined;
    if (used >= 90) usedTone = { level: 'critical', emphasis: 'fill' };
    else if (used >= 80) usedTone = { level: 'warning', emphasis: 'fill' };
    const lagTone: Tone | undefined =
      lag >= 500 ? { level: 'warning', emphasis: 'text' } : undefined;
    return {
      key: c.name,
      cells: [
        { value: c.name },
        { value: storage },
        { value: used, ...(usedTone ? { tone: usedTone } : {}) },
        { value: connections },
        { value: lag, ...(lagTone ? { tone: lagTone } : {}) },
      ],
    };
  });
  return { kind: 'table', columns, rows };
}

// ---------------------------------------------------------------- the board

const CHANNELS: [string, number][] = [
  ['iOS app', 0.41],
  ['Android app', 0.33],
  ['Web', 0.21],
  ['Partner API', 0.05],
];

const DEPARTMENTS: [string, number][] = [
  ['Produce', 0.19],
  ['Pantry', 0.15],
  ['Meat and fish', 0.14],
  ['Dairy and eggs', 0.13],
  ['Drinks', 0.1],
  ['Frozen', 0.08],
  ['Bakery', 0.07],
  ['Household', 0.07],
  ['Baby and kids', 0.04],
  ['Pets', 0.03],
];

const DB_CLUSTERS: [string, number][] = [
  ['orders-db', 4.2],
  ['inventory-db', 6.4],
  ['customers-db', 2.5],
  ['catalogue-db', 1.8],
];

const SPEND_PER_HOUR: Record<string, number> = {
  'us-east': 58,
  'us-west': 44,
  'eu-central': 39,
  'ap-southeast': 27,
};

const NOTE = `### Platform overview

Everything that keeps **Mossgrove** orders moving, from the storefront to the doorstep.

- Pages go to **platform on-call** first, then the owning team
- Thresholds follow the checkout SLO: p95 under **450 ms**
- Runbooks live in the [operations handbook](https://handbook.mossgrove.example/runbooks)`;

export function platformBoard(
  variables: TemplateVariable[] = [envVariable(), regionVariable()],
): DemoBoard {
  return makeBoard(
    {
      id: PLATFORM_ID,
      title: 'Platform overview',
      description:
        'Demand by country, latency across pods, hosts, databases, SLOs and recent changes, on three tabs. Opens on the past 4 hours.',
      modifiedAt: '2026-11-27T16:40:00.000Z',
      author: 'platform-oncall@mossgrove.example',
    },
    'ordered',
    variables,
    (b) => [
      b.group({ id: 'p-about', title: 'About this board', y: 0 }, { hue: 'gray', vivid: false }, [
        b.fixed(
          'image',
          { id: 'p-logo', rect: at(0, 0, 3, 1) },
          { url: LOGO_LIGHT, urlDark: LOGO_DARK, fit: 'contain' },
        ),
        b.fixed(
          'text',
          { id: 'p-tagline', rect: at(0, 1, 3, 2) },
          { text: 'Grocery delivery in four regions, around the clock', size: 1.4, align: 'left' },
        ),
        b.fixed(
          'note',
          { id: 'p-note', rect: at(3, 0, 5, 3) },
          {
            markdown: NOTE,
            swatch: { hue: 'yellow', vivid: false },
            size: 1,
            align: 'left',
            valign: 'top',
            padded: true,
          },
        ),
        b.data(
          'check',
          { id: 'p-check-gateway', title: 'Payments gateway', rect: at(8, 0, 2, 3) },
          { check: 'http.can_connect', scope: 'service:payments-gateway' },
          gatewayCheck,
        ),
        b.data(
          'check',
          { id: 'p-check-printers', title: 'Store label printers', rect: at(10, 0, 2, 3) },
          { check: 'printer.can_print', scope: 'role:label-printer' },
          printerCheck,
        ),
      ]),

      b.group({ id: 'p-demand', title: 'Demand', y: 4 }, { hue: 'blue', vivid: false }, [
        b.data(
          'geomap',
          { id: 'p-geo', title: 'Requests per second by country', rect: at(0, 0, 8, 5) },
          { palette: 'blue', flip: false, focus: 'WORLD' },
          (ctx) => {
            const byCode = new Map<string, number>();
            for (const r of ctx.scope.regions) {
              const rps = windowMean(ctx, inRegion(ctx.scope, r, requestsPerSecond));
              for (const [code, weight] of COUNTRIES[r.id] ?? []) {
                byCode.set(code, (byCode.get(code) ?? 0) + rps * weight);
              }
            }
            return {
              kind: 'geo',
              regions: [...byCode].map(([code, value]) => ({ code, value: round(value, 1) })),
              unit: unit('rps'),
            };
          },
        ),
        b.data(
          'pie',
          { id: 'p-channels', title: 'Orders by channel', rect: at(8, 0, 4, 5) },
          { showLegend: true, palette: 'categorical' },
          (ctx) => {
            const orders = ordersInWindow(ctx);
            const seed = seedOf('channels');
            const rows: RankedRow[] = CHANNELS.map(([label, share], i) => {
              const wobble = 1 + 0.04 * windowMean(ctx, (t, res) => fbm(seed + i, t, res));
              return { key: label, label, value: Math.round(orders * share * wobble) };
            });
            return { kind: 'ranked', rows, unit: unit('orders') };
          },
        ),
        b.data(
          'change',
          {
            id: 'p-change',
            title: 'Orders per minute by region, against a week before',
            rect: at(0, 5, 6, 3),
          },
          { compareLabel: 'a week before', increaseGood: true, showAbsolute: true },
          (ctx) => {
            const before = makeCtx(ctx.now - 7 * DAY, ctx.timeframe, ctx.scope);
            const rows = ctx.scope.regions.map((r) => {
              const signal = inRegion(ctx.scope, r, ordersPerMinute);
              const value = windowMean(ctx, signal);
              const previous = windowMean(before, signal);
              return {
                key: r.id,
                label: r.id,
                value: hasScope(ctx) ? round(value, 1) : null,
                previous: hasScope(ctx) ? round(previous, 1) : null,
              };
            });
            return { kind: 'change', rows, unit: unit('opm') };
          },
        ),
        b.data(
          'treemap',
          { id: 'p-departments', title: 'Order value by department', rect: at(6, 5, 6, 3) },
          { palette: 'categorical' },
          (ctx) => {
            const revenue =
              ordersInWindow(ctx) *
              (hasScope(ctx) ? windowMean(ctx, weighted(ctx.scope, basket)) : 0);
            const rows: RankedRow[] = DEPARTMENTS.map(([label, share]) => ({
              key: label,
              label,
              value: Math.round(revenue * share),
            }));
            return { kind: 'ranked', rows, unit: unit('dollars') };
          },
        ),
      ]),

      b.group({ id: 'p-latency', title: 'Latency', y: 13 }, { hue: 'purple', vivid: false }, [
        b.data(
          'heatmap',
          { id: 'p-heatmap', title: 'Checkout latency across pods', rect: at(0, 0, 8, 4) },
          { palette: 'purple', yAxis: { scale: 'linear', includeZero: true } },
          (ctx) => ({
            kind: 'timeseries',
            interval: ctx.heat.step,
            series: ctx.scope.envs.flatMap((env) =>
              podSeries(
                { ...ctx, scope: { ...ctx.scope, envs: [env] } },
                env === 'prod' ? 'checkout-api' : 'checkout-api-stg',
                6,
                ctx.heat,
                (r, pod, seed) => {
                  const factor =
                    r.id === 'us-east' && pod === 4 ? 1.55 : 0.78 + 0.42 * rand(seed, 1);
                  return (t, res) =>
                    checkoutP95(r, env, t, res) * 0.46 * factor * (1 + 0.24 * fbm(seed, t, res));
                },
                'purple',
              ),
            ),
          }),
        ),
        b.data(
          'distribution',
          { id: 'p-distribution', title: 'Search latency by pod', rect: at(8, 0, 4, 4) },
          { palette: 'purple' },
          (ctx) => ({
            kind: 'timeseries',
            interval: ctx.bars.step,
            series: ctx.scope.envs.flatMap((env) =>
              podSeries(
                { ...ctx, scope: { ...ctx.scope, envs: [env] } },
                env === 'prod' ? 'search-api' : 'search-api-stg',
                10,
                ctx.bars,
                (r, _pod, seed) => {
                  // A log-normal spread of pods around 120 ms.
                  const u = Math.max(1e-6, rand(seed, 2));
                  const v = rand(seed, 3);
                  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
                  const base = 118 * Math.exp(0.32 * z) * (env === 'prod' ? 1 : 0.6);
                  return (t, res) =>
                    base * (0.85 + 0.25 * busy(r, t, res)) * (1 + 0.12 * fbm(seed, t, res));
                },
                'purple',
              ),
            ),
          }),
        ),
        b.data(
          'timeseries',
          { id: 'p-db-time', title: 'Database query time by cluster', rect: at(0, 4, 6, 3) },
          { showLegend: true, yAxis: { scale: 'linear', includeZero: true }, markers: [] },
          (ctx) => {
            if (!hasScope(ctx)) return { kind: 'timeseries', series: [] };
            const load = weighted(ctx.scope, busyness);
            return {
              kind: 'timeseries',
              interval: ctx.line.step,
              series: DB_CLUSTERS.map(([name, base]) => {
                const seed = seedOf(`db|${name}`);
                return series(
                  `q0|cluster:${name}`,
                  name,
                  sampleGrid(
                    (t, res) => base * (0.8 + 0.4 * load(t, res)) * (1 + 0.12 * fbm(seed, t, res)),
                    ctx.line,
                  ),
                  2,
                  { unit: unit('ms') },
                );
              }),
            };
          },
        ),
        b.data(
          'timeseries',
          { id: 'p-queue', title: 'Orders waiting for a courier', rect: at(6, 4, 6, 3) },
          {
            showLegend: true,
            yAxis: { scale: 'linear', includeZero: true },
            markers: [{ value: 80, label: 'Alert at 80 orders', level: 'critical', dashed: true }],
          },
          (ctx) => ({
            kind: 'timeseries',
            interval: ctx.line.step,
            series: ctx.scope.regions.map((r) =>
              series(
                `q0|region:${r.id}`,
                r.id,
                sampleGrid(inRegion(ctx.scope, r, courierQueue), ctx.line),
                1,
                { display: 'area', unit: unit('orders') },
              ),
            ),
          }),
        ),
      ]),

      b.group({ id: 'p-infra', title: 'Infrastructure', y: 21 }, { hue: 'green', vivid: false }, [
        b.data(
          'hostmap',
          { id: 'p-hostmap', title: 'CPU by host', rect: at(0, 0, 8, 5) },
          { palette: 'orange', flip: false, nodeLabel: 'host' },
          (ctx) => {
            if (!hasScope(ctx)) return { kind: 'hostmap', nodes: [], unit: unit('percent') };
            const traffic = Math.min(1, trafficOf(ctx.scope));
            return {
              kind: 'hostmap',
              unit: unit('percent'),
              nodes: hostsOf(ctx.scope.regions).map((h) => {
                const seed = seedOf(`host|${h.name}`);
                const hot = h.name === 'worker-as-02' ? 38 : 0;
                const cpu = windowMean(
                  ctx,
                  (t, res) =>
                    h.cpu * (0.5 + 0.5 * busy(h.region, t, res)) * (0.4 + 0.6 * traffic) +
                    (rand(seed, 1) - 0.5) * 14 +
                    5 * fbm(seed, t, res) +
                    hot,
                );
                return { name: h.name, group: h.role, value: round(Math.max(2, cpu), 1) };
              }),
            };
          },
        ),
        b.data(
          'table',
          { id: 'p-clusters', title: 'Database clusters', rect: at(8, 0, 4, 5) },
          {},
          clusterTable,
        ),
        b.data(
          'timeseries',
          { id: 'p-network', title: 'Network out by region', rect: at(0, 5, 6, 3) },
          { showLegend: true, yAxis: { scale: 'linear', includeZero: true }, markers: [] },
          (ctx) => ({
            kind: 'timeseries',
            interval: ctx.line.step,
            series: ctx.scope.regions.map((r) => {
              const seed = seedOf(`net|${r.id}`);
              return series(
                `q0|region:${r.id}`,
                r.id,
                sampleGrid(
                  (t, res) =>
                    inRegion(ctx.scope, r, requestsPerSecond)(t, res) *
                    41 *
                    1024 *
                    (1 + 0.05 * fbm(seed, t, res)),
                  ctx.line,
                ),
                0,
                { unit: unit('bytesPerSecond') },
              );
            }),
          }),
        ),
        b.data(
          'value',
          {
            id: 'p-spend',
            title: 'Cloud spend, past week',
            rect: at(6, 5, 3, 3),
            pinned: '1w',
          },
          { autoscale: true, align: 'left', trend: 'line' },
          (ctx) => {
            if (!hasScope(ctx)) return { kind: 'value', value: null, unit: unit('dollars') };
            const staging = ctx.scope.envs.includes('prod') ? 0 : 1;
            const points = sampleGrid(
              (t, res) =>
                ctx.scope.regions.reduce(
                  (acc, r) =>
                    acc +
                    (SPEND_PER_HOUR[r.id] ?? 0) *
                      (0.82 + 0.25 * busy(r, t, res)) *
                      (staging ? 0.14 : 1),
                  0,
                ) *
                (ctx.line.step / HOUR),
              ctx.line,
            ).map(([t, v]): [number, number] => [t, round(v, 2)]);
            return {
              kind: 'value',
              value: maybeRound(sum(points), 0),
              unit: unit('dollars'),
              trend: points,
            };
          },
        ),
        b.data(
          'value',
          { id: 'p-hosts', title: 'Hosts reporting', rect: at(9, 5, 3, 3) },
          { autoscale: false, align: 'left', trend: 'none', precision: 0 },
          (ctx) => ({
            kind: 'value',
            value: hasScope(ctx) ? hostsOf(ctx.scope.regions).length : null,
            unit: unit('hosts'),
          }),
        ),
      ]),

      b.group(
        { id: 'p-reliability', title: 'Reliability', y: 30 },
        { hue: 'orange', vivid: false },
        [
          b.data(
            'slo',
            { id: 'p-slos', title: 'Service level objectives', rect: at(0, 0, 6, 4) },
            { list: true },
            sloData,
          ),
          b.data(
            'stream',
            { id: 'p-events', title: 'Recent changes', rect: at(6, 0, 6, 4) },
            { source: 'events', columns: [{ key: 'region', label: 'Region' }], showMessage: true },
            (ctx) => ({ kind: 'stream', rows: platformEvents(ctx) }),
          ),
        ],
      ),

      b.group(
        { id: 'p-experiments', title: 'Search and experiments', y: 35 },
        { hue: 'pink', vivid: false },
        [
          b.fixed(
            'unsupported',
            { id: 'p-funnel', title: 'Checkout funnel', rect: at(0, 0, 4, 3) },
            { reason: 'Funnel widgets have no public API, so this one stays in Datadog.' },
          ),
          b.data(
            'toplist',
            { id: 'p-no-results', title: 'Searches with no results', rect: at(4, 0, 4, 3) },
            { palette: 'orange' },
            (ctx) => {
              const searches = ordersInWindow(ctx) * 3.1 * 0.006;
              const rows: RankedRow[] = SEARCH_TERMS.slice(0, 8).map((term, i) => ({
                key: term,
                label: term,
                value: Math.round(searches * (0.26 / (1 + i * 0.55))),
              }));
              rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
              return { kind: 'ranked', rows, unit: unit('searches') };
            },
          ),
          b.data(
            'timeseries',
            { id: 'p-experiment', title: 'Checkout conversion by variant', rect: at(8, 0, 4, 3) },
            { showLegend: true, yAxis: { scale: 'linear', includeZero: false }, markers: [] },
            (ctx) => {
              if (!hasScope(ctx)) return { kind: 'timeseries', series: [] };
              const make = (key: string, label: string, base: number) => {
                const seed = seedOf(`exp|${key}`);
                return series(
                  `q0|variant:${key}`,
                  label,
                  sampleGrid(
                    weighted(
                      ctx.scope,
                      (r, _e, t, res) =>
                        base + 0.06 * REGIONS.indexOf(r) + 0.11 * fbm(seed, t, res),
                    ),
                    ctx.bars,
                  ),
                  2,
                  { unit: unit('percent') },
                );
              };
              return {
                kind: 'timeseries',
                interval: ctx.bars.step,
                series: [
                  make('control', 'Control', 3.12),
                  make('one-page', 'One-page checkout', 3.41),
                ],
              };
            },
          ),
        ],
      ),
    ],
    {
      tabs: [
        { id: 'overview', name: 'Overview', widgets: ['p-about', 'p-demand'] },
        { id: 'performance', name: 'Latency and hosts', widgets: ['p-latency', 'p-infra'] },
        { id: 'reliability', name: 'Reliability', widgets: ['p-reliability', 'p-experiments'] },
      ],
      defaultTimeframe: liveSpan('hour', 4)!,
    },
  );
}
