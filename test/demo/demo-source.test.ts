import { describe, expect, it } from 'vitest';
import type {
  Board,
  BoardWidget,
  DataByType,
  Series,
  TableData,
  TimeseriesData,
  ValueData,
  WidgetResult,
} from '../../src/shared/model';
import { TIMEFRAMES } from '../../src/shared/timeframes';
import { createDemoSource } from '../../src/server/demo';

const NOW = Date.UTC(2026, 10, 30, 20, 0, 0);
const clock = (t: number) => () => t;

const KIND: { [T in keyof DataByType]: DataByType[T]['kind'] } = {
  timeseries: 'timeseries',
  heatmap: 'timeseries',
  distribution: 'timeseries',
  value: 'value',
  toplist: 'ranked',
  pie: 'ranked',
  treemap: 'ranked',
  table: 'table',
  change: 'change',
  geomap: 'geo',
  hostmap: 'hostmap',
  stream: 'stream',
  monitors: 'monitors',
  slo: 'slo',
  check: 'check',
};

function flatten(widgets: BoardWidget[]): BoardWidget[] {
  return widgets.flatMap((w) => (w.type === 'group' ? [w, ...flatten(w.children)] : [w]));
}

async function boards(now = NOW): Promise<Board[]> {
  const source = createDemoSource({ now: clock(now) });
  const list = await source.listDashboards();
  return Promise.all(list.map((d) => source.getBoard(d.id)));
}

function ok(result: WidgetResult) {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result;
}

async function resolve(
  dashboardId: string,
  widgetId: string,
  options: {
    now?: number;
    timeframe?: (typeof TIMEFRAMES)[number]['id'];
    variables?: Record<string, string[]>;
  } = {},
) {
  const source = createDemoSource({ now: clock(options.now ?? NOW) });
  return ok(
    await source.resolveWidget({
      dashboardId,
      widgetId,
      timeframe: options.timeframe ?? '1h',
      variables: options.variables ?? {},
    }),
  );
}

const STOREFRONT = 'demo-storefront';
const PLATFORM = 'demo-platform';
const STORE_FLOOR = 'demo-store-floor';

describe('demo boards', () => {
  it('lists three dashboards with descriptions', async () => {
    const list = await createDemoSource().listDashboards();
    expect(list.map((d) => d.id)).toEqual([STOREFRONT, PLATFORM, STORE_FLOOR]);
    for (const d of list) expect(d.description?.length).toBeGreaterThan(20);
    expect(list.map((d) => d.layout)).toEqual(['ordered', 'ordered', 'free']);
  });

  it('returns a fresh deep copy of a board', async () => {
    const source = createDemoSource();
    const first = await source.getBoard(STOREFRONT);
    first.title = 'changed';
    first.widgets[0]!.rect.x = 99;
    const second = await source.getBoard(STOREFRONT);
    expect(second.title).not.toBe('changed');
    expect(second.widgets[0]!.rect.x).toBe(0);
  });

  it('rejects an unknown board id', async () => {
    await expect(createDemoSource().getBoard('nope')).rejects.toThrow(/no demo dashboard/);
    await expect(createDemoSource().getBoard('nope')).rejects.toMatchObject({ status: 404 });
  });

  it('keeps widget ids unique and groups sized to their children', async () => {
    for (const board of await boards()) {
      const all = flatten(board.widgets);
      expect(new Set(all.map((w) => w.id)).size).toBe(all.length);
      for (const w of all) {
        if (w.type !== 'group') continue;
        const bottom = Math.max(...w.children.map((c) => c.rect.y + c.rect.h));
        expect(w.spec.rows).toBe(bottom);
        expect(w.rect.h).toBe(bottom + 1);
        for (const c of w.children) expect(c.rect.x + c.rect.w).toBeLessThanOrEqual(12);
      }
      const bottom = Math.max(...board.widgets.map((w) => w.rect.y + w.rect.h));
      expect(board.rows).toBe(bottom);
    }
  });

  it('sizes the service board for one screen and the platform board for tabs with pages', async () => {
    const [service, platform, floor] = await boards();
    expect(service!.rows).toBeGreaterThanOrEqual(10);
    expect(service!.rows).toBeLessThanOrEqual(12);
    // The tallest tab is more than one screen.
    expect(platform!.rows).toBeGreaterThanOrEqual(15);
    expect(platform!.rows).toBeLessThanOrEqual(22);
    expect(platform!.tabs?.map((t) => t.name)).toHaveLength(3);
    const tabIds = new Set(platform!.tabs!.map((t) => t.id));
    for (const w of platform!.widgets) expect(tabIds.has(w.tabId!)).toBe(true);
    // Each tab starts at the top.
    for (const id of tabIds) {
      const top = Math.min(...platform!.widgets.filter((w) => w.tabId === id).map((w) => w.rect.y));
      expect(top).toBe(0);
    }
    expect(platform!.defaultTimeframe).toEqual({
      ms: 4 * 3_600_000,
      label: 'Past 4 hours',
      short: '4h',
    });
    const groups = platform!.widgets.filter((w) => w.type === 'group').length;
    expect(groups).toBeGreaterThanOrEqual(5);
    expect(groups).toBeLessThanOrEqual(6);
    expect(floor!.layout).toBe('free');
    expect(floor!.widgets.length).toBeGreaterThanOrEqual(10);
    expect(floor!.widgets.every((w) => w.type !== 'group')).toBe(true);
    expect(floor!.columns).toBe(Math.max(...floor!.widgets.map((w) => w.rect.x + w.rect.w)));
  });

  it('reads the default timeframe as the board default, or the past hour', async () => {
    const source = createDemoSource({ now: clock(NOW) });
    const at = async (dashboardId: string, widgetId: string) => {
      const result = ok(
        await source.resolveWidget({ dashboardId, widgetId, timeframe: 'default', variables: {} }),
      );
      return result.range.to - result.range.from;
    };
    expect(await at(PLATFORM, 'p-db-time')).toBe(4 * 3_600_000);
    const storefront = flatten((await source.getBoard(STOREFRONT)).widgets).find(
      (w) => w.needsData && !w.pinnedTimeframe,
    )!;
    expect(await at(STOREFRONT, storefront.id)).toBe(3_600_000);
  });

  it('covers every widget type across the boards', async () => {
    const [service, platform] = await boards();
    const types = (b: Board) => new Set(flatten(b.widgets).map((w) => w.type));
    const remaining = [
      'heatmap',
      'distribution',
      'change',
      'pie',
      'treemap',
      'geomap',
      'hostmap',
      'slo',
      'check',
      'note',
      'text',
      'image',
      'stream',
      'table',
      'unsupported',
    ] as const;
    for (const t of remaining) expect(types(platform!), t).toContain(t);
    for (const t of ['group', 'value', 'timeseries', 'toplist', 'table', 'monitors', 'stream'])
      expect(types(service!), t).toContain(t);
    const stream = flatten(platform!.widgets).find((w) => w.type === 'stream');
    expect(stream?.type === 'stream' && stream.spec.source).toBe('events');
    const tvars = platform!.templateVariables.map((v) => v.name);
    expect(tvars).toEqual(['env', 'region']);
    for (const v of platform!.templateVariables)
      expect(v.availableValues?.length).toBeGreaterThan(1);
  });
});

describe('demo widget data', () => {
  it('resolves every data widget of every board for every timeframe', async () => {
    const source = createDemoSource({ now: clock(NOW) });
    for (const board of await boards()) {
      for (const widget of flatten(board.widgets)) {
        if (!widget.needsData) continue;
        for (const tf of TIMEFRAMES) {
          const result = await source.resolveWidget({
            dashboardId: board.id,
            widgetId: widget.id,
            timeframe: tf.id,
            variables: {},
          });
          const good = ok(result);
          const expected = KIND[widget.type as keyof DataByType];
          expect(good.data.kind, `${widget.id} ${tf.id}`).toBe(expected);
          expect(good.refreshIn).toBe(10_000);
          expect(good.fetchedAt).toBe(NOW);
          const span = widget.pinnedTimeframe
            ? TIMEFRAMES.find((t) => t.id === widget.pinnedTimeframe)!.ms
            : tf.ms;
          expect(good.range).toEqual({ from: NOW - span, to: NOW });
          if (good.data.kind === 'timeseries') {
            expect(good.data.series.length, `${widget.id} ${tf.id}`).toBeGreaterThan(0);
            for (const s of good.data.series) {
              expect(s.points.length).toBeGreaterThanOrEqual(20);
              expect(s.points.length).toBeLessThanOrEqual(300);
              for (const [t] of s.points) {
                expect(t).toBeGreaterThanOrEqual(good.range.from);
                expect(t).toBeLessThanOrEqual(good.range.to);
              }
            }
          }
        }
      }
    }
  }, 60_000);

  it('answers widgets without data and unknown ids without rejecting', async () => {
    const source = createDemoSource({ now: clock(NOW) });
    const ask = (dashboardId: string, widgetId: string) =>
      source.resolveWidget({ dashboardId, widgetId, timeframe: '1h', variables: {} });
    const unsupported = await ask(PLATFORM, 'p-funnel');
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) expect(unsupported.error.code).toBe('unsupported');
    for (const [d, w] of [
      [PLATFORM, 'nope'],
      ['nope', 'p-geo'],
      [PLATFORM, 'p-note'],
    ] as const) {
      const result = await ask(d, w);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('internal');
    }
    const bad = await source.resolveWidget({
      dashboardId: PLATFORM,
      widgetId: 'p-geo',
      timeframe: 'forever' as never,
      variables: {},
    });
    expect(bad.ok).toBe(false);
  });

  it('keeps series sorted by time with stable keys, and extends the same line on refresh', async () => {
    const source = createDemoSource({ now: clock(NOW) });
    const later = createDemoSource({ now: clock(NOW + 10_000) });
    for (const board of await boards()) {
      for (const widget of flatten(board.widgets)) {
        if (!['timeseries', 'heatmap', 'distribution'].includes(widget.type)) continue;
        const request = {
          dashboardId: board.id,
          widgetId: widget.id,
          timeframe: '1h' as const,
          variables: {},
        };
        const a = ok(await source.resolveWidget(request)).data as TimeseriesData;
        const b = ok(await later.resolveWidget(request)).data as TimeseriesData;
        expect(b.series.map((s) => s.key)).toEqual(a.series.map((s) => s.key));
        for (const s of a.series) {
          const times = s.points.map((p) => p[0]);
          expect(times).toEqual([...times].sort((x, y) => x - y));
          const next = b.series.find((x) => x.key === s.key)!;
          const byTime = new Map(next.points.map(([t, v]) => [t, v]));
          for (const [t, v] of s.points) if (byTime.has(t)) expect(byTime.get(t)).toBe(v);
        }
      }
    }
  }, 30_000);

  it('is deterministic for a fixed clock', async () => {
    const one = createDemoSource({ now: clock(NOW) });
    const two = createDemoSource({ now: clock(NOW) });
    for (const board of await boards()) {
      for (const widget of flatten(board.widgets)) {
        if (!widget.needsData) continue;
        const request = {
          dashboardId: board.id,
          widgetId: widget.id,
          timeframe: '4h' as const,
          variables: {},
        };
        expect(await two.resolveWidget(request)).toEqual(await one.resolveWidget(request));
      }
    }
  }, 30_000);

  it('zero-argument source uses the real clock', async () => {
    const before = Date.now();
    const result = ok(
      await createDemoSource().resolveWidget({
        dashboardId: STOREFRONT,
        widgetId: 'v-rps',
        timeframe: '1h',
        variables: {},
      }),
    );
    expect(result.fetchedAt).toBeGreaterThanOrEqual(before);
  });
});

describe('figures that agree', () => {
  const lastSum = (series: Series[]) =>
    series.reduce((acc, s) => acc + (s.points.at(-1)?.[1] ?? 0), 0);

  for (const timeframe of ['15m', '1h', '1d', '1mo'] as const) {
    it(`tiles match their charts over ${timeframe}`, async () => {
      const rps = (await resolve(STOREFRONT, 'v-rps', { timeframe })).data as ValueData;
      const chart = (await resolve(STOREFRONT, 'ts-rps', { timeframe })).data as TimeseriesData;
      expect(rps.value).toBeCloseTo(lastSum(chart.series), 6);
      expect(rps.unit?.per?.name).toBe('second');

      const p95 = (await resolve(STOREFRONT, 'v-p95', { timeframe })).data as ValueData;
      const area = (await resolve(STOREFRONT, 'ts-p95', { timeframe })).data as TimeseriesData;
      const points = area.series[0]!.points.map((p) => p[1]!);
      expect(p95.value).toBe(Math.round(points.reduce((a, b) => a + b, 0) / points.length));
      expect(p95.unit?.name).toBe('millisecond');

      const errors = (await resolve(STOREFRONT, 'v-errors', { timeframe })).data as ValueData;
      const status = (await resolve(STOREFRONT, 'ts-status', { timeframe })).data as TimeseriesData;
      const total = status.series.reduce(
        (acc, s) => acc + s.points.reduce((a, p) => a + (p[1] ?? 0), 0),
        0,
      );
      const fives = status.series
        .find((s) => s.label === '5xx')!
        .points.reduce((a, p) => a + (p[1] ?? 0), 0);
      expect(errors.value).toBeCloseTo((100 * fives) / total, 3);

      const table = (await resolve(STOREFRONT, 'tb-services', { timeframe })).data as TableData;
      const checkout = table.rows.find((r) => r.key === 'checkout-api')!;
      expect(checkout.cells[2]!.value).toBe(p95.value);
      expect(checkout.cells[3]!.value).toBe(errors.value);
    });
  }

  it('the host count tile matches the host map', async () => {
    const hosts = (await resolve(PLATFORM, 'p-hosts')).data as ValueData;
    const map = (await resolve(PLATFORM, 'p-hostmap')).data;
    expect(map.kind === 'hostmap' && map.nodes.length).toBe(hosts.value);
    expect(hosts.value).toBe(40);
  });

  it('the orders tile matches the last point of its trend', async () => {
    const orders = (await resolve(STOREFRONT, 'v-orders')).data as ValueData;
    expect(orders.value).toBe(Math.round(orders.trend!.at(-1)![1]!));
  });

  it('puts the service board tiles in the states the screenshot needs', async () => {
    const tone = async (id: string) => ((await resolve(STOREFRONT, id)).data as ValueData).tone;
    expect(await tone('v-orders')).toBeUndefined();
    expect(await tone('v-errors')).toEqual({ level: 'good', emphasis: 'fill' });
    expect(await tone('v-p95')).toEqual({ level: 'warning', emphasis: 'fill' });
    expect(await tone('v-crash')).toEqual({ level: 'critical', emphasis: 'fill' });
  });
});

describe('timeframes and template variables', () => {
  it('scales window totals with the window', async () => {
    const total = async (timeframe: '1h' | '1d') => {
      const pie = (await resolve(PLATFORM, 'p-channels', { timeframe })).data;
      return pie.kind === 'ranked' ? pie.rows.reduce((a, r) => a + (r.value ?? 0), 0) : 0;
    };
    expect(await total('1d')).toBeGreaterThan((await total('1h')) * 8);
  });

  it('pins the spend tile to a week whatever the board timeframe', async () => {
    const a = await resolve(PLATFORM, 'p-spend', { timeframe: '15m' });
    const b = await resolve(PLATFORM, 'p-spend', { timeframe: '3mo' });
    expect(a.range).toEqual(b.range);
    expect(a.data).toEqual(b.data);
  });

  it('filters by region', async () => {
    const all = (await resolve(STOREFRONT, 'ts-rps')).data as TimeseriesData;
    const one = (await resolve(STOREFRONT, 'ts-rps', { variables: { region: ['eu-central'] } }))
      .data as TimeseriesData;
    expect(all.series.length).toBe(4);
    expect(one.series.map((s) => s.key)).toEqual(['q0|region:eu-central']);
    const geo = (await resolve(PLATFORM, 'p-geo', { variables: { region: ['eu-central'] } })).data;
    expect(geo.kind === 'geo' && geo.regions.length).toBeLessThan(15);
    const allGeo = (await resolve(PLATFORM, 'p-geo')).data;
    expect(allGeo.kind === 'geo' && allGeo.regions.length).toBeGreaterThanOrEqual(25);
    const hosts = (await resolve(PLATFORM, 'p-hostmap', { variables: { region: ['us-east'] } }))
      .data;
    expect(hosts.kind === 'hostmap' && hosts.nodes.length).toBe(10);
  });

  it('shrinks traffic in staging', async () => {
    const prod = (await resolve(STOREFRONT, 'v-rps')).data as ValueData;
    const staging = (await resolve(STOREFRONT, 'v-rps', { variables: { env: ['staging'] } }))
      .data as ValueData;
    expect(staging.value!).toBeLessThan(prod.value! / 10);
    const crash = (await resolve(STOREFRONT, 'v-crash', { variables: { env: ['staging'] } }))
      .data as ValueData;
    expect(crash.tone?.level).toBe('good');
  });

  it('fills units for formatting', async () => {
    const network = (await resolve(PLATFORM, 'p-network')).data as TimeseriesData;
    expect(network.series[0]!.unit).toMatchObject({ family: 'bytes', per: { name: 'second' } });
    const spend = (await resolve(PLATFORM, 'p-spend')).data as ValueData;
    expect(spend.unit).toMatchObject({ name: 'dollar', family: 'money' });
    const errors = (await resolve(STOREFRONT, 'v-errors')).data as ValueData;
    expect(errors.unit?.name).toBe('percent');
    const clusters = (await resolve(PLATFORM, 'p-clusters')).data as TableData;
    expect(clusters.columns[1]!.unit?.family).toBe('bytes');
  });

  it('keeps geomap codes to ISO alpha-2', async () => {
    const geo = (await resolve(PLATFORM, 'p-geo')).data;
    if (geo.kind !== 'geo') throw new Error('not geo');
    for (const r of geo.regions) expect(r.code).toMatch(/^[A-Z]{2}$/);
  });
});
