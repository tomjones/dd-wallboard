/**
 * Gallery fixtures for the chart widgets. Every name, service and number here
 * is invented: Larkspur is a fictional parcel-delivery company.
 */
import type {
  AxisSpec,
  ChangeData,
  Marker,
  Palette,
  RankedData,
  Series,
  TableData,
  Tone,
  Unit,
  ValueData,
  WidgetOf,
  WidgetType,
} from '../../../shared/model';
import type { GalleryItem } from '../types';

// ---------------------------------------------------------------- data helpers

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A fixed "now" so screenshots repeat: 30 Nov 2026, 15:00 UTC. */
const NOW = Date.UTC(2026, 10, 30, 15, 0, 0);

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface WaveOptions {
  base: number;
  /** Size of the slow swell. */
  amp?: number;
  /** Size of the point-to-point jitter. */
  noise?: number;
  /** Swell period in points. */
  period?: number;
  /** Change per point. */
  drift?: number;
  min?: number;
  max?: number;
  seed: number;
  /** Point indexes with a spike, and its height. */
  spikes?: [number, number][];
  integer?: boolean;
}

function wave(n: number, o: WaveOptions): number[] {
  const r = rng(o.seed);
  const phase = r() * Math.PI * 2;
  const out: number[] = [];
  let walk = 0;
  for (let i = 0; i < n; i += 1) {
    walk = walk * 0.85 + (r() - 0.5) * (o.noise ?? 0);
    let v =
      o.base +
      (o.amp ?? 0) * Math.sin(phase + (i / (o.period ?? n)) * Math.PI * 2) +
      walk +
      (o.drift ?? 0) * i;
    for (const [at, height] of o.spikes ?? []) {
      const d = Math.abs(i - at);
      if (d < 4) v += height * (1 - d / 4);
    }
    if (o.min !== undefined) v = Math.max(o.min, v);
    if (o.max !== undefined) v = Math.min(o.max, v);
    out.push(o.integer ? Math.round(v) : Number(v.toFixed(3)));
  }
  return out;
}

function timeline(span: number, step: number): number[] {
  const count = Math.round(span / step);
  return Array.from({ length: count + 1 }, (_, i) => NOW - span + i * step);
}

function pts(times: number[], values: (number | null)[]): [number, number | null][] {
  return times.map((t, i) => [t, values[i] ?? null]);
}

const ms: Unit = { name: 'millisecond', short: 'ms', family: 'time', scaleFactor: 0.001 };
const pct: Unit = { name: 'percent', short: '%', family: 'percentage' };
const bytes: Unit = { name: 'byte', short: 'B', family: 'bytes', scaleFactor: 1 };
const reqPerSec: Unit = {
  name: 'request',
  short: 'req',
  family: 'general',
  per: { name: 'second', short: 's' },
};
const usd: Unit = { name: 'dollar', short: '$', family: 'money' };
const parcels: Unit = { name: 'parcel', short: 'parcels', family: 'general' };

function s(
  key: string,
  label: string,
  points: [number, number | null][],
  o: Partial<Omit<Series, 'key' | 'label' | 'points'>> = {},
): Series {
  return {
    key,
    label,
    points,
    display: o.display ?? 'line',
    palette: o.palette ?? 'categorical',
    group: o.group ?? 0,
    lineStyle: o.lineStyle ?? 'solid',
    lineWidth: o.lineWidth ?? 'normal',
    unit: o.unit,
  };
}

// ---------------------------------------------------------------- widget helpers

let ids = 0;

function widget<T extends WidgetType>(
  type: T,
  sourceType: string,
  title: string | undefined,
  spec: WidgetOf<T>['spec'],
  cols: number,
  rows: number,
): WidgetOf<T> {
  ids += 1;
  return {
    id: `chart-${ids}`,
    type,
    sourceType,
    title,
    rect: { x: 0, y: 0, w: cols, h: rows },
    needsData: true,
    spec,
  } as unknown as WidgetOf<T>;
}

const linearAxis: AxisSpec = { scale: 'linear', includeZero: true };

function tsItem(
  name: string,
  title: string,
  series: Series[],
  cols: number,
  rows: number,
  extra: {
    yAxis?: Partial<AxisSpec>;
    markers?: Marker[];
    showLegend?: boolean;
    interval?: number;
  } = {},
): GalleryItem {
  return {
    name,
    widget: widget(
      'timeseries',
      'timeseries',
      title,
      {
        showLegend: extra.showLegend ?? true,
        yAxis: { ...linearAxis, ...extra.yAxis },
        markers: extra.markers ?? [],
      },
      cols,
      rows,
    ),
    data: { kind: 'timeseries', series, interval: extra.interval },
    cols,
    rows,
  };
}

function valueItem(
  name: string,
  title: string | undefined,
  data: Omit<ValueData, 'kind'>,
  cols: number,
  rows: number,
  spec: Partial<WidgetOf<'value'>['spec']> = {},
): GalleryItem {
  return {
    name,
    widget: widget(
      'value',
      'query_value',
      title,
      { autoscale: true, align: 'center', trend: 'none', ...spec },
      cols,
      rows,
    ),
    data: { kind: 'value', ...data },
    cols,
    rows,
  };
}

function rankedItem(
  type: 'toplist' | 'pie' | 'treemap',
  name: string,
  title: string,
  data: Omit<RankedData, 'kind'>,
  cols: number,
  rows: number,
  palette: Palette = 'categorical',
): GalleryItem {
  const sourceType = type === 'toplist' ? 'toplist' : type === 'pie' ? 'sunburst' : 'treemap';
  const spec =
    type === 'pie' ? { showLegend: true, palette } : ({ palette } as WidgetOf<typeof type>['spec']);
  return {
    name,
    widget: widget(type, sourceType, title, spec as never, cols, rows),
    data: { kind: 'ranked', ...data },
    cols,
    rows,
  };
}

// ---------------------------------------------------------------- shared data

const hour = timeline(HOUR, MIN);
const fourHours = timeline(4 * HOUR, 2 * MIN);
const quarter = timeline(15 * MIN, 20_000);
const week = timeline(7 * DAY, 2 * HOUR);
const day = timeline(DAY, 10 * MIN);

const services = [
  'route-planner',
  'label-printer',
  'tracking-api',
  'driver-app-gateway',
  'depot-sync',
  'customer-notify',
  'address-lookup',
  'billing',
  'returns-portal',
  'manifest-builder',
  'proof-of-delivery',
  'customs-docs',
];
const regions = ['eu-west', 'eu-central', 'us-east', 'us-west', 'ap-south', 'ap-east'];
const depots = [
  'Harbour Road',
  'Millbrook',
  'Northgate',
  'Fenwick Park',
  'Elm Cross',
  'Saltmarsh',
  'Queensway',
  'Ashby Vale',
  'Kilnfield',
  'Orchard Quay',
  'Westerleigh',
  'Brackenhurst',
  'Lowfold',
  'Stonebridge',
  'Thornbury',
  'Wrenfield',
  'Coldharbour',
  'Pinewood',
  'Larkhill',
  'Redcastle',
  'Moorside',
  'Southwick',
  'Hollins',
  'Greyfriars',
  'Ivybridge',
];

// ---------------------------------------------------------------- timeseries

const latency = wave(hour.length, {
  base: 186,
  amp: 24,
  noise: 30,
  seed: 3,
  min: 90,
  spikes: [[41, 160]],
});

const timeseries: GalleryItem[] = [
  tsItem(
    'timeseries, one line with a dashed threshold',
    'Tracking API p95 latency',
    [s('q0|p95', 'p95 latency', pts(hour, latency), { unit: ms })],
    4,
    2,
    {
      markers: [{ value: 320, label: 'Target 320 ms', level: 'warning', dashed: true }],
    },
  ),
  tsItem(
    'timeseries, one area, small tile',
    'Scans per second',
    [
      s(
        'q0',
        'scans',
        pts(quarter, wave(quarter.length, { base: 420, amp: 40, noise: 50, seed: 5, min: 0 })),
        {
          display: 'area',
          unit: reqPerSec,
        },
      ),
    ],
    3,
    1,
  ),
  tsItem(
    'timeseries, three lines with end labels',
    'CPU by service',
    ['route-planner', 'tracking-api', 'depot-sync'].map((name, i) =>
      s(
        `q0|service:${name}`,
        name,
        pts(
          hour,
          wave(hour.length, {
            base: [62, 38, 18][i]!,
            amp: 8,
            noise: 6,
            seed: 10 + i,
            min: 0,
            max: 100,
          }),
        ),
        {
          unit: pct,
        },
      ),
    ),
    6,
    2,
  ),
  tsItem(
    'timeseries, stacked bars, semantic palette',
    'Responses by status',
    [
      s(
        'q0|status:2xx',
        '2xx',
        pts(
          hour,
          wave(hour.length, { base: 1800, amp: 300, noise: 220, seed: 20, min: 0, integer: true }),
        ),
        {
          display: 'bars',
          palette: 'semantic',
        },
      ),
      s(
        'q0|status:4xx',
        '4xx',
        pts(
          hour,
          wave(hour.length, { base: 140, amp: 40, noise: 60, seed: 21, min: 0, integer: true }),
        ),
        {
          display: 'bars',
          palette: 'semantic',
        },
      ),
      s(
        'q0|status:5xx',
        '5xx',
        pts(
          hour,
          wave(hour.length, {
            base: 18,
            noise: 20,
            seed: 22,
            min: 0,
            integer: true,
            spikes: [[44, 420]],
          }),
        ),
        {
          display: 'bars',
          palette: 'semantic',
        },
      ),
    ],
    6,
    3,
    { interval: MIN },
  ),
  tsItem(
    'timeseries, six series on a wide tile, legend to the right',
    'Parcels scanned by region',
    regions.map((r, i) =>
      s(
        `q0|region:${r}`,
        r,
        pts(
          fourHours,
          wave(fourHours.length, {
            base: 900 - i * 120,
            amp: 160,
            noise: 80,
            period: 70,
            seed: 30 + i,
            min: 0,
          }),
        ),
      ),
    ),
    8,
    3,
  ),
  tsItem(
    'timeseries, twelve series, overflow color and capped legend',
    'Memory by service',
    services.map((name, i) =>
      s(
        `q0|service:${name}`,
        name,
        pts(
          hour,
          wave(hour.length, {
            base: 2.2e9 - i * 1.4e8,
            amp: 1.5e8,
            noise: 6e7,
            seed: 40 + i,
            min: 0,
          }),
        ),
        {
          unit: bytes,
        },
      ),
    ),
    4,
    3,
  ),
  tsItem(
    'timeseries, bars with a line on one axis',
    'Deliveries per hour and plan',
    [
      s(
        'q0|depot:a',
        'Harbour Road',
        pts(
          day,
          wave(day.length, {
            base: 140,
            amp: 90,
            period: 144,
            noise: 20,
            seed: 50,
            min: 0,
            integer: true,
          }),
        ),
        {
          display: 'bars',
        },
      ),
      s(
        'q0|depot:b',
        'Millbrook',
        pts(
          day,
          wave(day.length, {
            base: 100,
            amp: 70,
            period: 144,
            noise: 18,
            seed: 51,
            min: 0,
            integer: true,
          }),
        ),
        {
          display: 'bars',
        },
      ),
      s(
        'q1|plan',
        'Plan',
        pts(
          day,
          wave(day.length, { base: 250, amp: 150, period: 144, noise: 0, seed: 50, min: 0 }),
        ),
        {
          display: 'line',
          lineStyle: 'dashed',
          group: 1,
          palette: 'gray',
        },
      ),
    ],
    6,
    2,
    { interval: 10 * MIN },
  ),
  tsItem(
    'timeseries, gaps where an agent stopped reporting',
    'Depot scanner heartbeat',
    [
      s(
        'q0',
        'heartbeats',
        pts(
          hour,
          wave(hour.length, { base: 58, noise: 4, seed: 60, min: 0 }).map((v, i) =>
            (i > 14 && i < 22) || (i > 36 && i < 50 && i !== 43) ? null : v,
          ),
        ),
      ),
    ],
    4,
    2,
  ),
  tsItem(
    'timeseries, log scale',
    'Label queue depth',
    [
      s(
        'q0|queue:print',
        'print',
        pts(
          hour,
          wave(hour.length, { base: 40, noise: 30, seed: 70, min: 2, spikes: [[30, 9000]] }),
        ),
      ),
      s(
        'q0|queue:reprint',
        'reprint',
        pts(hour, wave(hour.length, { base: 6, noise: 4, seed: 71, min: 1 })),
      ),
    ],
    4,
    2,
    { yAxis: { scale: 'log', includeZero: false } },
  ),
  tsItem(
    'timeseries, bars above and below zero',
    'Net parcels held at depot',
    [
      s(
        'q0',
        'net change',
        pts(
          hour.slice(0, 31),
          wave(31, { base: 0, amp: 120, period: 18, noise: 60, seed: 80, integer: true }),
        ),
        {
          display: 'bars',
        },
      ),
    ],
    4,
    2,
    { interval: MIN },
  ),
  tsItem(
    'timeseries, band marker, thick and dashed lines, fixed max',
    'Disk used on depot servers',
    [
      s(
        'q0|used',
        'Used',
        pts(
          fourHours,
          wave(fourHours.length, { base: 71, drift: 0.12, noise: 1.5, seed: 90, max: 100 }),
        ),
        {
          unit: pct,
          lineWidth: 'thick',
          display: 'area',
        },
      ),
      s(
        'q1|reserved',
        'Reserved',
        pts(
          fourHours,
          fourHours.map(() => 80),
        ),
        {
          unit: pct,
          lineStyle: 'dashed',
          lineWidth: 'thin',
          group: 1,
        },
      ),
    ],
    6,
    2,
    {
      yAxis: { max: 100 },
      markers: [{ value: 90, to: 100, label: 'Critical', level: 'critical', dashed: false }],
    },
  ),
  tsItem('timeseries, no data in the window', 'Customs holds', [], 4, 2),
  tsItem(
    'timeseries, one week of stacked bars, blue palette, full width',
    'Returns opened by channel',
    ['Web', 'Driver app', 'Phone'].map((label, i) =>
      s(
        `q0|channel:${i}`,
        label,
        pts(
          week,
          wave(week.length, {
            base: [120, 60, 25][i]!,
            amp: [70, 30, 10][i]!,
            period: 12,
            noise: 14,
            seed: 100 + i,
            min: 0,
            integer: true,
          }),
        ),
        {
          display: 'bars',
          palette: 'blue',
        },
      ),
    ),
    12,
    2,
    { interval: 2 * HOUR },
  ),
  tsItem(
    'timeseries, fifteen minutes, small tile',
    'Courier check-ins',
    [
      s(
        'q0',
        'check-ins',
        pts(
          quarter,
          wave(quarter.length, { base: 32, noise: 8, seed: 110, min: 0, integer: true }),
        ),
      ),
    ],
    3,
    2,
  ),
  tsItem(
    'timeseries, two lines whose ends collide',
    'Sort hall throughput',
    ['Hall A', 'Hall B'].map((label, i) =>
      s(
        `q0|hall:${i}`,
        label,
        pts(
          hour,
          wave(hour.length, {
            base: 300 + i * 4,
            amp: 30,
            noise: 10,
            seed: 120 + i,
            drift: i ? 0.05 : -0.05,
          }),
        ),
      ),
    ),
    4,
    2,
  ),
  tsItem(
    'timeseries, stacked areas of one request, marker near the latest point',
    'Parcels waiting by depot',
    ['Harbour Road', 'Millbrook', 'Eastgate'].map((label, i) =>
      s(
        `q0|depot:${i}`,
        label,
        pts(
          hour,
          wave(hour.length, { base: 140 - i * 35, amp: 25, noise: 8, seed: 140 + i, min: 0 }),
        ),
        { display: 'area', unit: parcels },
      ),
    ),
    6,
    2,
    { markers: [{ value: 300, label: 'Warning at 300 parcels', level: 'warning', dashed: true }] },
  ),
];

// ---------------------------------------------------------------- value

const trend = (seed: number, base: number, noise: number) =>
  pts(hour, wave(hour.length, { base, amp: base * 0.08, noise, seed, min: 0 }));

const tone = (level: Tone['level'], emphasis: Tone['emphasis']): Tone => ({ level, emphasis });

const values: GalleryItem[] = [
  valueItem(
    'value, critical fill, one row: title and figure on one line',
    'Failed label prints',
    { value: 27, unit: { name: 'run', short: 'runs' }, tone: tone('critical', 'fill') },
    3,
    1,
  ),
  valueItem(
    'value, good fill, one row, long title',
    'Restore point age, hours',
    { value: 0.1, tone: tone('good', 'fill') },
    2,
    1,
  ),
  valueItem(
    'value, small tile, two decimals',
    'Tracking uptime',
    { value: 99.982, unit: pct },
    2,
    1,
    { precision: 2 },
  ),
  valueItem(
    'value, line trend',
    'p95 latency',
    { value: 182.4, unit: ms, trend: trend(200, 182, 12) },
    3,
    2,
    { trend: 'line' },
  ),
  valueItem(
    'value, critical fill with area trend',
    'Failed label prints',
    { value: 1284, tone: tone('critical', 'fill'), trend: trend(201, 900, 140) },
    3,
    2,
    { trend: 'area' },
  ),
  valueItem(
    'value, warning as text',
    'Parcels awaiting sort',
    { value: 7420, tone: tone('warning', 'text') },
    2,
    2,
  ),
  valueItem(
    'value, money with bar trend',
    'Revenue today',
    {
      value: 48210.5,
      unit: usd,
      trend: pts(
        day.slice(-24),
        wave(24, { base: 2000, amp: 600, period: 24, noise: 300, seed: 202, min: 0 }),
      ),
    },
    3,
    2,
    { trend: 'bars' },
  ),
  valueItem('value, custom unit', 'Dispatch rate', { value: 312 }, 2, 1, {
    customUnit: 'parcels/min',
    autoscale: false,
  }),
  valueItem(
    'value, text from a conditional format, good fill',
    'Network',
    { value: 1, text: 'Healthy', tone: tone('good', 'fill') },
    2,
    1,
  ),
  valueItem('value, no value', 'Lockers offline', { value: null }, 2, 1),
  valueItem(
    'value, long figure without autoscale',
    'Bytes archived',
    { value: 1234567890, unit: bytes },
    3,
    1,
    { autoscale: false },
  ),
  valueItem(
    'value, wide tile, left aligned',
    'Manifest store',
    { value: 5.18e9, unit: bytes },
    6,
    1,
    { align: 'left' },
  ),
  valueItem(
    'value, large tile with line trend',
    'Vans on the road',
    { value: 1873, trend: trend(203, 1800, 60) },
    4,
    3,
    { trend: 'line', customUnit: 'vans' },
  ),
  valueItem(
    'value, right aligned, info text',
    'Open returns',
    { value: 64, tone: tone('info', 'text') },
    2,
    2,
    { align: 'right' },
  ),
  valueItem(
    'value, warning fill, untitled',
    undefined,
    { value: 87.5, unit: pct, tone: tone('warning', 'fill') },
    2,
    2,
  ),
  valueItem('value, negative', 'Net depot balance', { value: -342 }, 2, 1),
];

// ---------------------------------------------------------------- toplist

const ranked = (labels: string[], seed: number, base: number, spread: number) => {
  const r = rng(seed);
  return labels
    .map((label, i) => ({
      key: `k:${label}`,
      label,
      value: Math.round(base * Math.pow(spread, i) * (0.85 + r() * 0.3)),
    }))
    .sort((a, b) => b.value - a.value);
};

const toplists: GalleryItem[] = [
  rankedItem(
    'toplist',
    'toplist, five rows',
    'Busiest depots',
    { rows: ranked(depots.slice(0, 5), 300, 4200, 0.78), unit: parcels },
    3,
    2,
  ),
  rankedItem(
    'toplist',
    'toplist, 25 rows that do not fit',
    'Late deliveries by depot',
    { rows: ranked(depots, 301, 180, 0.9) },
    3,
    3,
  ),
  rankedItem(
    'toplist',
    'toplist, rows with states',
    'Error rate by service',
    {
      unit: pct,
      rows: [
        { key: 'a', label: 'label-printer', value: 12.4, tone: tone('critical', 'text') },
        { key: 'b', label: 'customs-docs', value: 6.1, tone: tone('warning', 'text') },
        { key: 'c', label: 'billing', value: 1.2 },
        { key: 'd', label: 'route-planner', value: 0.4 },
        { key: 'e', label: 'tracking-api', value: 0.08 },
      ],
    },
    4,
    2,
  ),
  rankedItem(
    'toplist',
    'toplist, wide tile, one line per row',
    'Slowest endpoints',
    {
      rows: ranked(
        services.slice(0, 8).map((x) => `GET /v2/${x}`),
        302,
        840,
        0.84,
      ),
      unit: ms,
    },
    8,
    2,
  ),
  rankedItem(
    'toplist',
    'toplist, values above and below zero',
    'Stock change by depot',
    {
      rows: [
        { key: 'a', label: 'Northgate', value: 420 },
        { key: 'b', label: 'Elm Cross', value: 210 },
        { key: 'c', label: 'Saltmarsh', value: 35 },
        { key: 'd', label: 'Queensway', value: -120 },
        { key: 'e', label: 'Kilnfield', value: -380 },
      ],
    },
    3,
    2,
  ),
  rankedItem(
    'toplist',
    'toplist, long labels, green palette',
    'Top customers by parcels',
    {
      rows: [
        { key: 'a', label: 'Brightwater Home & Garden Supplies Ltd', value: 18240 },
        { key: 'b', label: 'Copperleaf Outdoor Equipment International', value: 12110 },
        { key: 'c', label: 'Little Fern', value: 9420 },
      ],
    },
    3,
    2,
    'green',
  ),
  rankedItem('toplist', 'toplist, empty', 'Damaged parcels', { rows: [] }, 3, 1),
];

// ---------------------------------------------------------------- table

const svcTable: TableData = {
  kind: 'table',
  columns: [
    { key: 'service', label: 'Service', type: 'text' },
    { key: 'rps', label: 'Requests', type: 'number', unit: reqPerSec },
    { key: 'p95', label: 'p95 latency', type: 'number', unit: ms },
    { key: 'err', label: 'Error rate', type: 'number', unit: pct, precision: 2 },
    { key: 'owner', label: 'Owner', type: 'text' },
  ],
  rows: services.map((name, i) => {
    const r = rng(400 + i);
    const err = i === 1 ? 7.82 : i === 5 ? 2.41 : r() * 0.6;
    return {
      key: name,
      cells: [
        { value: name },
        { value: Math.round(2400 * Math.pow(0.72, i) * (0.8 + r() * 0.4)) },
        { value: Math.round(80 + r() * 300 + (i === 1 ? 900 : 0)) },
        {
          value: err,
          tone: err > 5 ? tone('critical', 'fill') : err > 2 ? tone('warning', 'fill') : undefined,
        },
        { value: ['Routing', 'Labels', 'Tracking', 'Mobile', 'Depots', 'Messaging'][i % 6]! },
      ],
    };
  }),
};

const tables: GalleryItem[] = [
  {
    name: 'table, five columns with filled cells',
    widget: widget('table', 'query_table', 'Service health', {}, 7, 3),
    data: svcTable,
    cols: 7,
    rows: 3,
  },
  {
    name: 'table, rows that do not fit',
    widget: widget('table', 'query_table', 'Service health', {}, 5, 2),
    data: svcTable,
    cols: 5,
    rows: 2,
  },
  {
    name: 'table, narrow, columns dropped',
    widget: widget('table', 'query_table', 'Service health', {}, 3, 2),
    data: svcTable,
    cols: 3,
    rows: 2,
  },
  {
    name: 'table, text tones and gaps',
    widget: widget('table', 'query_table', 'Depot queues', {}, 4, 2),
    data: {
      kind: 'table',
      columns: [
        { key: 'depot', label: 'Depot', type: 'text' },
        { key: 'waiting', label: 'Waiting', type: 'number' },
        {
          key: 'oldest',
          label: 'Oldest',
          type: 'number',
          unit: { name: 'minute', short: 'min', family: 'time', scaleFactor: 60 },
        },
      ],
      rows: depots.slice(0, 4).map((d, i) => ({
        key: d,
        cells: [
          { value: d },
          {
            value: [1240, 310, 95, null][i]!,
            tone: i === 0 ? tone('critical', 'text') : undefined,
          },
          { value: [94, 32, 12, 4][i]!, tone: i === 0 ? tone('warning', 'text') : undefined },
        ],
      })),
    },
    cols: 4,
    rows: 2,
  },
  {
    name: 'table, empty',
    widget: widget('table', 'query_table', 'Held at customs', {}, 4, 1),
    data: { kind: 'table', columns: [{ key: 'a', label: 'Parcel', type: 'text' }], rows: [] },
    cols: 4,
    rows: 1,
  },
];

// ---------------------------------------------------------------- change

function changeItem(
  name: string,
  title: string,
  data: Omit<ChangeData, 'kind'>,
  cols: number,
  rows: number,
  spec: Partial<WidgetOf<'change'>['spec']> = {},
): GalleryItem {
  return {
    name,
    widget: widget(
      'change',
      'change',
      title,
      { compareLabel: 'an hour before', increaseGood: true, showAbsolute: true, ...spec },
      cols,
      rows,
    ),
    data: { kind: 'change', ...data },
    cols,
    rows,
  };
}

const changes: GalleryItem[] = [
  changeItem(
    'change, one row',
    'Parcels delivered',
    { rows: [{ key: 'a', label: 'delivered', value: 18420, previous: 16210 }] },
    3,
    2,
  ),
  changeItem(
    'change, several rows, rise is good',
    'Deliveries by region',
    {
      rows: regions.map((r, i) => ({
        key: r,
        label: r,
        value: [4210, 3880, 2950, 1720, 990, 610][i]!,
        previous: [3900, 4010, 2950, 1500, 1200, 580][i]!,
      })),
    },
    4,
    3,
  ),
  changeItem(
    'change, rise is bad, missing and flat rows',
    'Latency against yesterday',
    {
      unit: ms,
      rows: [
        { key: 'a', label: 'tracking-api', value: 212, previous: 180 },
        { key: 'b', label: 'route-planner', value: 640, previous: 910 },
        { key: 'c', label: 'billing', value: 95, previous: 95 },
        { key: 'd', label: 'returns-portal', value: 120, previous: null },
      ],
    },
    4,
    2,
    { increaseGood: false, compareLabel: 'the day before', showAbsolute: false },
  ),
  changeItem(
    'change, one row in a small tile',
    'Failed scans',
    { rows: [{ key: 'a', label: 'failed', value: 38, previous: 52 }] },
    2,
    1,
    { increaseGood: false },
  ),
];

// ---------------------------------------------------------------- pie and treemap

const pies: GalleryItem[] = [
  rankedItem(
    'pie',
    'pie, four slices, legend to the right',
    'Parcels by size',
    {
      rows: [
        { key: 's', label: 'Small', value: 48200 },
        { key: 'm', label: 'Medium', value: 31100 },
        { key: 'l', label: 'Large', value: 12800 },
        { key: 'x', label: 'Oversize', value: 2100 },
      ],
    },
    4,
    2,
  ),
  rankedItem(
    'pie',
    'pie, fourteen slices folded into other',
    'Parcels by depot',
    { rows: ranked(depots.slice(0, 14), 500, 9000, 0.82) },
    5,
    3,
  ),
  rankedItem(
    'pie',
    'pie, tall tile, legend below',
    'Delivery outcome',
    {
      unit: pct,
      rows: [
        { key: 'ok', label: 'Delivered first time', value: 86.2 },
        { key: 'safe', label: 'Left in safe place', value: 7.4 },
        { key: 'nb', label: 'Neighbour', value: 4.1 },
        { key: 'fail', label: 'Failed attempt', value: 2.3 },
      ],
    },
    2,
    3,
  ),
];

const treemaps: GalleryItem[] = [
  rankedItem(
    'treemap',
    'treemap, twelve services, categorical palette shaded in blue',
    'Compute cost by service',
    { unit: usd, rows: ranked(services, 600, 4200, 0.8) },
    6,
    3,
  ),
  rankedItem(
    'treemap',
    'treemap, 25 depots, green palette',
    'Parcels by depot',
    { rows: ranked(depots, 601, 9000, 0.88) },
    4,
    3,
    'green',
  ),
];

// ---------------------------------------------------------------- heatmap and distribution

const hosts = Array.from({ length: 48 }, (_, i) => i);
const heatSeries = hosts.map((h) =>
  s(
    `q0|host:${h}`,
    `depot-edge-${h}`,
    pts(
      hour,
      wave(hour.length, {
        base: 120 + (h % 7) * 18,
        amp: 30,
        noise: 40,
        seed: 700 + h,
        min: 5,
        spikes: h % 9 === 0 ? [[38, 260]] : [],
      }),
    ),
    { unit: ms },
  ),
);

const heatmaps: GalleryItem[] = [
  {
    name: 'heatmap, 48 hosts over an hour',
    widget: widget(
      'heatmap',
      'heatmap',
      'Edge latency across hosts',
      { palette: 'blue', yAxis: { scale: 'linear', includeZero: true } },
      6,
      2,
    ),
    data: { kind: 'timeseries', series: heatSeries },
    cols: 6,
    rows: 2,
  },
  {
    name: 'heatmap, orange palette, small',
    widget: widget(
      'heatmap',
      'heatmap',
      'Sort time',
      { palette: 'orange', yAxis: { scale: 'linear', includeZero: false } },
      4,
      2,
    ),
    data: { kind: 'timeseries', series: heatSeries.slice(0, 24) },
    cols: 4,
    rows: 2,
  },
];

const distributions: GalleryItem[] = [
  {
    name: 'distribution, request latency',
    widget: widget(
      'distribution',
      'distribution',
      'Tracking API latency',
      { palette: 'blue' },
      4,
      2,
    ),
    data: { kind: 'timeseries', series: heatSeries },
    cols: 4,
    rows: 2,
  },
  {
    name: 'distribution, purple palette, small',
    widget: widget('distribution', 'distribution', 'Parcel weight', { palette: 'purple' }, 3, 2),
    data: {
      kind: 'timeseries',
      series: [
        s(
          'q0',
          'weight',
          pts(
            day,
            wave(day.length, { base: 2.4, amp: 1.2, period: 9, noise: 1.6, seed: 800, min: 0.1 }),
          ),
          {
            unit: { name: 'kilogram', short: 'kg', family: 'general' },
          },
        ),
      ],
    },
    cols: 3,
    rows: 2,
  },
];

export const chartFixtures: GalleryItem[] = [
  ...values,
  ...timeseries,
  ...toplists,
  ...tables,
  ...changes,
  ...pies,
  ...treemaps,
  ...heatmaps,
  ...distributions,
];
