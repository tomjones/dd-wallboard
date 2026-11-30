/**
 * The one-screen service board: the hero of the README.
 */
import type { Series, TableData, TemplateVariable, Tone } from '../../../shared/model';
import {
  basket,
  busyness,
  checkoutP95,
  crashFree,
  inRegion,
  ordersPerMinute,
  requestsPerSecond,
  STATUS_CLASSES,
  statusShares,
  unit,
  weighted,
  total,
} from '../company';
import { monitorsData, warningLogs } from '../events';
import { fbm, round, sampleGrid, seedOf } from '../time';
import {
  at,
  type Ctx,
  type DemoBoard,
  last,
  makeBoard,
  maybeRound,
  mean,
  series,
  stack,
  sum,
  toneAbove,
  toneBelow,
} from '../widgets';
import { regionVariable, envVariable } from './variables';

export const STOREFRONT_ID = 'demo-storefront';

// ---------------------------------------------------------------- shared series

export function rpsByRegion(ctx: Ctx): Series[] {
  return ctx.scope.regions.map((r) =>
    series(
      `q0|region:${r.id}`,
      r.id,
      sampleGrid(inRegion(ctx.scope, r, requestsPerSecond), ctx.line),
      1,
      { unit: unit('rps') },
    ),
  );
}

export function responsesByStatus(ctx: Ctx): Series[] {
  if (!ctx.scope.regions.length || !ctx.scope.envs.length) return [];
  const seconds = ctx.bars.step / 1000;
  return STATUS_CLASSES.map((code) =>
    series(
      `q0|status_class:${code}`,
      code,
      sampleGrid(
        total(
          ctx.scope,
          (r, e, t, res) => requestsPerSecond(r, e, t, res) * statusShares(r, e, t, res)[code],
        ),
        ctx.bars,
      ).map(([t, v]) => [t, v * seconds]),
      0,
      { display: 'bars', palette: 'semantic', unit: unit('requests') },
    ),
  );
}

export function checkoutLatency(ctx: Ctx): Series[] {
  if (!ctx.scope.regions.length || !ctx.scope.envs.length) return [];
  return [
    series('q0', 'p95', sampleGrid(weighted(ctx.scope, checkoutP95), ctx.line), 0, {
      display: 'area',
      unit: unit('ms'),
    }),
  ];
}

function errorRate(ctx: Ctx): number | null {
  const bars = responsesByStatus(ctx);
  const all = sum(stack(bars));
  const errors = sum(bars.find((s) => s.label === '5xx')?.points ?? []);
  if (!all || errors === null) return null;
  return round((100 * errors) / all, 3);
}

function checkoutP95Mean(ctx: Ctx): number | null {
  return maybeRound(mean(checkoutLatency(ctx)[0]?.points ?? []), 0);
}

// ---------------------------------------------------------------- services

interface ServiceDef {
  name: string;
  /** Share of storefront requests that reach this service. */
  share: number;
  p95: number;
  errors: number;
}

const SERVICES: ServiceDef[] = [
  { name: 'storefront-web', share: 0.46, p95: 212, errors: 0.05 },
  { name: 'search-api', share: 0.22, p95: 146, errors: 0.03 },
  { name: 'cart-service', share: 0.14, p95: 96, errors: 0.06 },
  { name: 'checkout-api', share: 0.05, p95: 0, errors: 0 },
  { name: 'inventory-sync', share: 0.06, p95: 264, errors: 0.31 },
  { name: 'payments-gateway', share: 0.03, p95: 381, errors: 0.12 },
  { name: 'courier-dispatch', share: 0.02, p95: 318, errors: 0.09 },
  { name: 'picker-app-api', share: 0.02, p95: 184, errors: 2.62 },
];

function serviceTable(ctx: Ctx): TableData {
  const columns: TableData['columns'] = [
    { key: 'service', label: 'Service', type: 'text' },
    { key: 'rps', label: 'Requests', type: 'number', unit: unit('rps'), precision: 0 },
    { key: 'p95', label: 'p95', type: 'number', unit: unit('ms'), precision: 0 },
    { key: 'errors', label: 'Errors', type: 'number', unit: unit('percent'), precision: 2 },
  ];
  if (!ctx.scope.regions.length || !ctx.scope.envs.length) {
    return { kind: 'table', columns, rows: [] };
  }
  const totalRps = mean(sampleGrid(total(ctx.scope, requestsPerSecond), ctx.bars)) ?? 0;
  const load = mean(sampleGrid(weighted(ctx.scope, busyness), ctx.bars)) ?? 0;
  const staging = !ctx.scope.envs.includes('prod');
  const rows = SERVICES.map((svc) => {
    const seed = seedOf(`svc|${svc.name}`);
    const wobble = mean(sampleGrid((t, res) => fbm(seed, t, res), ctx.bars)) ?? 0;
    const isCheckout = svc.name === 'checkout-api';
    const p95 = isCheckout
      ? checkoutP95Mean(ctx)
      : round(svc.p95 * (0.9 + 0.2 * load + 0.08 * wobble) * (staging ? 0.5 : 1), 0);
    const errors = isCheckout
      ? errorRate(ctx)
      : round(svc.errors * (1 + 0.25 * wobble) * (staging ? 0.3 : 1), 2);
    const p95Tone: Tone | undefined =
      p95 !== null && p95 >= 450 ? { level: 'warning', emphasis: 'text' } : undefined;
    let errorTone: Tone | undefined;
    if (errors !== null && errors >= 2) errorTone = { level: 'critical', emphasis: 'fill' };
    else if (errors !== null && errors >= 0.5) errorTone = { level: 'warning', emphasis: 'text' };
    return {
      key: svc.name,
      cells: [
        { value: svc.name },
        { value: round(totalRps * svc.share, 0) },
        { value: p95, ...(p95Tone ? { tone: p95Tone } : {}) },
        { value: errors, ...(errorTone ? { tone: errorTone } : {}) },
      ],
    };
  });
  return { kind: 'table', columns, rows };
}

const ENDPOINTS: [path: string, factor: number][] = [
  ['POST /checkout/confirm', 1.21],
  ['POST /payments/authorize', 1.04],
  ['GET /delivery/slots', 0.83],
  ['POST /basket/items', 0.52],
  ['GET /search', 0.41],
  ['GET /orders/:id/track', 0.33],
  ['GET /catalogue/aisles', 0.24],
];

// ---------------------------------------------------------------- the board

export function storefrontBoard(variables: TemplateVariable[] = defaultVariables()): DemoBoard {
  return makeBoard(
    {
      id: STOREFRONT_ID,
      title: 'Storefront and checkout',
      description:
        'Orders, traffic, checkout latency and service health for Mossgrove grocery delivery, all four regions on one screen.',
      modifiedAt: '2026-11-24T09:12:00.000Z',
      author: 'platform-oncall@mossgrove.example',
    },
    'ordered',
    variables,
    (b) => [
      b.group({ id: 'g-now', title: 'Right now', y: 0 }, { hue: 'blue', vivid: false }, [
        b.data(
          'value',
          { id: 'v-orders', title: 'Orders per minute', rect: at(0, 0, 2, 2) },
          { autoscale: false, align: 'left', trend: 'area', precision: 0 },
          (ctx) => {
            const points = sampleGrid(total(ctx.scope, ordersPerMinute), ctx.line).map(
              ([t, v]): [number, number] => [t, round(v, 1)],
            );
            return {
              kind: 'value',
              value: maybeRound(last(points), 0),
              unit: unit('opm'),
              trend: points,
            };
          },
        ),
        b.data(
          'value',
          { id: 'v-rps', title: 'Requests per second', rect: at(2, 0, 2, 2) },
          { autoscale: true, align: 'left', trend: 'line' },
          (ctx) => {
            const trend = stack(rpsByRegion(ctx)).map(([t, v]): [number, number] => [
              t,
              round(v, 1),
            ]);
            return { kind: 'value', value: last(trend), unit: unit('rps'), trend };
          },
        ),
        b.data(
          'value',
          { id: 'v-errors', title: 'Error rate', rect: at(4, 0, 2, 2) },
          { autoscale: false, align: 'left', trend: 'none', precision: 2 },
          (ctx) => {
            const value = errorRate(ctx);
            return {
              kind: 'value',
              value,
              unit: unit('percent'),
              ...(value !== null ? { tone: toneAbove(value, 1, 3) } : {}),
            };
          },
        ),
        b.data(
          'value',
          { id: 'v-p95', title: 'Checkout p95', rect: at(6, 0, 2, 2) },
          { autoscale: true, align: 'left', trend: 'none' },
          (ctx) => {
            const value = checkoutP95Mean(ctx);
            return {
              kind: 'value',
              value,
              unit: unit('ms'),
              ...(value !== null ? { tone: toneAbove(value, 450, 900) } : {}),
            };
          },
        ),
        b.data(
          'value',
          { id: 'v-basket', title: 'Average basket', rect: at(8, 0, 2, 2) },
          { autoscale: true, align: 'left', trend: 'bars', precision: 2 },
          (ctx) => {
            const points = ctx.scope.regions.length
              ? sampleGrid(weighted(ctx.scope, basket), ctx.bars).map(
                  ([t, v]): [number, number] => [t, round(v, 2)],
                )
              : [];
            return {
              kind: 'value',
              value: maybeRound(mean(points), 2),
              unit: unit('dollars'),
              trend: points,
            };
          },
        ),
        b.data(
          'value',
          { id: 'v-crash', title: 'Picker app crash-free sessions', rect: at(10, 0, 2, 2) },
          { autoscale: false, align: 'left', trend: 'none', precision: 1 },
          (ctx) => {
            const points = ctx.scope.regions.length
              ? sampleGrid(weighted(ctx.scope, crashFree), ctx.bars)
              : [];
            const value = maybeRound(mean(points), 2);
            return {
              kind: 'value',
              value,
              unit: unit('percent'),
              ...(value !== null ? { tone: toneBelow(value, 99.5, 98) } : {}),
            };
          },
        ),
      ]),

      b.group({ id: 'g-traffic', title: 'Traffic', y: 3 }, { hue: 'purple', vivid: false }, [
        b.data(
          'timeseries',
          { id: 'ts-rps', title: 'Requests per second by region', rect: at(0, 0, 4, 3) },
          { showLegend: true, yAxis: { scale: 'linear', includeZero: true }, markers: [] },
          (ctx) => ({ kind: 'timeseries', series: rpsByRegion(ctx), interval: ctx.line.step }),
        ),
        b.data(
          'timeseries',
          { id: 'ts-status', title: 'Responses by status code', rect: at(4, 0, 4, 3) },
          { showLegend: true, yAxis: { scale: 'linear', includeZero: true }, markers: [] },
          (ctx) => ({
            kind: 'timeseries',
            series: responsesByStatus(ctx),
            interval: ctx.bars.step,
          }),
        ),
        b.data(
          'timeseries',
          { id: 'ts-p95', title: 'Checkout latency, p95', rect: at(8, 0, 4, 3) },
          {
            showLegend: false,
            yAxis: { scale: 'linear', includeZero: true },
            markers: [{ value: 450, label: 'Warning at 450 ms', level: 'warning', dashed: true }],
          },
          (ctx) => ({ kind: 'timeseries', series: checkoutLatency(ctx), interval: ctx.line.step }),
        ),
      ]),

      b.group({ id: 'g-services', title: 'Services', y: 7 }, { hue: 'green', vivid: false }, [
        b.data(
          'toplist',
          { id: 'tl-endpoints', title: 'Slowest endpoints, p95', rect: at(0, 0, 3, 4) },
          { palette: 'blue' },
          (ctx) => {
            const p95 = checkoutP95Mean(ctx);
            const rows = ENDPOINTS.map(([path, factor], i) => {
              const value = p95 === null ? null : round(p95 * factor * (1 - i * 0.004), 0);
              return {
                key: path,
                label: path,
                value,
                ...(value !== null && value >= 600
                  ? { tone: { level: 'warning' as const, emphasis: 'text' as const } }
                  : {}),
              };
            });
            return { kind: 'ranked', rows, unit: unit('ms') };
          },
        ),
        b.data(
          'table',
          { id: 'tb-services', title: 'Service health', rect: at(3, 0, 4, 4) },
          {},
          serviceTable,
        ),
        b.data(
          'monitors',
          { id: 'mon-summary', title: 'Monitors', rect: at(7, 0, 2, 4) },
          { display: 'both', unit: 'monitors', hideOk: true, emphasis: 'fill' },
          (ctx) => monitorsData(ctx),
        ),
        b.data(
          'stream',
          { id: 'logs-warn', title: 'Warnings and errors', rect: at(9, 0, 3, 4) },
          { source: 'logs', columns: [], showMessage: true },
          (ctx) => ({ kind: 'stream', rows: warningLogs(ctx) }),
        ),
      ]),
    ],
  );
}

function defaultVariables(): TemplateVariable[] {
  return [envVariable(), regionVariable()];
}
