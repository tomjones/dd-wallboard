/**
 * Helpers that build demo board widgets and the data resolvers behind them.
 */
import type {
  Board,
  BoardWidget,
  DashboardSummary,
  DataByType,
  GroupWidget,
  Palette,
  Rect,
  Series,
  Swatch,
  TemplateVariable,
  PresetTimeframeId,
  TimeRange,
  TimeSpan,
  Tone,
  ToneLevel,
  Unit,
  WidgetData,
  WidgetOf,
} from '../../shared/model';
import { rangeFor } from '../../shared/timeframes';
import { compactRects } from '../board/compact';
import type { Scope } from './company';
import { barGrid, type Grid, heatGrid, lineGrid, round } from './time';

export function makeCtx(now: number, timeframe: PresetTimeframeId, scope: Scope): Ctx {
  const range = rangeFor(timeframe, now);
  return {
    now,
    timeframe,
    range,
    line: lineGrid(timeframe, range),
    bars: barGrid(timeframe, range),
    heat: heatGrid(timeframe, range),
    scope,
  };
}

/** Everything a resolver needs to produce one widget's data. */
export interface Ctx {
  now: number;
  timeframe: PresetTimeframeId;
  range: TimeRange;
  /** Point spacing for lines and areas. */
  line: Grid;
  /** Bucket width for bars. */
  bars: Grid;
  /** Column width for heatmaps. */
  heat: Grid;
  scope: Scope;
}

export type Resolver = (ctx: Ctx) => WidgetData;

export interface DemoBoard {
  summary: DashboardSummary;
  board: Board;
  /** Data for each widget that needs it, by widget id. */
  resolvers: Map<string, Resolver>;
  /** Timeframe ids of widgets pinned to their own span, by widget id. */
  pinned: Map<string, PresetTimeframeId>;
}

type DataType = keyof DataByType;
type StaticType = 'note' | 'text' | 'image' | 'unsupported';

const SOURCE_TYPE: Record<string, string> = {
  group: 'group',
  timeseries: 'timeseries',
  heatmap: 'heatmap',
  distribution: 'distribution',
  value: 'query_value',
  toplist: 'toplist',
  table: 'query_table',
  change: 'change',
  pie: 'sunburst',
  treemap: 'treemap',
  geomap: 'geomap',
  hostmap: 'hostmap',
  stream: 'list_stream',
  monitors: 'manage_status',
  slo: 'slo_list',
  check: 'check_status',
  note: 'note',
  text: 'free_text',
  image: 'image',
  unsupported: 'funnel',
};

export function at(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

export interface Base {
  id: string;
  title?: string;
  rect: Rect;
  sourceType?: string;
  /** Pin the widget to its own timeframe. */
  pinned?: PresetTimeframeId;
}

function byReadingOrder(a: BoardWidget, b: BoardWidget): number {
  return a.rect.y - b.rect.y || a.rect.x - b.rect.x;
}

/** Collects the widgets of one board and the resolvers behind them. */
export class BoardBuilder {
  readonly resolvers = new Map<string, Resolver>();
  readonly pinned = new Map<string, PresetTimeframeId>();
  private readonly ids = new Set<string>();

  private base(type: string, base: Base, needsData: boolean) {
    if (this.ids.has(base.id)) throw new Error(`Duplicate demo widget id: ${base.id}`);
    this.ids.add(base.id);
    if (base.pinned) this.pinned.set(base.id, base.pinned);
    return {
      id: base.id,
      type,
      sourceType: base.sourceType ?? SOURCE_TYPE[type] ?? type,
      ...(base.title !== undefined ? { title: base.title } : {}),
      rect: { ...base.rect },
      ...(base.pinned ? { pinnedTimeframe: base.pinned } : {}),
      needsData,
    };
  }

  data<T extends DataType>(
    type: T,
    base: Base,
    spec: WidgetOf<T>['spec'],
    resolve: (ctx: Ctx) => DataByType[T],
  ): WidgetOf<T> {
    const widget = { ...this.base(type, base, true), spec } as unknown as WidgetOf<T>;
    this.resolvers.set(base.id, resolve);
    return widget;
  }

  fixed<T extends StaticType>(type: T, base: Base, spec: WidgetOf<T>['spec']): WidgetOf<T> {
    return { ...this.base(type, base, false), spec } as unknown as WidgetOf<T>;
  }

  /** A group sized to its children, with one row for its heading. */
  group(
    base: Omit<Base, 'rect'> & { x?: number; y: number; w?: number },
    swatch: Swatch | undefined,
    children: BoardWidget[],
  ): GroupWidget {
    const rows = Math.max(0, ...children.map((c) => c.rect.y + c.rect.h));
    const columns = 12;
    const rect = at(base.x ?? 0, base.y, base.w ?? 12, rows + 1);
    const widget = {
      ...this.base('group', { ...base, rect }, false),
      spec: { ...(swatch ? { swatch } : {}), showTitle: true, columns, rows },
      children: [...children].sort(byReadingOrder),
    } as GroupWidget;
    return widget;
  }
}

export interface BoardOptions {
  /**
   * Tabs, each naming its top-level widgets. Widgets on a tab are packed from
   * its top the way Datadog does; a widget in no tab joins the first.
   */
  tabs?: { id: string; name: string; widgets: string[] }[];
  /** The span the board opens on. */
  defaultTimeframe?: TimeSpan;
}

export function makeBoard(
  summary: Omit<DashboardSummary, 'layout'>,
  layout: 'ordered' | 'free',
  templateVariables: TemplateVariable[],
  build: (b: BoardBuilder) => BoardWidget[],
  options: BoardOptions = {},
): DemoBoard {
  const builder = new BoardBuilder();
  let widgets = build(builder).sort(byReadingOrder);
  const tabs = options.tabs ?? [];
  if (tabs.length > 0) {
    const tabOf = (w: BoardWidget) =>
      Math.max(
        0,
        tabs.findIndex((t) => t.widgets.includes(w.id)),
      );
    widgets = tabs.flatMap((tab, t) => {
      const list = widgets.filter((w) => tabOf(w) === t);
      const rects = layout === 'ordered' ? compactRects(list.map((w) => w.rect)) : undefined;
      return list
        .map((w, i) => ({ ...w, tabId: tab.id, rect: rects?.[i] ?? w.rect }) as BoardWidget)
        .sort(byReadingOrder);
    });
  }
  const columns = layout === 'ordered' ? 12 : Math.max(...widgets.map((w) => w.rect.x + w.rect.w));
  const rows = Math.max(...widgets.map((w) => w.rect.y + w.rect.h));
  const board: Board = {
    id: summary.id,
    title: summary.title,
    ...(summary.description ? { description: summary.description } : {}),
    layout,
    columns,
    rows,
    widgets,
    templateVariables,
    ...(tabs.length > 0 ? { tabs: tabs.map(({ id, name }) => ({ id, name })) } : {}),
    ...(options.defaultTimeframe ? { defaultTimeframe: options.defaultTimeframe } : {}),
  };
  return {
    summary: { ...summary, layout },
    board,
    resolvers: builder.resolvers,
    pinned: builder.pinned,
  };
}

// ---------------------------------------------------------------- data helpers

export type Points = [number, number | null][];

export interface SeriesOptions {
  display?: Series['display'];
  palette?: Palette;
  group?: number;
  lineStyle?: Series['lineStyle'];
  lineWidth?: Series['lineWidth'];
  unit?: Unit;
}

export function series(
  key: string,
  label: string,
  points: [number, number][],
  digits: number,
  options: SeriesOptions = {},
): Series {
  return {
    key,
    label,
    display: options.display ?? 'line',
    palette: options.palette ?? 'categorical',
    group: options.group ?? 0,
    lineStyle: options.lineStyle ?? 'solid',
    lineWidth: options.lineWidth ?? 'normal',
    ...(options.unit ? { unit: options.unit } : {}),
    points: points.map(([t, v]) => [t, Number.isFinite(v) ? round(v, digits) : null]),
  };
}

function values(points: Points): number[] {
  return points.map((p) => p[1]).filter((v): v is number => v !== null && Number.isFinite(v));
}

export function last(points: Points): number | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const v = points[i]![1];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return null;
}

export function mean(points: Points): number | null {
  const v = values(points);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function sum(points: Points): number | null {
  const v = values(points);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
}

/** Point-by-point sum of series that share one grid. */
export function stack(list: Series[]): [number, number][] {
  const first = list[0];
  if (!first) return [];
  return first.points.map(([t], i) => [
    t,
    list.reduce((acc, s) => acc + (s.points[i]?.[1] ?? 0), 0),
  ]);
}

export function maybeRound(value: number | null, digits: number): number | null {
  return value === null || !Number.isFinite(value) ? null : round(value, digits);
}

/** A tone for a value where higher is worse. */
export function toneAbove(
  value: number | null,
  warning: number,
  critical: number,
  emphasis: Tone['emphasis'] = 'fill',
  calm: ToneLevel = 'good',
): Tone | undefined {
  if (value === null) return undefined;
  const level: ToneLevel = value >= critical ? 'critical' : value >= warning ? 'warning' : calm;
  return { level, emphasis };
}

/** A tone for a value where lower is worse. */
export function toneBelow(
  value: number | null,
  warning: number,
  critical: number,
  emphasis: Tone['emphasis'] = 'fill',
  calm: ToneLevel = 'good',
): Tone | undefined {
  if (value === null) return undefined;
  const level: ToneLevel = value <= critical ? 'critical' : value <= warning ? 'warning' : calm;
  return { level, emphasis };
}
