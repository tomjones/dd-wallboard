/**
 * Gallery fixtures for the non-chart widgets. Every name, service, host and
 * number here is invented: Larkspur is a fictional parcel-delivery company.
 */
import type {
  CheckData,
  DataOf,
  GeoData,
  HostmapData,
  MonitorItem,
  MonitorState,
  MonitorsData,
  SloData,
  SloItem,
  StreamData,
  StreamLevel,
  StreamRow,
  Unit,
  WidgetOf,
  WidgetType,
} from '../../../shared/model';
import type { GalleryItem } from '../types';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Times are relative to page load, so "today" in the stream reads as today. */
const NOW = Date.now();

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

let ids = 0;
function widget<T extends WidgetType>(
  type: T,
  sourceType: string,
  title: string | undefined,
  spec: WidgetOf<T>['spec'],
  cols: number,
  rows: number,
  needsData = true,
): WidgetOf<T> {
  ids += 1;
  return {
    id: `other-${ids}`,
    type,
    sourceType,
    ...(title !== undefined ? { title } : {}),
    rect: { x: 0, y: 0, w: cols, h: rows },
    needsData,
    spec,
  } as unknown as WidgetOf<T>;
}

function item<T extends WidgetType>(
  name: string,
  type: T,
  sourceType: string,
  title: string | undefined,
  spec: WidgetOf<T>['spec'],
  data: DataOf<T>,
  cols: number,
  rows: number,
): GalleryItem {
  const needsData = !['note', 'text', 'image', 'unsupported'].includes(type);
  return {
    name,
    widget: widget(type, sourceType, title, spec, cols, rows, needsData),
    data: data as DataOf<WidgetType>,
    cols,
    rows,
  } as GalleryItem;
}

const none = undefined as never;

// ---------------------------------------------------------------- notes and text

type NoteSpec = WidgetOf<'note'>['spec'];
function note(
  name: string,
  spec: Partial<NoteSpec> & { markdown: string },
  cols: number,
  rows: number,
) {
  const full: NoteSpec = {
    size: 1,
    align: 'left',
    valign: 'top',
    padded: true,
    ...spec,
  };
  return item(name, 'note', 'note', undefined, full, none, cols, rows);
}

const DIAGRAM =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 160">
      <g fill="none" stroke="#7e899b" stroke-width="2">
        <rect x="8" y="50" width="110" height="60" rx="8"/>
        <rect x="185" y="50" width="110" height="60" rx="8"/>
        <rect x="362" y="50" width="110" height="60" rx="8"/>
        <path d="M118 80h60M295 80h60"/>
      </g>
      <g fill="#7e899b" font-family="sans-serif" font-size="17" text-anchor="middle">
        <text x="63" y="86">Scan in</text><text x="240" y="86">Sort</text><text x="417" y="86">Load van</text>
      </g>
    </svg>`,
  );

const notes: GalleryItem[] = [
  note(
    'note, label in a vivid color, drawn as a heading',
    {
      markdown: 'Deliveries',
      swatch: { hue: 'blue', vivid: true },
      size: 1.33,
      align: 'center',
      valign: 'center',
    },
    3,
    1,
  ),
  note(
    'note, heading label on the wall',
    { markdown: '## Depot network', size: 1.2, valign: 'bottom', padded: false },
    6,
    1,
  ),
  note(
    'note, long label in a tall box',
    {
      markdown: '## Parcels scanned, sorted and loaded at every depot in the northern region',
      swatch: { hue: 'purple', vivid: false },
    },
    4,
    2,
  ),
  note(
    'note, label in a narrow box',
    {
      markdown: 'Courier app',
      swatch: { hue: 'green', vivid: true },
      size: 1.33,
      align: 'center',
      valign: 'center',
    },
    2,
    1,
  ),
  note(
    'note, vivid yellow, drawn as a tint',
    {
      markdown: '**Peak week.** Leeds and Bristol depots stay open until 23:00 through Sunday.',
      swatch: { hue: 'yellow', vivid: true },
      valign: 'center',
    },
    3,
    2,
  ),
  note(
    'note, tint with links',
    {
      markdown:
        'Times are depot local. **Late scans** count parcels scanned after the van left. ' +
        'The [routing runbook](https://example.com/runbooks/routing) covers reroutes and van swaps.',
      swatch: { hue: 'purple', vivid: false },
    },
    4,
    2,
  ),
  note(
    'note, prose with a list',
    {
      markdown:
        '### Before you page\n\n' +
        '- Check the depot is open on the **opening hours** board\n' +
        '- Retry the label printer once from the depot console\n' +
        '- Page **#depot-ops** only if the queue stays above 500 for 10 minutes',
    },
    3,
    3,
  ),
  note(
    'note, tint, table',
    {
      markdown:
        '#### Shift handover\n\n' +
        '| Shift | Lead | Ext. |\n|---|---|---|\n| Early | Priya Raman | 4471 |\n| Late | Tom Okafor | 4472 |\n| Night | Ines Duarte | 4473 |',
      swatch: { hue: 'gray', vivid: false },
    },
    4,
    3,
  ),
  note(
    'note, with an image',
    {
      markdown: `How a parcel moves through a depot:\n\n![Depot flow](${DIAGRAM})`,
      align: 'center',
    },
    4,
    3,
  ),
  note(
    'note, vivid orange, two lines, drawn as a tint',
    {
      markdown: '## On call\nPriya Raman · ext 4471',
      swatch: { hue: 'orange', vivid: true },
      align: 'center',
      valign: 'center',
      size: 1.2,
    },
    3,
    2,
  ),
  note(
    'note, long text in a small box',
    {
      markdown:
        'Parcel counts come from depot scanners and lag about two minutes. A depot that stops scanning shows a flat line, not a drop to zero, ' +
        'so check the scanner heartbeat monitor before you read a quiet depot as an idle one. Weekend volumes are about 40% of a weekday.',
    },
    3,
    2,
  ),
];

type TextSpec = WidgetOf<'text'>['spec'];
function text(name: string, spec: TextSpec, cols: number, rows: number) {
  return item(name, 'text', 'free_text', undefined, spec, none, cols, rows);
}

const texts: GalleryItem[] = [
  text('text, large', { text: 'Larkspur operations', size: 2.4, align: 'left' }, 6, 1),
  text('text, centered', { text: 'Northern hub', size: 1.4, align: 'center' }, 3, 1),
  text(
    'text, wraps',
    { text: 'Every parcel scanned within two hours of arrival', size: 1.6, align: 'left' },
    3,
    2,
  ),
  text('text, right', { text: 'Updated every minute', size: 1, align: 'right' }, 3, 1),
];

// ---------------------------------------------------------------- images

const LOGO = (ink: string, accent: string) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 100">
      <path d="M50 14c18 10 26 30 22 50-14-2-28-12-34-26 2 14 10 26 22 34-18 4-36-6-44-22 10 4 22 4 30-2C34 42 36 24 50 14z" fill="${accent}"/>
      <text x="98" y="66" font-family="sans-serif" font-size="44" font-weight="700" fill="${ink}">Larkspur</text>
    </svg>`,
  );

const PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240">
      <rect width="400" height="240" fill="#1b3554"/>
      <path d="M0 170 L80 120 L150 150 L240 90 L320 140 L400 110 V240 H0z" fill="#2a5a8a"/>
      <path d="M0 200 L120 160 L210 190 L300 150 L400 180 V240 H0z" fill="#338ced"/>
      <circle cx="320" cy="60" r="22" fill="#f8b089"/>
    </svg>`,
  );

/**
 * An image that cannot be decoded, so the failed-load placeholder shows
 * without a network request or a console error.
 */
const BROKEN = 'data:image/png;base64,AAAA';

type ImageSpec = WidgetOf<'image'>['spec'];
function image(
  name: string,
  title: string | undefined,
  spec: ImageSpec,
  cols: number,
  rows: number,
) {
  return item(name, 'image', 'image', title, spec, none, cols, rows);
}

const images: GalleryItem[] = [
  image(
    'image, logo with a dark variant',
    undefined,
    { url: LOGO('#131b28', '#6a4ce2'), urlDark: LOGO('#eef2f7', '#9887ef'), fit: 'contain' },
    3,
    1,
  ),
  image('image, cover', 'Leeds depot', { url: PHOTO, fit: 'cover' }, 4, 3),
  image('image, failed to load', 'Depot camera', { url: BROKEN, fit: 'contain' }, 2, 2),
  image('image, failed, small', undefined, { url: `${BROKEN}#small`, fit: 'contain' }, 2, 1),
];

// ---------------------------------------------------------------- stream

const SERVICES = [
  'route-planner',
  'label-printer',
  'tracking-api',
  'depot-sync',
  'courier-app',
  'billing',
];
const MESSAGES: [StreamLevel, string][] = [
  ['info', 'Route plan published for 412 stops across 38 vans'],
  ['error', 'Label printer LP-07 jammed: queue holds 134 labels'],
  ['info', 'Van LK24 TRX checked in at Leeds depot bay 4'],
  ['warn', 'Geocoder answered in 2.4 s for postcode LS11 5QP, above the 1 s budget'],
  ['info', 'Depot sync finished: 18,204 parcels reconciled'],
  ['error', 'POST /v2/consignments returned 503 after 3 retries'],
  ['info', 'Courier app 5.12.0 rollout reached 50% of devices'],
  ['warn', 'Bristol scanner BR-02 heartbeat late by 95 s'],
  ['info', 'Invoice batch 2026-11-30 exported to the ledger'],
  ['ok', 'Tracking API error rate back under 0.5%'],
  ['info', 'Driver signed in on handset 7731 at Croydon'],
  ['debug', 'Cache warm for zone SE-14 took 840 ms'],
  ['info', 'Proof of delivery photo stored for parcel LK-8812-0071'],
  ['warn', 'Retrying webhook to partner endpoint, attempt 2 of 5'],
  ['info', 'Morning wave closed at Glasgow with 2,914 parcels sorted'],
];

function streamRows(
  count: number,
  seed: number,
  spacing: number,
  start = NOW - 20_000,
): StreamRow[] {
  const r = rng(seed);
  const rows: StreamRow[] = [];
  let time = start;
  for (let i = 0; i < count; i += 1) {
    const [level, message] = MESSAGES[(i * 7 + seed) % MESSAGES.length]!;
    const status = level === 'error' ? ['503', '500'][i % 2]! : level === 'warn' ? '429' : '200';
    rows.push({
      id: `ev-${seed}-${i}`,
      time,
      level,
      message,
      origin: SERVICES[Math.floor(r() * SERVICES.length)]!,
      fields: {
        status,
        region: ['eu-west', 'eu-north', 'uk-south'][Math.floor(r() * 3)]!,
        depot: ['Leeds', 'Bristol', 'Croydon', 'Glasgow'][Math.floor(r() * 4)]!,
        duration: `${Math.round(40 + r() * 900)} ms`,
      },
    });
    time -= spacing * (0.4 + r() * 1.2);
  }
  return rows;
}

type StreamSpec = WidgetOf<'stream'>['spec'];
function stream(
  name: string,
  title: string,
  spec: StreamSpec,
  data: StreamData,
  cols: number,
  rows: number,
) {
  return item(
    name,
    'stream',
    spec.source === 'logs' ? 'log_stream' : 'list_stream',
    title,
    spec,
    data,
    cols,
    rows,
  );
}

const streams: GalleryItem[] = [
  stream(
    'stream, logs, small',
    'Depot errors',
    { source: 'logs', columns: [], showMessage: true },
    { kind: 'stream', rows: streamRows(30, 3, 40_000) },
    4,
    3,
  ),
  stream(
    'stream, logs with columns',
    'Tracking API logs',
    {
      source: 'logs',
      columns: [
        { key: 'status', label: 'Status' },
        { key: 'region', label: 'Region' },
        { key: 'duration', label: 'Duration' },
      ],
      showMessage: true,
    },
    { kind: 'stream', rows: streamRows(40, 5, 25_000) },
    8,
    4,
  ),
  stream(
    'stream, events across days',
    'Deploys and incidents',
    { source: 'events', columns: [], showMessage: true },
    { kind: 'stream', rows: streamRows(16, 11, 7 * HOUR, NOW - 2 * HOUR) },
    6,
    3,
  ),
  stream(
    'stream, columns only',
    'Scanner check-ins',
    {
      source: 'rum',
      columns: [
        { key: 'depot', label: 'Depot' },
        { key: 'region', label: 'Region' },
      ],
      showMessage: false,
    },
    { kind: 'stream', rows: streamRows(20, 17, 60_000) },
    4,
    2,
  ),
  stream(
    'stream, empty',
    'Payment failures',
    { source: 'logs', columns: [], showMessage: true },
    { kind: 'stream', rows: [] },
    4,
    2,
  ),
];

// ---------------------------------------------------------------- monitors

const MONITOR_NAMES = [
  'Label printer queue above 500',
  'Route planner p95 latency',
  'Tracking API 5xx rate',
  'Depot sync lag over 10 minutes',
  'Courier app crash rate',
  'Scanner heartbeat missing',
  'Billing export job failed',
  'Geocoder error budget burn',
  'Proof of delivery upload failures',
  'Van telematics feed stale',
  'Postgres replica lag',
  'Webhook delivery failures',
];
const SCOPES = [
  'depot:leeds',
  'depot:bristol',
  'region:eu-west',
  'host:route-plan-03',
  'depot:glasgow',
  'env:prod',
];

function monitors(
  states: Partial<Record<MonitorState, number>>,
  seed: number,
  listed = 14,
): MonitorsData {
  const counts: Record<MonitorState, number> = {
    alert: 0,
    warn: 0,
    no_data: 0,
    ok: 0,
    muted: 0,
    unknown: 0,
    ...states,
  };
  const r = rng(seed);
  const items: MonitorItem[] = [];
  const order: MonitorState[] = ['alert', 'warn', 'no_data', 'unknown', 'muted', 'ok'];
  let n = 0;
  for (const state of order) {
    for (let i = 0; i < counts[state] && items.length < listed; i += 1) {
      n += 1;
      const age = state === 'ok' ? (2 + r() * 70) * HOUR : (1 + r() * 180) * MIN;
      items.push({
        id: `m-${seed}-${n}`,
        name: MONITOR_NAMES[(n * 5 + seed) % MONITOR_NAMES.length]!,
        state,
        scope: SCOPES[Math.floor(r() * SCOPES.length)]!,
        since: NOW - age,
        priority: 1 + Math.floor(r() * 4),
      });
    }
  }
  return { kind: 'monitors', counts, items };
}

type MonitorsSpec = WidgetOf<'monitors'>['spec'];
function monitorsItem(
  name: string,
  title: string,
  spec: Partial<MonitorsSpec>,
  data: MonitorsData,
  cols: number,
  rows: number,
) {
  const full: MonitorsSpec = {
    display: 'counts',
    unit: 'monitors',
    hideOk: false,
    emphasis: 'text',
    ...spec,
  };
  return item(name, 'monitors', 'manage_status', title, full, data, cols, rows);
}

const monitorItems: GalleryItem[] = [
  monitorsItem(
    'monitors, counts, alerting, fill',
    'Depot monitors',
    { emphasis: 'fill' },
    monitors({ alert: 2, warn: 3, ok: 41 }, 1),
    3,
    2,
  ),
  monitorsItem(
    'monitors, counts, all OK, fill',
    'Billing monitors',
    { emphasis: 'fill' },
    monitors({ ok: 42 }, 2),
    3,
    2,
  ),
  monitorsItem(
    'monitors, counts, warn only, fill',
    'Courier app',
    { emphasis: 'fill' },
    monitors({ warn: 1, ok: 17 }, 9),
    2,
    2,
  ),
  monitorsItem(
    'monitors, counts, text',
    'All production',
    {},
    monitors({ alert: 1, warn: 4, no_data: 2, ok: 128 }, 3),
    4,
    2,
  ),
  monitorsItem('monitors, counts, all OK, text', 'Tracking API', {}, monitors({ ok: 12 }, 4), 3, 2),
  monitorsItem(
    'monitors, counts, short',
    'Scanners',
    {},
    monitors({ alert: 1, no_data: 3, ok: 52 }, 5),
    3,
    1,
  ),
  monitorsItem('monitors, all OK, short', 'Routing', {}, monitors({ ok: 9 }, 6), 3, 1),
  monitorsItem(
    'monitors, list',
    'Open alerts',
    { display: 'list', hideOk: true },
    monitors({ alert: 3, warn: 4, no_data: 2, ok: 60 }, 7),
    6,
    4,
  ),
  monitorsItem(
    'monitors, list with OK',
    'Depot sync',
    { display: 'list' },
    monitors({ alert: 1, warn: 1, ok: 6 }, 8),
    4,
    3,
  ),
  monitorsItem(
    'monitors, both, groups',
    'Label printers by depot',
    { display: 'both', unit: 'groups' },
    monitors({ alert: 2, warn: 1, ok: 23 }, 10),
    4,
    5,
  ),
  monitorsItem(
    'monitors, both, fill',
    'Payments',
    { display: 'both', emphasis: 'fill', hideOk: true },
    monitors({ alert: 1, warn: 2, ok: 30 }, 12),
    4,
    4,
  ),
  monitorsItem('monitors, empty', 'Warehouse robots', {}, monitors({}, 11), 3, 2),
];

// ---------------------------------------------------------------- slo

function slo(
  name: string,
  target: number,
  value: number | null,
  budgetRemaining: number | null,
  window: string,
  state: SloItem['state'],
): SloItem {
  return { id: `slo-${name}`, name, target, value, budgetRemaining, window, state };
}

const SLOS: SloItem[] = [
  slo('Tracking API availability', 99.9, 99.962, 62, '30d', 'ok'),
  slo('Label printing success', 99.5, 99.31, -38, '7d', 'breached'),
  slo('Route plan ready by 06:00', 99, 99.12, 12, '30d', 'warning'),
  slo('Courier app crash-free sessions', 99.8, 99.93, 71, '30d', 'ok'),
  slo('Proof of delivery upload latency', 95, 97.4, 48, '7d', 'ok'),
  slo('Depot sync freshness', 99.95, 99.951, 2, '90d', 'warning'),
  slo('Partner webhook delivery', 99, null, null, '30d', 'no_data'),
];

function sloItem(
  name: string,
  title: string,
  list: boolean,
  items: SloItem[],
  cols: number,
  rows: number,
) {
  const data: SloData = { kind: 'slo', items };
  return item(name, 'slo', 'slo', title, { list }, data, cols, rows);
}

const sloItems: GalleryItem[] = [
  sloItem('slo, one, met', 'Tracking API availability', false, [SLOS[0]!], 3, 2),
  sloItem('slo, one, breached', 'Label printing success', false, [SLOS[1]!], 3, 3),
  sloItem('slo, one, short', 'Route plan ready by 06:00', false, [SLOS[2]!], 4, 1),
  sloItem('slo, one, no data', 'Partner webhook delivery', false, [SLOS[6]!], 3, 2),
  sloItem('slo, list', 'Service objectives', true, SLOS, 6, 4),
  sloItem('slo, list, narrow', 'Courier objectives', true, SLOS.slice(0, 4), 3, 3),
  sloItem('slo, empty', 'Warehouse objectives', true, [], 3, 2),
];

// ---------------------------------------------------------------- check

function check(
  name: string,
  title: string,
  scope: string,
  data: CheckData,
  cols: number,
  rows: number,
) {
  return item(
    name,
    'check',
    'check_status',
    title,
    { check: 'depot.scanner.can_connect', scope },
    data,
    cols,
    rows,
  );
}

const checks: GalleryItem[] = [
  check('check, OK', 'Leeds scanners', 'depot:leeds', { kind: 'check', state: 'ok' }, 2, 2),
  check(
    'check, critical, grouped',
    'Scanner connectivity',
    '*',
    { kind: 'check', state: 'critical', counts: { ok: 46, warn: 1, critical: 2, unknown: 0 } },
    3,
    2,
  ),
  check(
    'check, warning, short',
    'Bristol scanners',
    'depot:bristol',
    { kind: 'check', state: 'warn' },
    2,
    1,
  ),
  check(
    'check, unknown, short',
    'Glasgow scanners',
    'depot:glasgow',
    { kind: 'check', state: 'unknown' },
    2,
    1,
  ),
  check(
    'check, OK, grouped',
    'Printer reachability',
    '*',
    { kind: 'check', state: 'ok', counts: { ok: 38, warn: 0, critical: 0, unknown: 0 } },
    3,
    2,
  ),
];

// ---------------------------------------------------------------- hostmap

const PERCENT: Unit = { name: 'percent', short: '%', family: 'percentage' };

function hosts(count: number, seed: number, groups: string[] = [], nulls = 0): HostmapData {
  const r = rng(seed);
  const nodes = Array.from({ length: count }, (_, i) => {
    const hot = r() < 0.08;
    const value = i < nulls ? null : Math.round((hot ? 70 + r() * 28 : 12 + r() * 45) * 10) / 10;
    const group = groups.length
      ? groups[Math.floor(r() * r() * groups.length * 1.2) % groups.length]
      : undefined;
    return {
      name: `route-plan-${String(i + 1).padStart(3, '0')}`,
      ...(group ? { group } : {}),
      value,
    };
  });
  return { kind: 'hostmap', nodes, unit: PERCENT };
}

type HostmapSpec = WidgetOf<'hostmap'>['spec'];
function hostmap(
  name: string,
  title: string,
  spec: Partial<HostmapSpec>,
  data: HostmapData,
  cols: number,
  rows: number,
) {
  const full: HostmapSpec = { palette: 'green', flip: false, nodeLabel: 'host', ...spec };
  return item(name, 'hostmap', 'hostmap', title, full, data, cols, rows);
}

const hostmaps: GalleryItem[] = [
  hostmap('hostmap, 64 hosts', 'CPU by host', { palette: 'blue' }, hosts(64, 21), 6, 3),
  hostmap(
    'hostmap, grouped by zone',
    'CPU by availability zone',
    { palette: 'orange' },
    hosts(150, 22, ['eu-west-1a', 'eu-west-1b', 'eu-west-1c', 'eu-north-1a']),
    8,
    4,
  ),
  hostmap(
    'hostmap, small with gaps',
    'Memory used',
    { palette: 'purple' },
    hosts(18, 23, [], 3),
    3,
    2,
  ),
  hostmap(
    'hostmap, flipped, 420 hosts',
    'Disk free',
    { palette: 'green', flip: true },
    hosts(420, 24),
    6,
    4,
  ),
  hostmap('hostmap, empty', 'Robot battery', {}, { kind: 'hostmap', nodes: [] }, 3, 2),
];

// ---------------------------------------------------------------- geomap

const SESSIONS: Unit = { name: 'session', short: 'sessions', family: 'general' };

const GEO: GeoData = {
  kind: 'geo',
  unit: SESSIONS,
  regions: [
    { code: 'GB', value: 48210 },
    { code: 'IE', value: 6120 },
    { code: 'FR', value: 9340 },
    { code: 'DE', value: 11870 },
    { code: 'NL', value: 5420 },
    { code: 'BE', value: 2210 },
    { code: 'ES', value: 4380 },
    { code: 'PT', value: 1290 },
    { code: 'IT', value: 3010 },
    { code: 'PL', value: 2460 },
    { code: 'SE', value: 1720 },
    { code: 'NO', value: 980 },
    { code: 'US', value: 14320 },
    { code: 'CA', value: 3150 },
    { code: 'AU', value: 2280 },
    { code: 'NZ', value: 640 },
    { code: 'IN', value: 3560 },
    { code: 'ZA', value: 820 },
    { code: 'BR', value: 1130 },
    { code: 'JP', value: 760 },
    { code: 'AE', value: 540 },
    { code: 'MX', value: 410 },
  ],
};

type GeomapSpec = WidgetOf<'geomap'>['spec'];
function geomap(
  name: string,
  title: string,
  spec: Partial<GeomapSpec>,
  data: GeoData,
  cols: number,
  rows: number,
) {
  const full: GeomapSpec = { palette: 'blue', flip: false, focus: 'WORLD', ...spec };
  return item(name, 'geomap', 'geomap', title, full, data, cols, rows);
}

const geomaps: GalleryItem[] = [
  geomap('geomap, world', 'Tracking page sessions by country', {}, GEO, 6, 4),
  geomap('geomap, wide', 'Sessions by country', { palette: 'purple' }, GEO, 8, 4),
  geomap(
    'geomap, small',
    'Courier app installs',
    { palette: 'green' },
    { ...GEO, regions: GEO.regions.slice(0, 12) },
    4,
    3,
  ),
  geomap('geomap, tall', 'Parcels by destination', { palette: 'orange' }, GEO, 4, 5),
  geomap('geomap, empty', 'Partner API calls', {}, { kind: 'geo', regions: [] }, 4, 2),
];

// ---------------------------------------------------------------- unsupported

function unsupported(
  name: string,
  title: string | undefined,
  reason: string,
  cols: number,
  rows: number,
) {
  return item(name, 'unsupported', 'funnel', title, { reason }, none, cols, rows);
}

const unsupportedItems: GalleryItem[] = [
  unsupported('unsupported, funnel', 'Checkout funnel', 'Funnel widgets have no public API.', 4, 2),
  unsupported(
    'unsupported, short',
    'Service map',
    'Service maps cannot be read through the Datadog API.',
    3,
    1,
  ),
  unsupported(
    'unsupported, untitled',
    undefined,
    'Log pattern streams cannot be read through the Datadog API.',
    3,
    2,
  ),
];

export const otherFixtures: GalleryItem[] = [
  ...notes,
  ...texts,
  ...images,
  ...streams,
  ...monitorItems,
  ...sloItems,
  ...checks,
  ...hostmaps,
  ...geomaps,
  ...unsupportedItems,
];
