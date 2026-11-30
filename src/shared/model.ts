/**
 * The contract between the server and the web app.
 *
 * The server turns a Datadog dashboard definition into a `Board` and turns each
 * widget's queries into a `WidgetData` value. The web app renders those and
 * knows nothing about the Datadog API.
 */

// ---------------------------------------------------------------- time

/** The preset spans the wall offers. */
export type PresetTimeframeId = '15m' | '1h' | '4h' | '1d' | '2d' | '1w' | '1mo' | '3mo';

/** A preset, or `default`: the dashboard's own default span (one hour when it has none). */
export type TimeframeId = PresetTimeframeId | 'default';

/** A time span ready to show: `{ ms: 1209600000, label: 'Past 2 weeks', short: '2w' }`. */
export interface TimeSpan {
  ms: number;
  /** Shown in the header: "Past 2 weeks". */
  label: string;
  /** Shown where space is tight: "2w". */
  short: string;
}

/** Epoch milliseconds. */
export interface TimeRange {
  from: number;
  to: number;
}

// ---------------------------------------------------------------- session

export type DatadogSite =
  | 'datadoghq.com'
  | 'us3.datadoghq.com'
  | 'us5.datadoghq.com'
  | 'datadoghq.eu'
  | 'ap1.datadoghq.com'
  | 'ap2.datadoghq.com'
  | 'ddog-gov.com';

export interface Session {
  /** True when keys are stored and were accepted by Datadog. */
  connected: boolean;
  /** True when the wall is showing the built-in demo boards. No keys are needed. */
  demo: boolean;
  site?: DatadogSite;
  /** Where the keys came from, so the UI can say why "Disconnect" is unavailable. */
  keySource?: 'stored' | 'environment';
  /** True inside the desktop app. */
  desktop: boolean;
  version: string;
  /** Startup options the web app should honor (from CLI flags or desktop settings). */
  launch?: LaunchOptions;
}

export interface LaunchOptions {
  dashboardId?: string;
  timeframe?: PresetTimeframeId;
  theme?: ThemeSetting;
}

export type ThemeSetting = 'dark' | 'light' | 'system';

export interface ConnectRequest {
  site: DatadogSite;
  apiKey: string;
  appKey: string;
}

// ---------------------------------------------------------------- dashboards

export interface DashboardSummary {
  id: string;
  title: string;
  description?: string;
  layout: 'ordered' | 'free';
  /** ISO 8601. */
  modifiedAt?: string;
  author?: string;
}

export interface TemplateVariable {
  name: string;
  /** The tag key, for example "env". Absent for free-form variables. */
  prefix?: string;
  /** Values in use by default. ["*"] means all. */
  defaults: string[];
  /** Values the dashboard author offered, when they listed any. */
  availableValues?: string[];
}

/** Grid units inside the parent (the board, or a group). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Board {
  id: string;
  title: string;
  description?: string;
  layout: 'ordered' | 'free';
  /** 12 for ordered layouts. For free layouts, the bounding width in Datadog units. */
  columns: number;
  /** Total height of the top-level widgets, in grid units. On a tabbed board, the tallest tab. */
  rows: number;
  /**
   * Top-level widgets in reading order (top to bottom, then left to right). On a
   * tabbed board, tab by tab, and each widget's `rect` is placed within its tab.
   */
  widgets: BoardWidget[];
  templateVariables: TemplateVariable[];
  /** The dashboard's tabs in order. Present only when the dashboard has tabs. */
  tabs?: BoardTab[];
  /** The span the dashboard opens on in Datadog. Present only for a live (relative) default. */
  defaultTimeframe?: TimeSpan;
}

export interface BoardTab {
  id: string;
  name: string;
}

// ---------------------------------------------------------------- color intent

/**
 * The palette a dashboard author picked in Datadog, reduced to its intent.
 * `categorical` distinguishes series; the single-hue names shade one hue;
 * `semantic` colors by status meaning (errors red, successes green).
 */
export type Palette =
  | 'categorical'
  | 'blue'
  | 'orange'
  | 'green'
  | 'purple'
  | 'red'
  | 'gray'
  | 'cool'
  | 'warm'
  | 'semantic';

/** The color of a group header or note background. */
export type Hue = 'blue' | 'purple' | 'pink' | 'orange' | 'yellow' | 'green' | 'red' | 'gray';

export interface Swatch {
  hue: Hue;
  /** Datadog's "vivid" variants are saturated fills; the plain ones are tints. */
  vivid: boolean;
}

export type ToneLevel = 'good' | 'warning' | 'critical' | 'info' | 'neutral';

/** State carried by a value: which status it means and how loudly to show it. */
export interface Tone {
  level: ToneLevel;
  /** `fill` paints the whole tile or cell; `text` colors only the figure. */
  emphasis: 'fill' | 'text';
}

// ---------------------------------------------------------------- units

export interface Unit {
  /** Datadog unit name: "byte", "millisecond", "percent", "dollar", "request"... */
  name: string;
  /** "B", "ms", "%", "$", "req". */
  short?: string;
  /** "bytes", "time", "percentage", "money", "network", "general"... */
  family?: string;
  /** Multiplier to the family's base unit (1e-3 for millisecond when the base is second). */
  scaleFactor?: number;
  /** Denominator, for rates: bytes per second. */
  per?: { name: string; short?: string };
}

// ---------------------------------------------------------------- widgets

export type WidgetType =
  | 'group'
  | 'timeseries'
  | 'heatmap'
  | 'distribution'
  | 'value'
  | 'toplist'
  | 'table'
  | 'change'
  | 'pie'
  | 'treemap'
  | 'geomap'
  | 'hostmap'
  | 'stream'
  | 'monitors'
  | 'slo'
  | 'check'
  | 'note'
  | 'text'
  | 'image'
  | 'unsupported';

interface WidgetBase {
  /** Stable within a board. */
  id: string;
  /** The Datadog definition type this came from, for example "query_value". */
  sourceType: string;
  title?: string;
  rect: Rect;
  /**
   * Set when the author pinned the widget to its own time span. The label is
   * ready to show ("1w"); the board timeframe does not apply to this widget.
   */
  pinnedTimeframe?: string;
  /** False for widgets that render from `spec` alone (notes, images, groups). */
  needsData: boolean;
  /**
   * The tab this widget is on. Set only on top-level widgets of a tabbed board;
   * a widget the dashboard lists in no tab is put on the first tab.
   */
  tabId?: string;
}

export interface GroupWidget extends WidgetBase {
  type: 'group';
  spec: { swatch?: Swatch; showTitle: boolean; columns: number; rows: number };
  children: BoardWidget[];
}

export interface AxisSpec {
  min?: number;
  max?: number;
  scale: 'linear' | 'log' | 'sqrt' | 'pow';
  includeZero: boolean;
  label?: string;
}

export interface Marker {
  /** A horizontal line at `value`, or a band from `value` to `to`. */
  value: number;
  to?: number;
  label?: string;
  level: ToneLevel;
  dashed: boolean;
}

export interface TimeseriesWidget extends WidgetBase {
  type: 'timeseries';
  spec: { showLegend: boolean; yAxis: AxisSpec; markers: Marker[] };
}

export interface HeatmapWidget extends WidgetBase {
  type: 'heatmap';
  spec: { palette: Palette; yAxis: AxisSpec };
}

export interface DistributionWidget extends WidgetBase {
  type: 'distribution';
  spec: { palette: Palette };
}

export interface ValueWidget extends WidgetBase {
  type: 'value';
  spec: {
    /** Decimal places the author asked for. */
    precision?: number;
    /** When true, scale to a readable unit (1,500 ms shows as 1.5 s). */
    autoscale: boolean;
    /** Replaces the unit text when set. */
    customUnit?: string;
    align: 'left' | 'center' | 'right';
    /** A trend drawn behind or under the figure. */
    trend: 'none' | 'line' | 'area' | 'bars';
  };
}

export interface ToplistWidget extends WidgetBase {
  type: 'toplist';
  spec: { palette: Palette };
}

export interface TableWidget extends WidgetBase {
  type: 'table';
  spec: Record<string, never>;
}

export interface ChangeWidget extends WidgetBase {
  type: 'change';
  spec: {
    /** What the change is measured against, ready to show: "an hour before". */
    compareLabel: string;
    /** True when a rise is the good direction. */
    increaseGood: boolean;
    showAbsolute: boolean;
  };
}

export interface PieWidget extends WidgetBase {
  type: 'pie';
  spec: { showLegend: boolean; palette: Palette };
}

export interface TreemapWidget extends WidgetBase {
  type: 'treemap';
  spec: { palette: Palette };
}

export interface GeomapWidget extends WidgetBase {
  type: 'geomap';
  spec: { palette: Palette; flip: boolean; focus: string };
}

export interface HostmapWidget extends WidgetBase {
  type: 'hostmap';
  spec: { palette: Palette; flip: boolean; nodeLabel: string };
}

export interface StreamWidget extends WidgetBase {
  type: 'stream';
  spec: {
    source: 'logs' | 'events' | 'rum' | 'other';
    /** Extra columns after time and message. */
    columns: { key: string; label: string }[];
    /** False when the author hid the message column. */
    showMessage: boolean;
  };
}

export interface MonitorsWidget extends WidgetBase {
  type: 'monitors';
  spec: {
    display: 'counts' | 'list' | 'both';
    /** Whether a row is a monitor or one group of a multi-alert monitor. */
    unit: 'monitors' | 'groups';
    hideOk: boolean;
    emphasis: 'fill' | 'text';
  };
}

export interface SloWidget extends WidgetBase {
  type: 'slo';
  spec: { list: boolean };
}

export interface CheckWidget extends WidgetBase {
  type: 'check';
  spec: { check: string; scope: string };
}

export interface NoteWidget extends WidgetBase {
  type: 'note';
  spec: {
    markdown: string;
    swatch?: Swatch;
    /** Relative size: 1 is body text. */
    size: number;
    align: 'left' | 'center' | 'right';
    valign: 'top' | 'center' | 'bottom';
    padded: boolean;
  };
}

export interface TextWidget extends WidgetBase {
  type: 'text';
  spec: { text: string; size: number; align: 'left' | 'center' | 'right'; color?: string };
}

export interface ImageWidget extends WidgetBase {
  type: 'image';
  spec: {
    url: string;
    urlDark?: string;
    fit: 'contain' | 'cover' | 'fill' | 'none';
    link?: string;
  };
}

export interface UnsupportedWidget extends WidgetBase {
  type: 'unsupported';
  /** One sentence the wallboard can show, for example "Funnel widgets have no public API." */
  spec: { reason: string };
}

export type BoardWidget =
  | GroupWidget
  | TimeseriesWidget
  | HeatmapWidget
  | DistributionWidget
  | ValueWidget
  | ToplistWidget
  | TableWidget
  | ChangeWidget
  | PieWidget
  | TreemapWidget
  | GeomapWidget
  | HostmapWidget
  | StreamWidget
  | MonitorsWidget
  | SloWidget
  | CheckWidget
  | NoteWidget
  | TextWidget
  | ImageWidget
  | UnsupportedWidget;

export type WidgetOf<T extends WidgetType> = Extract<BoardWidget, { type: T }>;

// ---------------------------------------------------------------- widget data

export interface Series {
  /**
   * Identity that survives refreshes and filters, for example "q0|env:prod,host:a".
   * Color follows this key.
   */
  key: string;
  /** What to call the series in a legend: "env:prod, host:a", or the query alias. */
  label: string;
  display: 'line' | 'area' | 'bars';
  palette: Palette;
  /** Index of the widget request this came from. Series of one request share a palette. */
  group: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  lineWidth: 'thin' | 'normal' | 'thick';
  unit?: Unit;
  /** [epoch ms, value]. A null value is a gap. Sorted by time. */
  points: [number, number | null][];
}

export interface TimeseriesData {
  kind: 'timeseries';
  series: Series[];
  /** Bucket width in ms, when the server knows it. Bars are drawn this wide. */
  interval?: number;
}

export interface ValueData {
  kind: 'value';
  value: number | null;
  unit?: Unit;
  tone?: Tone;
  /** Replaces the figure when a conditional format supplies text. */
  text?: string;
  /** [epoch ms, value] for the trend behind the figure. */
  trend?: [number, number | null][];
}

export interface RankedRow {
  key: string;
  label: string;
  value: number | null;
  tone?: Tone;
}

/** Toplist, pie and treemap. Rows arrive sorted the way the author asked. */
export interface RankedData {
  kind: 'ranked';
  rows: RankedRow[];
  unit?: Unit;
}

export interface TableColumn {
  key: string;
  label: string;
  type: 'text' | 'number';
  unit?: Unit;
  precision?: number;
}

export interface TableCell {
  value: string | number | null;
  tone?: Tone;
}

export interface TableData {
  kind: 'table';
  columns: TableColumn[];
  rows: { key: string; cells: TableCell[] }[];
}

export interface ChangeData {
  kind: 'change';
  rows: { key: string; label: string; value: number | null; previous: number | null }[];
  unit?: Unit;
}

export interface GeoData {
  kind: 'geo';
  /** `code` is an ISO 3166-1 alpha-2 country code. */
  regions: { code: string; value: number }[];
  unit?: Unit;
}

export interface HostmapData {
  kind: 'hostmap';
  nodes: { name: string; group?: string; value: number | null }[];
  unit?: Unit;
}

export type StreamLevel = 'error' | 'warn' | 'info' | 'ok' | 'debug';

export interface StreamRow {
  id: string;
  /** Epoch ms. */
  time: number;
  level?: StreamLevel;
  /** The one line to show. */
  message: string;
  /** Service, source or host, when known. */
  origin?: string;
  /** Values for the widget's extra columns, by column key. */
  fields?: Record<string, string>;
}

export interface StreamData {
  kind: 'stream';
  rows: StreamRow[];
}

export type MonitorState = 'alert' | 'warn' | 'no_data' | 'ok' | 'muted' | 'unknown';

export interface MonitorItem {
  id: string;
  name: string;
  state: MonitorState;
  /** The group of a multi-alert monitor, for example "host:web-1". */
  scope?: string;
  /** Epoch ms the state began. */
  since?: number;
  priority?: number;
}

export interface MonitorsData {
  kind: 'monitors';
  counts: Record<MonitorState, number>;
  /** Worst first. The server caps the length. */
  items: MonitorItem[];
}

export interface SloItem {
  id: string;
  name: string;
  /** Percent, for example 99.9. */
  target: number;
  /** Percent achieved in the window, or null when there is no data. */
  value: number | null;
  /** Percent of the error budget left. Negative when overspent. */
  budgetRemaining: number | null;
  /** "7d", "30d", "90d". */
  window: string;
  state: 'ok' | 'warning' | 'breached' | 'no_data';
}

export interface SloData {
  kind: 'slo';
  items: SloItem[];
}

export interface CheckData {
  kind: 'check';
  state: 'ok' | 'warn' | 'critical' | 'unknown';
  /** How many reporting sources are in each state, when the check is grouped. */
  counts?: { ok: number; warn: number; critical: number; unknown: number };
}

export type WidgetData =
  | TimeseriesData
  | ValueData
  | RankedData
  | TableData
  | ChangeData
  | GeoData
  | HostmapData
  | StreamData
  | MonitorsData
  | SloData
  | CheckData;

/** The data each widget type receives. Types missing here render from `spec` alone. */
export interface DataByType {
  timeseries: TimeseriesData;
  heatmap: TimeseriesData;
  distribution: TimeseriesData;
  value: ValueData;
  toplist: RankedData;
  pie: RankedData;
  treemap: RankedData;
  table: TableData;
  change: ChangeData;
  geomap: GeoData;
  hostmap: HostmapData;
  stream: StreamData;
  monitors: MonitorsData;
  slo: SloData;
  check: CheckData;
}

export type DataOf<T extends WidgetType> = T extends keyof DataByType ? DataByType[T] : never;

// ---------------------------------------------------------------- data requests

export type WidgetErrorCode =
  /** The widget type or one of its queries has no public API. */
  | 'unsupported'
  /** The application key lacks a scope. `message` names it. */
  | 'forbidden'
  /** Datadog rejected the query. */
  | 'query'
  | 'rate_limited'
  | 'network'
  | 'internal';

export interface WidgetError {
  code: WidgetErrorCode;
  /** One plain sentence for the wall. */
  message: string;
}

export type WidgetResult =
  | {
      ok: true;
      data: WidgetData;
      /** The window the data covers. */
      range: TimeRange;
      /** Epoch ms. */
      fetchedAt: number;
      /** How long the web app should wait before asking again, in ms. */
      refreshIn: number;
    }
  | { ok: false; error: WidgetError; refreshIn: number };

/** Body of POST /api/data. */
export interface DataRequest {
  dashboardId: string;
  timeframe: TimeframeId;
  /** Template variable values by name. A missing name uses the dashboard default. */
  variables: Record<string, string[]>;
  widgetIds: string[];
}

/** One line of the POST /api/data response, which is newline-delimited JSON. */
export interface DataLine {
  widgetId: string;
  result: WidgetResult;
}

/** Body of every non-2xx JSON response from /api. */
export interface ApiError {
  error: { code: string; message: string };
}
