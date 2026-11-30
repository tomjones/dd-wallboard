/**
 * A free-layout board: the screen above the packing benches at the invented
 * Northgate store. Widgets sit on an absolute canvas at uneven sizes.
 */
import type { RankedRow } from '../../../shared/model';
import { busy, ordersPerMinute, REGIONS, unit } from '../company';
import { courierArrivals, scalesCheck, storeMonitors } from '../events';
import { LOGO_DARK, LOGO_LIGHT } from '../logo';
import { fbm, rand, round, sampleGrid, seedOf, type Signal } from '../time';
import {
  at,
  type Ctx,
  type DemoBoard,
  last,
  makeBoard,
  maybeRound,
  mean,
  series,
} from '../widgets';

export const STORE_FLOOR_ID = 'demo-store-floor';

const NORTHGATE = REGIONS[0]!;
/** Northgate's share of us-east orders. */
const SHARE = 0.06;

const storeOpm: Signal = (t, res) => ordersPerMinute(NORTHGATE, 'prod', t, res) * SHARE;

const ordersToPick: Signal = (t, res) =>
  storeOpm(t, res) *
  (4.6 + 1.8 * busy(NORTHGATE, t, res)) *
  (1 + 0.1 * fbm(seedOf('store|pick'), t, res));

const oldestWaiting: Signal = (t, res) =>
  3.2 + 6.1 * busy(NORTHGATE, t, res) + 0.9 * fbm(seedOf('store|oldest'), t, res);

const pickersOnShift: Signal = (t, res) => 5 + 19 * Math.min(1, busy(NORTHGATE, t, res) * 1.1);

const pickRate: Signal = (t, res) => 94 + 7 * fbm(seedOf('store|rate'), t, res);

const freezer: Signal = (t, res) => -18.6 + 0.5 * fbm(seedOf('store|freezer'), t, res);

const OUT_OF_STOCK: [string, number][] = [
  ['Oat milk barista, 1 l', 1],
  ['Sourdough loaf', 0.74],
  ['Free-range eggs, 12', 0.61],
  ['Ripe avocados, 4 pack', 0.48],
  ['Baby spinach, 200 g', 0.39],
  ['Frozen dumplings', 0.27],
  ['Lime, each', 0.2],
];

function windowOrders(ctx: Ctx): number {
  const minutes = ctx.bars.step / 60_000;
  return sampleGrid(storeOpm, ctx.bars).reduce((a, [, v]) => a + v * minutes, 0);
}

export function storeFloorBoard(): DemoBoard {
  return makeBoard(
    {
      id: STORE_FLOOR_ID,
      title: 'Northgate store floor',
      description:
        'The free-layout screen above the packing benches: orders to pick, couriers arriving and store alerts.',
      modifiedAt: '2026-11-18T07:05:00.000Z',
      author: 'northgate-leads@mossgrove.example',
    },
    'free',
    [],
    (b) => [
      b.fixed(
        'text',
        { id: 's-title', rect: at(0, 0, 80, 6) },
        { text: 'Northgate store floor', size: 2.2, align: 'left' },
      ),
      b.fixed(
        'image',
        { id: 's-logo', rect: at(100, 0, 28, 6) },
        { url: LOGO_LIGHT, urlDark: LOGO_DARK, fit: 'contain' },
      ),
      b.data(
        'value',
        { id: 's-to-pick', title: 'Orders to pick', rect: at(0, 8, 30, 16) },
        { autoscale: false, align: 'left', trend: 'area', precision: 0 },
        (ctx) => {
          const points = sampleGrid(ordersToPick, ctx.line).map(([t, v]): [number, number] => [
            t,
            round(v, 1),
          ]);
          const value = maybeRound(last(points), 0);
          return {
            kind: 'value',
            value,
            unit: unit('orders'),
            trend: points,
            ...(value !== null && value >= 120
              ? { tone: { level: 'warning' as const, emphasis: 'fill' as const } }
              : {}),
          };
        },
      ),
      b.data(
        'value',
        { id: 's-oldest', title: 'Oldest order waiting', rect: at(32, 8, 30, 16) },
        { autoscale: false, align: 'left', trend: 'none', precision: 1 },
        (ctx) => {
          const value = maybeRound(last(sampleGrid(oldestWaiting, ctx.line)), 1);
          return {
            kind: 'value',
            value,
            unit: unit('minutes'),
            ...(value !== null && value >= 8
              ? { tone: { level: 'warning' as const, emphasis: 'text' as const } }
              : {}),
          };
        },
      ),
      b.data(
        'timeseries',
        { id: 's-packed', title: 'Orders packed', rect: at(64, 8, 64, 24) },
        { showLegend: false, yAxis: { scale: 'linear', includeZero: true }, markers: [] },
        (ctx) => {
          const minutes = ctx.bars.step / 60_000;
          return {
            kind: 'timeseries',
            interval: ctx.bars.step,
            series: [
              series(
                'q0',
                'orders packed',
                sampleGrid(storeOpm, ctx.bars).map(([t, v]) => [t, v * minutes]),
                0,
                { display: 'bars', unit: unit('orders') },
              ),
            ],
          };
        },
      ),
      b.data(
        'value',
        { id: 's-pickers', title: 'Pickers on shift', rect: at(0, 26, 20, 12) },
        { autoscale: false, align: 'left', trend: 'none', precision: 0 },
        (ctx) => ({
          kind: 'value',
          value: maybeRound(last(sampleGrid(pickersOnShift, ctx.line)), 0),
        }),
      ),
      b.data(
        'value',
        { id: 's-rate', title: 'Items picked per hour, each', rect: at(22, 26, 20, 12) },
        { autoscale: false, align: 'left', trend: 'none', precision: 0 },
        (ctx) => ({
          kind: 'value',
          value: maybeRound(mean(sampleGrid(pickRate, ctx.bars)), 0),
          unit: unit('itemsPerHour'),
        }),
      ),
      b.data(
        'value',
        { id: 's-freezer', title: 'Freezer aisle', rect: at(44, 26, 18, 12) },
        { autoscale: false, align: 'left', trend: 'line', precision: 1 },
        (ctx) => {
          const points = sampleGrid(freezer, ctx.bars).map(([t, v]): [number, number] => [
            t,
            round(v, 2),
          ]);
          const value = maybeRound(last(points), 1);
          return {
            kind: 'value',
            value,
            unit: unit('celsius'),
            trend: points,
            tone: {
              level: value !== null && value > -15 ? 'critical' : 'good',
              emphasis: 'text',
            },
          };
        },
      ),
      b.data(
        'toplist',
        { id: 's-out-of-stock', title: 'Out of stock, orders affected', rect: at(0, 40, 42, 32) },
        { palette: 'orange' },
        (ctx) => {
          const orders = windowOrders(ctx);
          const seed = seedOf('store|oos');
          const rows: RankedRow[] = OUT_OF_STOCK.map(([label, weight], i) => ({
            key: label,
            label,
            value: Math.max(0, Math.round(orders * 0.035 * weight * (0.9 + 0.2 * rand(seed, i)))),
          }));
          rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
          return { kind: 'ranked', rows, unit: unit('orders') };
        },
      ),
      b.data(
        'monitors',
        { id: 's-alerts', title: 'Store alerts', rect: at(44, 40, 36, 18) },
        { display: 'both', unit: 'monitors', hideOk: true, emphasis: 'fill' },
        storeMonitors,
      ),
      b.data(
        'check',
        { id: 's-scales', title: 'Packing scales', rect: at(44, 60, 36, 12) },
        { check: 'scale.can_weigh', scope: 'store:northgate' },
        () => scalesCheck(),
      ),
      b.data(
        'stream',
        { id: 's-couriers', title: 'Courier arrivals', rect: at(82, 34, 46, 38) },
        { source: 'other', columns: [{ key: 'bay', label: 'Bay' }], showMessage: true },
        (ctx) => ({ kind: 'stream', rows: courierArrivals(ctx) }),
      ),
    ],
  );
}
