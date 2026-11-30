/**
 * Regressions found by running the live source against real dashboards. Every
 * dashboard, metric and tag here is invented: Kestrel Ferries, a fictional
 * ferry operator, reproduces each response shape that went wrong.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataOf, WidgetResult, WidgetType } from '../../src/shared/model';
import { createLiveSource } from '../../src/server/board/source';
import { fieldLabel } from '../../src/server/board/style';
import { unitFromPair } from '../../src/server/board/units';
import { FakeClient, scalarResponse, timeseriesResponse } from './fake-client';

const NOW = Date.UTC(2026, 4, 2, 9, 0, 0);
const MIN = 60_000;

const DASHBOARD = {
  id: 'kfr-abc-001',
  title: 'Kestrel Ferries crossings',
  layout_type: 'ordered',
  template_variables: [{ name: 'port', prefix: 'port', default: 'harbour' }],
  widgets: [
    {
      id: 1,
      layout: { x: 0, y: 0, width: 6, height: 3 },
      definition: {
        type: 'timeseries',
        title: 'Deck load by lane',
        requests: [
          {
            q: 'max:ferry.deck.load{$port,!lane:spare,!lane:crew} by {lane}',
            display_type: 'line',
          },
        ],
      },
    },
    {
      id: 2,
      layout: { x: 6, y: 0, width: 6, height: 3 },
      definition: {
        type: 'toplist',
        title: 'Tickets by class and kiosk',
        requests: [{ q: 'avg:ferry.tickets.sold{$port} by {class,kiosk}' }],
      },
    },
    {
      id: 3,
      layout: { x: 0, y: 3, width: 6, height: 3 },
      definition: {
        type: 'query_table',
        title: 'Engine hours per vessel',
        requests: [{ q: 'avg:ferry.engine.hours{$port,!vessel:dry_dock} by {vessel}' }],
      },
    },
    {
      id: 4,
      layout: { x: 6, y: 3, width: 6, height: 3 },
      definition: {
        type: 'timeseries',
        title: 'Alarms raised',
        requests: [
          {
            response_format: 'timeseries',
            display_type: 'bars',
            queries: [
              {
                data_source: 'events',
                name: 'p',
                compute: { aggregation: 'count' },
                search: { query: 'source:alarm status:error -kind:drill severity:urgent' },
              },
              {
                data_source: 'events',
                name: 'n',
                compute: { aggregation: 'count' },
                search: { query: 'source:alarm status:error -kind:drill severity:routine' },
              },
              {
                data_source: 'events',
                name: 'e',
                compute: { aggregation: 'count' },
                search: {
                  query: 'source:alarm status:error -kind:drill (severity:low OR team:galley)',
                },
              },
            ],
            formulas: [{ formula: 'p' }, { formula: 'n' }, { formula: 'e' }],
          },
        ],
      },
    },
    {
      id: 5,
      layout: { x: 0, y: 6, width: 6, height: 3 },
      definition: {
        type: 'query_table',
        title: 'Fuel by vessel',
        requests: [
          {
            response_format: 'scalar',
            queries: [
              {
                data_source: 'metrics',
                name: 'a',
                query: 'avg:ferry.fuel.level{deck:upper} by {vessel}',
                aggregator: 'avg',
              },
              {
                data_source: 'metrics',
                name: 'b',
                query: 'avg:ferry.fuel.level{deck:lower} by {vessel}',
                aggregator: 'avg',
              },
            ],
            formulas: [{ formula: 'a' }, { formula: 'b' }],
          },
        ],
      },
    },
    {
      id: 6,
      layout: { x: 6, y: 6, width: 6, height: 3 },
      definition: {
        type: 'timeseries',
        title: 'Passengers and gates',
        requests: [
          { q: 'avg:ferry.passengers.aboard{$port}', display_type: 'line' },
          { q: 'avg:ferry.gates.open{$port} by {gate}', display_type: 'line' },
        ],
      },
    },
  ],
};

/** A v1 series the way Datadog sends it: the scope carries the filter, tag_set the groups. */
function v1Series(metric: string, scope: string, tagSet: string[] | undefined, value: number) {
  return {
    metric,
    display_name: metric,
    scope,
    expression: `max:${metric}{${scope}}`,
    ...(tagSet ? { tag_set: tagSet } : {}),
    pointlist: [[NOW - MIN, value]],
    unit: null,
  };
}

function setup() {
  const client = new FakeClient().on('GET', '/api/v1/dashboard/kfr-abc-001', DASHBOARD);
  const source = createLiveSource(client);
  const resolve = (widgetId: string) =>
    source.resolveWidget({
      dashboardId: 'kfr-abc-001',
      widgetId,
      timeframe: '1h',
      variables: {},
    });
  return { client, resolve };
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

describe('legacy series are labelled by their group tags only', () => {
  it('leaves the filter tags out of a timeseries legend', async () => {
    const { client, resolve } = setup();
    const filter = 'port:harbour,!lane:crew,!lane:spare';
    client.on('GET', '/api/v1/query', {
      status: 'ok',
      series: [
        v1Series('ferry.deck.load', `lane:north,${filter}`, ['lane:north'], 40),
        v1Series('ferry.deck.load', `lane:south,${filter}`, ['lane:south'], 55),
      ],
    });
    const series = data(await resolve('1'), 'timeseries').series;
    expect(series.map((item) => item.label)).toEqual(['north', 'south']);
  });

  it('labels an ungrouped series by its metric when the scope is only a filter', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      status: 'ok',
      series: [v1Series('ferry.deck.load', 'port:harbour,!lane:crew,!lane:spare', [], 40)],
    });
    const series = data(await resolve('1'), 'timeseries').series;
    expect(series.map((item) => item.label)).toEqual(['ferry.deck.load']);
  });

  it('picks the group tags out of the scope when tag_set is missing', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      status: 'ok',
      series: [v1Series('ferry.deck.load', 'port:harbour,!lane:crew,lane:west', undefined, 12)],
    });
    const series = data(await resolve('1'), 'timeseries').series;
    expect(series.map((item) => item.label)).toEqual(['west']);
  });

  it('ranks toplist rows by group values without the filter', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      status: 'ok',
      series: [
        // Datadog lists tags alphabetically; the author grouped by class, then kiosk.
        v1Series(
          'ferry.tickets.sold',
          'class:deck,kiosk:k2,port:harbour',
          ['class:deck', 'kiosk:k2'],
          8,
        ),
        v1Series(
          'ferry.tickets.sold',
          'class:cabin,kiosk:k1,port:harbour',
          ['class:cabin', 'kiosk:k1'],
          30,
        ),
      ],
    });
    const rows = data(await resolve('2'), 'toplist').rows;
    expect(rows.map((row) => [row.label, row.value])).toEqual([
      ['cabin, k1', 30],
      ['deck, k2', 8],
    ]);
  });

  it('gives a legacy table one text column per group key', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', {
      status: 'ok',
      series: [
        v1Series(
          'ferry.engine.hours',
          'port:harbour,!vessel:dry_dock,vessel:tern',
          ['vessel:tern'],
          7,
        ),
        v1Series(
          'ferry.engine.hours',
          'port:harbour,!vessel:dry_dock,vessel:auk',
          ['vessel:auk'],
          9,
        ),
      ],
    });
    const table = data(await resolve('3'), 'table');
    expect(table.columns.map((column) => [column.label, column.type])).toEqual([
      ['Vessel', 'text'],
      ['ferry.engine.hours', 'number'],
    ]);
    expect(table.rows.map((row) => row.cells.map((cell) => cell.value))).toEqual([
      ['auk', 9],
      ['tern', 7],
    ]);
  });

  it('names the metric in grouped labels when the widget has several requests', async () => {
    const { client, resolve } = setup();
    client.on('GET', '/api/v1/query', (request: { query?: { query?: unknown } }) =>
      String(request.query?.query).includes('gates')
        ? {
            status: 'ok',
            series: [
              v1Series('ferry.gates.open', 'gate:a,port:harbour', ['gate:a'], 1),
              v1Series('ferry.gates.open', 'gate:b,port:harbour', ['gate:b'], 0),
            ],
          }
        : { status: 'ok', series: [v1Series('ferry.passengers.aboard', 'port:harbour', [], 310)] },
    );
    const series = data(await resolve('6'), 'timeseries').series;
    expect(series.map((item) => item.label)).toEqual([
      'ferry.passengers.aboard',
      'ferry.gates.open (a)',
      'ferry.gates.open (b)',
    ]);
  });
});

describe('formulas without an alias get labels that tell them apart', () => {
  it('names event counts by the search terms they do not share', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/timeseries',
      timeseriesResponse(
        [{ query_index: 0 }, { query_index: 1 }, { query_index: 2 }],
        [NOW - MIN],
        [[3], [5], [1]],
      ),
    );
    const series = data(await resolve('4'), 'timeseries').series;
    expect(series.map((item) => item.label)).toEqual([
      'severity:urgent',
      'severity:routine',
      '(severity:low OR team:galley)',
    ]);
  });

  it('names one metric under two filters by the filter tag that differs', async () => {
    const { client, resolve } = setup();
    client.on(
      'POST',
      '/api/v2/query/scalar',
      scalarResponse(
        [{ name: 'vessel', values: [['tern'], ['auk']] }],
        [
          { name: 'a', values: [60, 75] },
          { name: 'b', values: [40, 20] },
        ],
      ),
    );
    const table = data(await resolve('5'), 'table');
    expect(table.columns.map((column) => column.label)).toEqual([
      'Vessel',
      'ferry.fuel.level (deck:upper)',
      'ferry.fuel.level (deck:lower)',
    ]);
  });
});

describe('field labels', () => {
  it('splits camel-cased attribute names into sentence-case words', () => {
    expect(fieldLabel('@detail.requestParameters.bucketName')).toBe('Bucket name');
    expect(fieldLabel('@detail.recipientAccountId')).toBe('Recipient account ID');
    expect(fieldLabel('@detail.userIdentity.RoleArn')).toBe('Role ARN');
    expect(fieldLabel('@line_item.sku')).toBe('SKU');
    expect(fieldLabel('@http.status_code')).toBe('Status code');
    expect(fieldLabel('@network.client.geoip.country.iso_code')).toBe('ISO code');
  });
});

describe('count units without a short name', () => {
  it('shows the plural Datadog sends', () => {
    expect(
      unitFromPair([
        {
          family: 'logging',
          name: 'entry',
          plural: 'entries',
          scale_factor: 1,
          short_name: null as unknown as string,
        },
        null,
      ]),
    ).toEqual({ name: 'entry', short: 'entries', family: 'logging', scaleFactor: 1 });
  });

  it('drops the generic unit, which names nothing', () => {
    const generic = { family: 'general', name: 'unit', plural: 'units', scale_factor: 1 };
    const second = {
      family: 'time',
      name: 'second',
      plural: 'seconds',
      short_name: 's',
      scale_factor: 1,
    };
    expect(unitFromPair([generic, null])).toBeUndefined();
    expect(unitFromPair([generic, second])).toEqual({
      name: '',
      per: { name: 'second', short: 's' },
    });
  });

  it('keeps scaled families on their own names', () => {
    const fraction = {
      family: 'percentage',
      name: 'fraction',
      plural: 'fractions',
      scale_factor: 100,
      short_name: '',
    };
    expect(unitFromPair([fraction, null])).toEqual({
      name: 'fraction',
      family: 'percentage',
      scaleFactor: 100,
    });
  });
});
