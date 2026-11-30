import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataOf, WidgetResult, WidgetType } from '../../src/shared/model';
import { DatadogError } from '../../src/server/types';
import { createLiveSource } from '../../src/server/board/source';
import {
  FakeClient,
  UNIT_BYTES_PER_SECOND,
  UNIT_MS,
  scalarResponse,
  timeseriesResponse,
} from './fake-client';
import { EVERY_TYPE_DASHBOARD, ORDERED_DASHBOARD } from './fixtures';

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;

function setup() {
  const client = new FakeClient()
    .on('GET', '/api/v1/dashboard/lmn-abc-001', ORDERED_DASHBOARD)
    .on('GET', '/api/v1/dashboard/lmn-abc-002', EVERY_TYPE_DASHBOARD);
  const source = createLiveSource(client);
  const resolve = (
    widgetId: string,
    extra: Partial<Parameters<typeof source.resolveWidget>[0]> = {},
  ) =>
    source.resolveWidget({
      dashboardId: 'lmn-abc-001',
      widgetId,
      timeframe: '1h',
      variables: {},
      ...extra,
    });
  return { client, source, resolve };
}

function data<T extends WidgetType>(result: WidgetResult, _type: T): DataOf<T> {
  if (!result.ok)
    throw new Error(`expected data, got ${result.error.code}: ${result.error.message}`);
  return result.data as DataOf<T>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('timeseries through /api/v2/query/timeseries', () => {
  it('substitutes variables, picks a bar interval and parses series', async () => {
    const { client, resolve } = setup();
    const times = [NOW - 2 * HOUR, NOW - HOUR];
    client.on(
      'POST',
      '/api/v2/query/timeseries',
      timeseriesResponse(
        [
          { query_index: 0, group_tags: ['depot:north'], unit: UNIT_MS },
          { query_index: 0, group_tags: ['depot:south'], unit: UNIT_MS },
        ],
        times,
        [
          [1, null],
          [3, 4],
        ],
      ),
    );
    const result = await resolve('201', { variables: { depot: ['north', 'south'] } });
    const body = client.callsTo('/api/v2/query/timeseries')[0]!.body as any;
    // The widget is pinned to a week, so the window ignores the board's hour.
    expect(body.data.attributes.to - body.data.attributes.from).toBe(7 * 24 * HOUR);
    expect(body.data.attributes.interval).toBe(3 * HOUR);
    expect(body.data.attributes.queries[0].query).toBe(
      'sum:parcel.scans{(depot:north OR depot:south),!depot:test} by {depot}.as_count()',
    );
    expect(body.data.attributes.formulas).toEqual([{ formula: 'a' }]);
    const series = data(result, 'timeseries').series;
    expect(series).toHaveLength(2);
    expect(series[0]).toEqual({
      key: '0.0|depot:north',
      label: 'scans (north)',
      display: 'bars',
      palette: 'warm',
      group: 0,
      lineStyle: 'dashed',
      lineWidth: 'thick',
      unit: { name: 'millisecond', short: 'ms', family: 'time', scaleFactor: 0.001 },
      points: [
        [times[0], 1],
        [times[1], null],
      ],
    });
    expect(data(result, 'timeseries').interval).toBe(HOUR);
    expect(result.ok && result.refreshIn).toBe(5 * MIN);
  });

  it('turns the "*" default into a bare filter', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/query/timeseries', timeseriesResponse([], [], []));
    await resolve('201');
    const body = client.callsTo('/api/v2/query/timeseries')[0]!.body as any;
    expect(body.data.attributes.queries[0].query).toBe(
      'sum:parcel.scans{!depot:test} by {depot}.as_count()',
    );
  });

  it('fetches the dashboard definition once for many widgets', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/query/timeseries', timeseriesResponse([], [], []));
    client.on('POST', '/api/v2/query/scalar', scalarResponse([], [{ name: 'q', values: [1] }]));
    await Promise.all([resolve('201'), resolve('202'), resolve('301')]);
    expect(client.callsTo('/api/v1/dashboard/lmn-abc-001')).toHaveLength(1);
    vi.setSystemTime(NOW + 61_000);
    await resolve('202');
    expect(client.callsTo('/api/v1/dashboard/lmn-abc-001')).toHaveLength(2);
  });
});

describe('scalars through /api/v2/query/scalar', () => {
  it('adds a missing aggregator, applies tones and fetches the trend', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/scalar',
      scalarResponse([], [{ name: 'q', values: [12], unit: UNIT_BYTES_PER_SECOND }]),
    );
    client.on(
      'POST',
      '/api/v2/query/timeseries',
      timeseriesResponse([{}], [NOW - 2 * MIN, NOW - MIN], [[5, 6]]),
    );
    const result = await resolve('202', { variables: { depot: ['north'] } });
    const body = client.callsTo('/api/v2/query/scalar')[0]!.body as any;
    expect(body.data.type).toBe('scalar_request');
    expect(body.data.attributes.interval).toBeUndefined();
    expect(body.data.attributes.queries[0]).toEqual({
      data_source: 'metrics',
      name: 'q',
      query: 'sum:parcel.late{depot:north}.as_count()',
      aggregator: 'avg',
    });
    expect(body.data.attributes.to - body.data.attributes.from).toBe(HOUR);
    const value = data(result, 'value');
    expect(value.value).toBe(12);
    expect(value.tone).toEqual({ level: 'critical', emphasis: 'fill' });
    expect(value.unit).toEqual({
      name: 'byte',
      short: 'B',
      family: 'bytes',
      scaleFactor: 1,
      per: { name: 'second', short: 's' },
    });
    expect(value.trend).toEqual([
      [NOW - 2 * MIN, 5],
      [NOW - MIN, 6],
    ]);
    expect(result.ok && result.refreshIn).toBe(30_000);
  });

  it('uses text tones and good fills from conditional formats', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/query/timeseries', timeseriesResponse([], [], []));
    client.on('POST', '/api/v2/query/scalar', scalarResponse([], [{ name: 'q', values: [3] }]));
    expect(data(await resolve('202'), 'value').tone).toEqual({
      level: 'warning',
      emphasis: 'text',
    });
    client.on('POST', '/api/v2/query/scalar', scalarResponse([], [{ name: 'q', values: [0] }]));
    vi.setSystemTime(NOW + 20_000);
    expect(data(await resolve('202'), 'value').tone).toEqual({ level: 'good', emphasis: 'fill' });
  });

  it('ranks a toplist by the formula limit and keeps keys stable', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/scalar',
      scalarResponse(
        [{ name: 'depot', values: [['north'], ['south'], ['east']] }],
        [{ name: 'a', values: [500, 950, null] }],
      ),
    );
    const ranked = data(await resolve('301'), 'toplist');
    expect(ranked.rows).toEqual([
      { key: '0|south', label: 'south', value: 950, tone: { level: 'warning', emphasis: 'fill' } },
      { key: '0|north', label: 'north', value: 500 },
    ]);
    const body = client.callsTo('/api/v2/query/scalar')[0]!.body as any;
    expect(body.data.attributes.queries[0].aggregator).toBe('sum');
    expect(body.data.attributes.formulas).toEqual([
      { formula: 'a', limit: { count: 2, order: 'desc' } },
    ]);
  });

  it('builds a table with alias labels, cell tones, units and the limit order', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/scalar',
      scalarResponse(
        [{ name: 'depot', values: [['north'], ['south']] }],
        [
          { name: 'a', values: [420, 120], unit: UNIT_MS },
          { name: 'b', values: [2, 0] },
        ],
      ),
    );
    const table = data(await resolve('302'), 'table');
    expect(table.columns).toEqual([
      { key: 'g0', label: 'Depot', type: 'text' },
      {
        key: 'r0f0',
        label: 'Latency',
        type: 'number',
        unit: { name: 'millisecond', short: 'ms', family: 'time', scaleFactor: 0.001 },
      },
      {
        key: 'r0f1',
        label: 'Errors',
        type: 'number',
        unit: { name: 'error', short: 'errors', family: 'general' },
      },
    ]);
    expect(table.rows).toEqual([
      { key: 'south', cells: [{ value: 'south' }, { value: 120 }, { value: 0 }] },
      {
        key: 'north',
        cells: [
          { value: 'north' },
          { value: 420, tone: { level: 'critical', emphasis: 'text' } },
          { value: 2 },
        ],
      },
    ]);
  });

  it('reads country codes for a geomap', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/scalar',
      scalarResponse(
        [{ name: '@geo.country_iso_code', values: [['us'], ['DE'], ['N/A']] }],
        [{ name: 'q', values: [7, 9, 1] }],
      ),
    );
    expect(data(await resolve('408'), 'geomap')).toEqual({
      kind: 'geo',
      regions: [
        { code: 'DE', value: 9 },
        { code: 'US', value: 7 },
      ],
    });
  });

  it('compares a change widget with the window a day before', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/query/scalar', (request: any) => {
      const before = request.body.data.attributes.to < NOW - HOUR;
      return scalarResponse(
        [{ name: 'depot', values: [['north'], ['south']] }],
        [{ name: 'a', values: before ? [10, 10] : [15, 40] }],
      );
    });
    const change = data(await resolve('415'), 'change');
    expect(change.rows).toEqual([
      { key: 'south', label: 'south', value: 40, previous: 10 },
      { key: 'north', label: 'north', value: 15, previous: 10 },
    ]);
    const bodies = client
      .callsTo('/api/v2/query/scalar')
      .map((call: any) => call.body.data.attributes);
    expect(bodies.map((body) => NOW - body.to).sort((a, b) => a - b)).toEqual([0, 24 * HOUR]);
  });
});

describe('legacy requests', () => {
  it('runs a q request on /api/v1/query and labels series by their group tags', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      status: 'ok',
      series: [
        {
          metric: 'system.cpu.user',
          display_name: 'system.cpu.user',
          scope: 'depot:north,host:a',
          expression: 'avg:system.cpu.user{depot:north,host:a}',
          pointlist: [
            [NOW - 2 * MIN, 1.5],
            [NOW - MIN, null],
          ],
          unit: [{ family: 'percentage', name: 'percent', short_name: '%', scale_factor: 1 }, null],
        },
        {
          metric: 'system.cpu.user',
          display_name: 'system.cpu.user',
          scope: 'depot:north,host:b',
          expression: 'avg:system.cpu.user{depot:north,host:b}',
          pointlist: [[NOW - MIN, 2]],
          unit: null,
        },
      ],
    });
    const result = await resolve('411', { variables: { depot: ['north'] } });
    const call = client.callsTo('/api/v1/query')[0]!;
    expect(call.method).toBe('GET');
    expect(call.query).toEqual({
      from: Math.floor((NOW - HOUR) / 1000),
      to: Math.ceil(NOW / 1000),
      query: 'avg:system.cpu.user{depot:north} by {host}',
    });
    const series = data(result, 'timeseries').series;
    // depot:north is the variable's filter, shared by every series; only host is grouped.
    expect(series.map((item) => [item.key, item.label])).toEqual([
      ['0|avg:system.cpu.user{depot:north,host:a}', 'North A (a)'],
      ['0|avg:system.cpu.user{depot:north,host:b}', 'b'],
    ]);
    expect(series[0]!.unit?.name).toBe('percent');
    expect(series[0]!.points).toEqual([
      [NOW - 2 * MIN, 1.5],
      [NOW - MIN, null],
    ]);
  });

  it('reduces a legacy query value with the last point by default', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      series: [
        {
          scope: '*',
          expression: 'avg:parcel.uptime{*}',
          pointlist: [
            [1, 5],
            [2, 7],
            [3, null],
          ],
        },
      ],
    });
    expect(data(await resolve('412'), 'value').value).toBe(7);
  });

  it('translates a legacy log_query to a v2 events query', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/timeseries',
      timeseriesResponse([{ group_tags: ['@http.status_code:200'] }], [NOW - MIN], [[3]]),
    );
    const series = data(await resolve('413'), 'timeseries').series;
    const body = client.callsTo('/api/v2/query/timeseries')[0]!.body as any;
    expect(body.data.attributes.queries).toEqual([
      {
        data_source: 'logs',
        name: 'q',
        indexes: ['main'],
        search: { query: 'service:handoff' },
        compute: { aggregation: 'count' },
        group_by: [
          { facet: '@http.status_code', limit: 5, sort: { aggregation: 'count', order: 'desc' } },
        ],
      },
    ]);
    expect(body.data.attributes.formulas).toEqual([{ formula: 'q' }]);
    expect(body.data.attributes.interval).toBe(MIN);
    expect(series[0]).toMatchObject({ label: '200', display: 'bars' });
  });

  it('says a process query has no public API', async () => {
    const { resolve } = setup();
    const result = await resolve('414');
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'unsupported',
        message: 'Live process queries cannot be read through the Datadog API.',
      },
    });
  });
});

describe('streams', () => {
  it('reads a logs list stream newest first, with levels and fields', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/logs/events/search', {
      data: [
        {
          id: 'l1',
          attributes: {
            timestamp: new Date(NOW - 5 * MIN).toISOString(),
            status: 'error',
            service: 'driver-app',
            message: 'Scan rejected\nstack trace here',
            attributes: { usr: { id: 42 }, 'http.status_code': 500 },
          },
        },
        {
          id: 'l2',
          attributes: {
            timestamp: new Date(NOW - MIN).toISOString(),
            status: 'warn',
            host: 'van-7',
            message: '',
          },
        },
      ],
    });
    const stream = data(await resolve('402', { variables: { depot: ['north'] } }), 'stream');
    const body = client.callsTo('/api/v2/logs/events/search')[0]!.body as any;
    expect(body).toEqual({
      filter: {
        query: 'service:driver-app status:error depot:north',
        from: String(NOW - HOUR),
        to: String(NOW),
        indexes: ['main'],
      },
      sort: '-timestamp',
      page: { limit: 50 },
    });
    expect(stream.rows).toEqual([
      { id: 'l2', time: NOW - MIN, level: 'warn', message: '', origin: 'van-7' },
      {
        id: 'l1',
        time: NOW - 5 * MIN,
        level: 'error',
        message: 'Scan rejected',
        origin: 'driver-app',
        fields: { service: 'driver-app', '@usr.id': '42', '@http.status_code': '500' },
      },
    ]);
  });

  it('reads an event stream with the event title as its message', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/events/search', {
      data: [
        {
          id: 'e1',
          attributes: {
            timestamp: new Date(NOW - MIN).toISOString(),
            message: '%%%\nBody text',
            tags: ['service:router'],
            attributes: { title: 'Deploy finished', status: 'success' },
          },
        },
      ],
    });
    const stream = data(await resolve('410'), 'stream');
    expect(stream.rows).toEqual([
      { id: 'e1', time: NOW - MIN, level: 'ok', message: 'Deploy finished', origin: 'router' },
    ]);
    expect((client.callsTo('/api/v2/events/search')[0]!.body as any).filter.query).toBe(
      'tags:deploy',
    );
    const result = await resolve('410');
    expect(result.ok && result.refreshIn).toBe(30_000);
  });

  it('reads a RUM stream', async () => {
    const { client, source } = setup();
    client.on('POST', '/api/v2/rum/events/search', {
      data: [
        {
          id: 'r1',
          attributes: {
            timestamp: new Date(NOW - MIN).toISOString(),
            service: 'web',
            attributes: { type: 'error', error: { message: 'Cannot read map' } },
          },
        },
      ],
    });
    const result = await source.resolveWidget({
      dashboardId: 'lmn-abc-002',
      widgetId: '1008',
      timeframe: '15m',
      variables: {},
    });
    expect(data(result, 'stream').rows).toEqual([
      { id: 'r1', time: NOW - MIN, level: 'error', message: 'Cannot read map', origin: 'web' },
    ]);
  });
});

describe('monitors, objectives, checks and host maps', () => {
  it('counts monitors by state and lists the worst first', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/monitor/search', {
      counts: {
        status: [
          { name: 'OK', count: 5 },
          { name: 'Alert', count: 1 },
          { name: 'No Data', count: 1 },
          { name: 'Warn', count: 1 },
        ],
      },
      monitors: [
        { id: 1, name: 'Scanner offline', status: 'OK', priority: 2 },
        {
          id: 2,
          name: 'Depot queue backed up',
          status: 'Warn',
          priority: 3,
          overall_state_modified: (NOW - HOUR) / 1000,
        },
        {
          id: 3,
          name: 'Label printer down',
          status: 'Alert',
          priority: 1,
          overall_state_modified: (NOW - MIN) / 1000,
        },
        { id: 4, name: 'Weather feed', status: 'No Data', muted_until_ts: -1 },
      ],
    });
    const monitors = data(await resolve('404'), 'monitors');
    expect(client.callsTo('/api/v1/monitor/search')[0]!.query).toMatchObject({
      query: 'tag:team:depots',
    });
    expect(monitors.counts).toEqual({ alert: 1, warn: 1, no_data: 0, ok: 5, muted: 1, unknown: 0 });
    expect(monitors.items.map((item) => [item.id, item.state])).toEqual([
      ['3', 'alert'],
      ['2', 'warn'],
      ['4', 'muted'],
      ['1', 'ok'],
    ]);
    expect(monitors.items[0]).toEqual({
      id: '3',
      name: 'Label printer down',
      state: 'alert',
      since: NOW - MIN,
      priority: 1,
    });
  });

  it('reads SLOs with their budget and state', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/slo/search', {
      data: {
        attributes: {
          slos: [
            {
              data: {
                id: 'slo-a',
                attributes: {
                  name: 'Scans accepted',
                  timeframe: '7d',
                  overall_status: [
                    {
                      timeframe: '7d',
                      target: 99.9,
                      status: 99.95,
                      error_budget_remaining: 50,
                      state: 'ok',
                    },
                  ],
                },
              },
            },
            {
              data: {
                id: 'slo-b',
                attributes: {
                  name: 'Labels printed',
                  timeframe: '30d',
                  overall_status: [
                    {
                      timeframe: '30d',
                      target: 99,
                      status: 98,
                      error_budget_remaining: -100,
                      state: 'breached',
                    },
                  ],
                },
              },
            },
          ],
        },
      },
    });
    const slo = data(await resolve('405'), 'slo');
    expect(client.callsTo('/api/v1/slo/search')[0]!.query).toMatchObject({
      query: 'team:depots',
      'page[size]': 10,
    });
    expect(slo.items).toEqual([
      {
        id: 'slo-b|30d',
        name: 'Labels printed',
        target: 99,
        value: 98,
        budgetRemaining: -100,
        window: '30d',
        state: 'breached',
      },
      {
        id: 'slo-a|7d',
        name: 'Scans accepted',
        target: 99.9,
        value: 99.95,
        budgetRemaining: 50,
        window: '7d',
        state: 'ok',
      },
    ]);
  });

  it('reads the agent check from the hosts API', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/hosts', { host_list: [{ name: 'depot-north-1', up: true }] });
    expect(data(await resolve('406'), 'check')).toEqual({ kind: 'check', state: 'ok' });
    expect(client.callsTo('/api/v1/hosts')[0]!.query).toMatchObject({
      filter: 'host:depot-north-1',
    });
  });

  it('reads other checks from the service check monitors that watch them', async () => {
    const { client, source } = setup();
    client.on('GET', '/api/v1/monitor/groups/search', {
      groups: [
        {
          type: 'service check',
          group: 'instance:web',
          group_tags: ['instance:web'],
          status: 'Alert',
        },
        { type: 'metric alert', group: 'instance:web', group_tags: ['instance:web'], status: 'OK' },
      ],
    });
    const result = await source.resolveWidget({
      dashboardId: 'lmn-abc-002',
      widgetId: '1015',
      timeframe: '1h',
      variables: {},
    });
    expect(data(result, 'check')).toEqual({ kind: 'check', state: 'critical' });
    client.on('GET', '/api/v1/monitor/groups/search', { groups: [] });
    vi.setSystemTime(NOW + 40_000);
    const missing = await source.resolveWidget({
      dashboardId: 'lmn-abc-002',
      widgetId: '1015',
      timeframe: '1h',
      variables: {},
    });
    expect(missing).toMatchObject({
      ok: false,
      error: {
        code: 'unsupported',
        message:
          'The http.can_connect check can be shown only when a service check monitor watches it.',
      },
    });
  });

  it('scopes the host map fill query and returns one node per host', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      series: [
        {
          scope: 'depot:north,host:a',
          expression: 'x',
          pointlist: [
            [1, 10],
            [2, 20],
          ],
        },
        { scope: 'depot:south,host:b', expression: 'y', pointlist: [[1, null]] },
      ],
    });
    const hostmap = data(await resolve('407'), 'hostmap');
    expect(client.callsTo('/api/v1/query')[0]!.query).toMatchObject({
      query: 'avg:system.cpu.user{env:prod} by {host,depot}',
    });
    expect(hostmap.nodes).toEqual([
      { name: 'a', group: 'north', value: 15 },
      { name: 'b', group: 'south', value: null },
    ]);
  });
});

describe('alert widgets', () => {
  it('draws an alert graph from its metric monitor query', async () => {
    const { client, source } = setup();
    client.on('GET', '/api/v1/monitor/7', {
      type: 'query alert',
      query: 'avg(last_5m):avg:parcel.queue{*} > 100',
    });
    client.on('GET', '/api/v1/query', {
      series: [{ scope: '*', expression: 'avg:parcel.queue{*}', pointlist: [[1, 4]] }],
    });
    const graph = await source.resolveWidget({
      dashboardId: 'lmn-abc-002',
      widgetId: '1024',
      timeframe: '1h',
      variables: {},
    });
    expect(data(graph, 'timeseries').series).toHaveLength(1);
    expect(client.callsTo('/api/v1/query')[0]!.query).toMatchObject({
      query: 'avg:parcel.queue{*}',
    });
    const value = await source.resolveWidget({
      dashboardId: 'lmn-abc-002',
      widgetId: '1025',
      timeframe: '1h',
      variables: {},
    });
    expect(data(value, 'value').value).toBe(4);
    const valueCall = client.callsTo('/api/v1/query')[1]!.query as { from: number; to: number };
    expect(valueCall.to - valueCall.from).toBe(300);
  });
});

describe('errors', () => {
  it.each([
    [
      new DatadogError('Forbidden', 403),
      'forbidden',
      'The application key lacks the timeseries_query permission this widget needs.',
    ],
    [
      new DatadogError('Too many', 429),
      'rate_limited',
      'Datadog is limiting requests, so this widget will try again shortly.',
    ],
    [
      new DatadogError('Bad', 400, [
        'Error parsing query: unknown function "rolup" at position 31 of the query, check the docs.',
      ]),
      'query',
      'Datadog rejected the query: Error parsing query: unknown function "rolup" at position 31 of the query, check the docs.',
    ],
    [
      new DatadogError('Unavailable', 503),
      'network',
      'Datadog returned a server error, so this widget will try again shortly.',
    ],
    [
      new TypeError('fetch failed'),
      'network',
      'Datadog could not be reached, so this widget will try again shortly.',
    ],
  ])('turns %s into %s', async (error, code, message) => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/query/scalar', () => {
      throw error;
    });
    const result = await resolve('301');
    expect(result).toEqual({ ok: false, error: { code, message }, refreshIn: expect.any(Number) });
  });

  it('shortens a long reason', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/query/scalar', () => {
      throw new DatadogError('Bad', 400, [`Query parsing error: ${'word '.repeat(60)}`]);
    });
    const result = await resolve('301');
    expect(!result.ok && result.error.message.length).toBeLessThan(180);
    expect(!result.ok && result.error.message.endsWith('….')).toBe(true);
  });

  it('names the logs permission for a forbidden log search', async () => {
    const { client, resolve } = setup();
    client.on('POST', '/api/v2/logs/events/search', () => {
      throw new DatadogError('Forbidden', 403);
    });
    expect(await resolve('402')).toMatchObject({
      ok: false,
      error: {
        code: 'forbidden',
        message: 'The application key lacks the logs_read_data permission this widget needs.',
      },
    });
  });

  it('reports unsupported and missing widgets without calling Datadog for data', async () => {
    const { client, resolve } = setup();
    expect(await resolve('401')).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    expect(await resolve('nope')).toMatchObject({ ok: false, error: { code: 'query' } });
    expect(client.calls.every((call) => call.path.startsWith('/api/v1/dashboard'))).toBe(true);
  });

  it('never rejects when the dashboard cannot be read', async () => {
    const client = new FakeClient().on('GET', /^\/api\/v1\/dashboard\//, () => {
      throw new DatadogError('Forbidden', 403);
    });
    const result = await createLiveSource(client).resolveWidget({
      dashboardId: 'x',
      widgetId: '1',
      timeframe: '1h',
      variables: {},
    });
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'forbidden',
        message: 'The application key lacks the dashboards_read permission this widget needs.',
      },
    });
  });
});

describe('dashboards', () => {
  it('lists dashboards sorted by title', async () => {
    const client = new FakeClient().on('GET', '/api/v1/dashboard', {
      dashboards: [
        {
          id: 'b',
          title: 'Zeta',
          layout_type: 'free',
          modified_at: '2026-01-01T00:00:00Z',
          author_handle: 'ops@example.com',
        },
        { id: 'a', title: 'Alpha', description: '', layout_type: 'ordered' },
      ],
    });
    expect(await createLiveSource(client).listDashboards()).toEqual([
      { id: 'a', title: 'Alpha', layout: 'ordered' },
      {
        id: 'b',
        title: 'Zeta',
        layout: 'free',
        modifiedAt: '2026-01-01T00:00:00Z',
        author: 'ops@example.com',
      },
    ]);
  });

  it('reads a fresh board each time one is opened', async () => {
    const { client, source } = setup();
    const board = await source.getBoard('lmn-abc-001');
    await source.getBoard('lmn-abc-001');
    expect(board.title).toBe('Lumen Parcel depots');
    expect(client.callsTo('/api/v1/dashboard/lmn-abc-001')).toHaveLength(2);
  });

  it('names the missing id when Datadog has no such dashboard', async () => {
    const client = new FakeClient().on('GET', /^\/api\/v1\/dashboard\//, () => {
      throw new DatadogError('Datadog could not find what was asked for (404).', 404);
    });
    await expect(createLiveSource(client).getBoard('zzz-zzz-zzz')).rejects.toMatchObject({
      status: 404,
      message: expect.stringContaining('"zzz-zzz-zzz"'),
    });
  });
});
