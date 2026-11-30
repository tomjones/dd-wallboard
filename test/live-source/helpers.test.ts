import { describe, expect, it } from 'vitest';
import { formatValue } from '../../src/shared/format';
import {
  parseMarkerValue,
  palette,
  swatch,
  fieldLabel,
  relativeSize,
} from '../../src/server/board/style';
import { substitute, tidyMetricQuery, variableValues } from '../../src/server/board/variables';
import { toneFor } from '../../src/server/board/tones';
import { unitFromName, unitFromNumberFormat, unitFromPair } from '../../src/server/board/units';
import { intervalFor, refreshFor, windowFor } from '../../src/server/board/timewindow';
import { orderTags, groupOrder, reduce } from '../../src/server/board/parse';
import { parseMonitorQuery } from '../../src/server/board/resolvers/alert';
import { scopeHostQuery } from '../../src/server/board/resolvers/hostmap';
import { requestShape, topReducer } from '../../src/server/board/queries';
import { shortReason } from '../../src/server/board/errors';
import { legacyEventQuery } from '../../src/server/board/resolvers/stream';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('template variables', () => {
  const values = variableValues(
    [
      { name: 'env', prefix: 'env', defaults: ['prod'] },
      { name: 'envoy', prefix: 'proxy', defaults: ['*'] },
      { name: 'user', prefix: '@usr.name', defaults: ['*'] },
      { name: 'free', defaults: ['a'] },
    ],
    { user: ['ann', 'bo'] },
  );

  it('expands $name to prefix:value and $name.value to the value', () => {
    expect(substitute('avg:cpu{$env} by {host}', values)).toBe('avg:cpu{env:prod} by {host}');
    expect(substitute('@env:$env.value', values)).toBe('@env:prod');
    expect(substitute('$free', values)).toBe('a');
  });

  it('expands "*" to a wildcard and keeps longer names apart', () => {
    expect(substitute('{$envoy,$env}', values)).toBe('{*,env:prod}');
    expect(tidyMetricQuery('avg:cpu{*,env:prod} by {host}')).toBe('avg:cpu{env:prod} by {host}');
    expect(tidyMetricQuery('avg:cpu{*,*}')).toBe('avg:cpu{*}');
  });

  it('binds $name.value inside a longer token', () => {
    expect(substitute('{container_name:web-$env.value-1}', values)).toBe(
      '{container_name:web-prod-1}',
    );
    expect(substitute('$envx stays', values)).toBe('$envx stays');
  });

  it('turns several values into an OR group', () => {
    expect(substitute('service:web $user', values)).toBe(
      'service:web (@usr.name:ann OR @usr.name:bo)',
    );
    expect(substitute('@usr.name:$user.value', values)).toBe('(@usr.name:ann OR @usr.name:bo)');
    expect(substitute('a -@who:$user.value b', values)).toBe('a -(@who:ann OR @who:bo) b');
    expect(substitute('avg:cpu{name:web-$user.value-1,role:x}', values)).toBe(
      'avg:cpu{(name:web-ann-1 OR name:web-bo-1),role:x}',
    );
  });

  it('lets the request override the default', () => {
    expect(
      variableValues([{ name: 'env', prefix: 'env', defaults: ['prod'] }], { env: ['dev'] })[0]!
        .values,
    ).toEqual(['dev']);
    expect(
      variableValues([{ name: 'env', prefix: 'env', defaults: ['prod'] }], { env: [] })[0]!.values,
    ).toEqual(['prod']);
  });
});

describe('markers, palettes and swatches', () => {
  it.each([
    ['y = 500', { value: 500 }],
    ['100 < y < 200', { value: 100, to: 200 }],
    ['0 <= y <= 1.5', { value: 0, to: 1.5 }],
    ['y > 90', { value: 90 }],
    ['y = 400,000', { value: 400000 }],
    ['nonsense', undefined],
  ])('parses %s', (text, expected) => {
    expect(parseMarkerValue(text)).toEqual(expected);
  });

  it('maps Datadog palettes', () => {
    expect(palette('dog_classic')).toBe('categorical');
    expect(palette('datadog16')).toBe('categorical');
    expect(palette('cool')).toBe('cool');
    expect(palette('warm')).toBe('warm');
    expect(palette('purple')).toBe('purple');
    expect(palette('orange')).toBe('orange');
    expect(palette('gray')).toBe('gray');
    expect(palette('green')).toBe('green');
    expect(palette('blue')).toBe('blue');
    expect(palette('red')).toBe('red');
    expect(palette('semantic')).toBe('semantic');
    expect(palette('hostmap_blues')).toBe('blue');
    expect(palette('unknown_one', 'green')).toBe('green');
  });

  it('maps background colors to swatches', () => {
    expect(swatch('vivid_blue')).toEqual({ hue: 'blue', vivid: true });
    expect(swatch('purple')).toEqual({ hue: 'purple', vivid: false });
    expect(swatch('white')).toBeUndefined();
    expect(swatch('transparent')).toBeUndefined();
    expect(swatch('none')).toBeUndefined();
  });

  it('turns font sizes into relative sizes', () => {
    expect(relativeSize('14')).toBe(1);
    expect(relativeSize('16')).toBe(1);
    expect(relativeSize('24')).toBe(1.6);
    expect(relativeSize('auto')).toBe(1);
  });

  it('labels fields', () => {
    expect(fieldLabel('@http.status_code')).toBe('Status code');
    expect(fieldLabel('@usr.name')).toBe('User name');
    expect(fieldLabel('service')).toBe('Service');
  });
});

describe('tones', () => {
  const formats = [
    { comparator: '>=', value: 90, palette: 'white_on_red' },
    { comparator: '>', value: 50, palette: 'white_on_yellow' },
    { comparator: '<=', value: 50, palette: 'green_on_white' },
  ];

  it('uses the first matching format', () => {
    expect(toneFor(95, formats).tone).toEqual({ level: 'critical', emphasis: 'fill' });
    expect(toneFor(60, formats).tone).toEqual({ level: 'warning', emphasis: 'fill' });
    expect(toneFor(10, formats).tone).toEqual({ level: 'good', emphasis: 'text' });
    expect(toneFor(null, formats)).toEqual({});
  });

  it('maps text palettes to text tones', () => {
    expect(toneFor(1, [{ comparator: '>', value: 0, palette: 'red_on_white' }]).tone).toEqual({
      level: 'critical',
      emphasis: 'text',
    });
    expect(toneFor(1, [{ comparator: '>', value: 0, palette: 'yellow_on_white' }]).tone).toEqual({
      level: 'warning',
      emphasis: 'text',
    });
    expect(toneFor(1, [{ comparator: '>', value: 0, palette: 'white_on_green' }]).tone).toEqual({
      level: 'good',
      emphasis: 'fill',
    });
  });

  it('takes replacement text from a custom format and ignores its color', () => {
    expect(
      toneFor(1, [{ comparator: '>', value: 0, palette: 'custom_text', custom_text: 'Down' }]),
    ).toEqual({ text: 'Down' });
    expect(
      toneFor(1, [{ comparator: '>', value: 0, palette: 'custom_bg', custom_bg_color: '#ff0000' }]),
    ).toEqual({});
  });
});

describe('units', () => {
  it('builds a unit from a response pair', () => {
    expect(
      unitFromPair([
        { family: 'bytes', name: 'byte', short_name: 'B', scale_factor: 1 },
        { family: 'time', name: 'second', short_name: 's', scale_factor: 1 },
      ]),
    ).toEqual({
      name: 'byte',
      short: 'B',
      family: 'bytes',
      scaleFactor: 1,
      per: { name: 'second', short: 's' },
    });
    expect(unitFromPair(null)).toBeUndefined();
  });

  it('builds a unit from number_format', () => {
    expect(unitFromNumberFormat({ unit: { type: 'canonical_unit', unit_name: 'dollar' } })).toEqual(
      {
        name: 'dollar',
        short: '$',
        family: 'money',
        scaleFactor: 1,
      },
    );
    expect(unitFromNumberFormat({ unit: { type: 'custom_unit_label', label: '%' } })?.name).toBe(
      'percent',
    );
    expect(unitFromNumberFormat({ unit: { type: 'custom_unit_label', label: 'parcels' } })).toEqual(
      {
        name: 'parcels',
        short: 'parcels',
      },
    );
  });

  it('knows common units well enough to format them', () => {
    expect(formatValue(1500, unitFromName('millisecond')).text).toBe('1.5 s');
    expect(formatValue(2048, unitFromName('byte')).text).toBe('2 KiB');
    expect(formatValue(42, unitFromName('percent')).text).toBe('42%');
    expect(formatValue(12340, unitFromName('dollar')).text).toBe('$12.3K');
    expect(formatValue(3, unitFromName('hour')).text).toBe('3 h');
    expect(formatValue(12, unitFromName('request', 'second')).text).toBe('12 req/s');
  });
});

describe('windows and intervals', () => {
  it('uses a pinned span over the board timeframe', () => {
    expect(windowFor({ live_span: '4h' }, '1w', 1_000_000_000)).toEqual({
      from: 1_000_000_000 - 4 * HOUR,
      to: 1_000_000_000,
    });
    expect(windowFor(undefined, '1h', 1_000_000_000)).toEqual({
      from: 1_000_000_000 - HOUR,
      to: 1_000_000_000,
    });
  });

  it.each([
    ['15m', 15 * MIN],
    ['1h', HOUR],
    ['4h', 4 * HOUR],
    ['1d', DAY],
    ['2d', 2 * DAY],
    ['1w', 7 * DAY],
    ['1mo', 30 * DAY],
    ['3mo', 90 * DAY],
  ])('gives %s a round interval with 60-150 points and 30-60 bars', (_label, span) => {
    const range = { from: 0, to: span };
    const line = span / intervalFor(range, 'line');
    const bars = span / intervalFor(range, 'bars');
    expect(line).toBeGreaterThanOrEqual(60);
    expect(line).toBeLessThanOrEqual(150);
    expect(bars).toBeGreaterThanOrEqual(30);
    expect(bars).toBeLessThanOrEqual(60);
  });

  it('refreshes short windows more often', () => {
    expect(refreshFor({ from: 0, to: HOUR })).toBe(30_000);
    expect(refreshFor({ from: 0, to: 4 * HOUR })).toBe(60_000);
    expect(refreshFor({ from: 0, to: 2 * DAY })).toBe(120_000);
    expect(refreshFor({ from: 0, to: 7 * DAY })).toBe(300_000);
  });
});

describe('query helpers', () => {
  it('orders tags by the group-by order', () => {
    const order = groupOrder([{ group_by: [{ facet: '@tenant' }, { facet: '@staff' }] }]);
    expect(orderTags(['@staff:false', '@tenant:acme'], order)).toEqual([
      '@tenant:acme',
      '@staff:false',
    ]);
    expect(groupOrder([{ query: 'avg:a{*} by {host,zone}' }])).toEqual(['host', 'zone']);
  });

  it('reduces points like Datadog aggregators', () => {
    const points: [number, number | null][] = [
      [1, 2],
      [2, null],
      [3, 6],
    ];
    expect(reduce(points, 'avg')).toBe(4);
    expect(reduce(points, 'sum')).toBe(8);
    expect(reduce(points, 'min')).toBe(2);
    expect(reduce(points, 'max')).toBe(6);
    expect(reduce(points, 'last')).toBe(6);
    expect(reduce([], 'avg')).toBeNull();
  });

  it('reads monitor queries, top() reducers and host map scopes', () => {
    expect(parseMonitorQuery('max(last_15m):avg:queue.depth{env:prod} by {depot} >= 1e3')).toEqual({
      q: 'avg:queue.depth{env:prod} by {depot}',
      aggregator: 'max',
      evaluationMs: 15 * MIN,
    });
    expect(
      parseMonitorQuery('logs("x").index("*").rollup("count").last("5m") > 1'),
    ).toBeUndefined();
    expect(topReducer("top(avg:a{*} by {host}, 10, 'mean', 'desc')")).toBe('avg');
    expect(topReducer('avg:a{*}')).toBeUndefined();
    expect(scopeHostQuery('avg:a{*} by {host}', ['env:prod'], [])).toBe(
      'avg:a{env:prod} by {host}',
    );
    expect(scopeHostQuery('avg:a{role:db}', [], ['zone'])).toBe('avg:a{role:db} by {host,zone}');
  });

  it('translates every legacy event query kind', () => {
    for (const [key, source] of <[string, string][]>[
      ['log_query', 'logs'],
      ['rum_query', 'rum'],
      ['apm_query', 'spans'],
      ['event_query', 'events'],
      ['security_query', 'security_signals'],
      ['network_query', 'network'],
    ]) {
      const shape = requestShape({
        [key]: {
          index: '*',
          search: { query: 'a' },
          compute: { aggregation: 'cardinality', facet: '@usr.id' },
        },
      });
      expect(shape).toEqual({
        kind: 'formula',
        queries: [
          {
            data_source: source,
            name: 'q',
            indexes: ['*'],
            search: { query: 'a' },
            compute: { aggregation: 'cardinality', metric: '@usr.id' },
            group_by: [],
          },
        ],
        formulas: [{ formula: 'q' }],
      });
    }
    expect(() => requestShape({ apm_stats_query: {} })).toThrow(
      'APM statistics queries cannot be read through the Datadog API.',
    );
  });

  it('cuts long reasons at a word', () => {
    expect(shortReason('one two three.')).toBe('one two three');
    expect(shortReason('word '.repeat(50), 20)).toBe('word word word word…');
  });

  it('translates the retired event stream syntax', () => {
    expect(legacyEventQuery('sources:nagios priority:all tags:deploy')).toBe(
      'source:nagios tags:deploy',
    );
  });
});

describe('bucket width of sparse series', () => {
  it('takes the smallest step, so left-out empty buckets do not widen it', async () => {
    const { bucketStep } = await import('../../src/server/board/parse');
    const HOUR = 3_600_000;
    // RUM counts in 4-hour buckets, with most buckets empty and left out.
    const times = [0, 4, 44, 92, 260, 264, 268].map((h) => h * HOUR);
    expect(bucketStep(times)).toBe(4 * HOUR);
    expect(bucketStep([0])).toBeUndefined();
    expect(bucketStep([0, 500, 60_000])).toBe(59_500);
  });
});
