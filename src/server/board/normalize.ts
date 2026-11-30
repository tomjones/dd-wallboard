import type {
  Board,
  BoardTab,
  BoardWidget,
  Palette,
  Rect,
  TemplateVariable,
} from '../../shared/model';
import { liveSpan } from '../../shared/timeframes';
import { compactRects } from './compact';
import {
  isObject,
  num,
  requestList,
  str,
  type RawDashboard,
  type RawDefinition,
  type RawWidget,
} from './raw';
import { compareOffset, pinnedSpan } from './timewindow';
import { templateVariables } from './variables';
import { align, axis, fieldLabel, markers, palette, relativeSize, swatch, valign } from './style';

/** A normalized widget with the Datadog widget it came from. */
export interface WidgetEntry {
  widget: BoardWidget;
  raw: RawWidget;
  definition: RawDefinition;
}

export interface NormalizedDashboard {
  board: Board;
  /** Every widget by id, children of groups included. */
  entries: Map<string, WidgetEntry>;
}

type Base = {
  id: string;
  sourceType: string;
  title?: string;
  rect: Rect;
  pinnedTimeframe?: string;
};

const DEFAULT_SIZE: Record<string, [number, number]> = {
  note: [2, 2],
  free_text: [2, 1],
  query_value: [2, 2],
  check_status: [2, 2],
  image: [2, 2],
  alert_value: [2, 2],
  query_table: [6, 4],
  list_stream: [6, 4],
  log_stream: [6, 4],
  event_stream: [6, 4],
  manage_status: [6, 4],
  geomap: [6, 4],
  hostmap: [6, 4],
};

function defaultSize(type: string): [number, number] {
  return DEFAULT_SIZE[type] ?? [4, 2];
}

const PRETTY_NAMES: Record<string, string> = {
  funnel: 'Funnel',
  scatterplot: 'Scatter plot',
  servicemap: 'Service map',
  topology_map: 'Topology map',
  trace_service: 'Service summary',
  iframe: 'Embedded page',
  powerpack: 'Powerpack',
  split_group: 'Split graph',
  run_workflow: 'Run workflow',
  sankey: 'Sankey',
  wildcard: 'Wildcard',
  retention_curve: 'Retention',
  cohort: 'Cohort',
  logs_pattern_stream: 'Log pattern',
};

const NO_API = new Set([
  'funnel',
  'servicemap',
  'topology_map',
  'trace_service',
  'sankey',
  'retention_curve',
  'cohort',
]);

function prettyType(type: string): string {
  if (PRETTY_NAMES[type]) return PRETTY_NAMES[type]!;
  const words = type.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'These';
}

/** One plain sentence saying why a widget kind cannot be shown. */
export function unsupportedReason(type: string): string {
  if (NO_API.has(type))
    return `${prettyType(type)} widgets cannot be read through the Datadog API.`;
  if (type === 'iframe') return 'Embedded web pages are not shown on the wallboard.';
  if (type === 'run_workflow')
    return 'Run workflow widgets are buttons, which a wallboard cannot press.';
  if (type === 'powerpack')
    return 'Powerpack widgets cannot be shown yet; copy their widgets into the dashboard.';
  return `${prettyType(type)} widgets are not supported on the wallboard.`;
}

const STREAM_SOURCES: Record<string, 'logs' | 'events' | 'rum' | 'other'> = {
  logs_stream: 'logs',
  event_stream: 'events',
  rum_stream: 'rum',
  audit_stream: 'other',
};

const STREAM_NAMES: Record<string, string> = {
  logs_transaction_stream: 'Log transaction',
  logs_pattern_stream: 'Log pattern',
  logs_issue_stream: 'Log issue',
  issue_stream: 'Error tracking',
  apm_issue_stream: 'APM issue',
  trace_stream: 'Trace',
  ci_pipeline_stream: 'CI pipeline',
  ci_test_stream: 'CI test',
  incident_stream: 'Incident',
  llm_observability_stream: 'LLM observability',
  product_analytics_stream: 'Product analytics',
};

/** The data source of a list_stream, or why it cannot be read. */
export function listStreamSource(
  dataSource: string | undefined,
): { source: 'logs' | 'events' | 'rum' | 'other' } | { reason: string } {
  const source = dataSource ? STREAM_SOURCES[dataSource] : undefined;
  if (source) return { source };
  const name =
    (dataSource && STREAM_NAMES[dataSource]) ||
    prettyType((dataSource ?? 'This').replace(/_stream$/, ''));
  return { reason: `${name} streams cannot be read through the Datadog API.` };
}

const MESSAGE_FIELDS = new Set(['message', 'content', 'details', 'title', 'text']);
const HIDDEN_FIELDS = new Set(['timestamp', 'time', 'date', 'status_line', 'volume']);

function streamColumns(fields: string[], source: string): { key: string; label: string }[] {
  const seen = new Set<string>();
  const columns: { key: string; label: string }[] = [];
  for (const field of fields) {
    if (!field || HIDDEN_FIELDS.has(field) || MESSAGE_FIELDS.has(field) || seen.has(field))
      continue;
    if (source === 'events' && (field === 'status' || field === 'source')) continue;
    seen.add(field);
    columns.push({ key: field, label: fieldLabel(field) });
  }
  return columns;
}

function rectOf(layout: RawWidget['layout']): Rect | undefined {
  if (!isObject(layout)) return undefined;
  const x = num(layout.x);
  const y = num(layout.y);
  const w = num(layout.width);
  const h = num(layout.height);
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  return { x, y, w, h };
}

/** Places widgets that carry no layout (auto-reflow dashboards) in a 12-column flow. */
function flowLayout(rawWidgets: RawWidget[]): (Rect | undefined)[] {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return rawWidgets.map((raw) => {
    const own = rectOf(raw.layout);
    if (own) return own;
    const type = str(raw.definition?.type) ?? '';
    let [w, h] = defaultSize(type);
    if (type === 'group') {
      w = 12;
      const children = Array.isArray(raw.definition?.widgets) ? raw.definition!.widgets! : [];
      const rects = flowLayout(children);
      h = 1 + Math.max(0, ...rects.map((r) => (r ? r.y + r.h : 0)));
    }
    if (x + w > 12) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    const rect = { x, y, w, h };
    x += w;
    rowHeight = Math.max(rowHeight, h);
    return rect;
  });
}

function bounds(widgets: BoardWidget[]): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const widget of widgets) {
    width = Math.max(width, widget.rect.x + widget.rect.w);
    height = Math.max(height, widget.rect.y + widget.rect.h);
  }
  return { width, height };
}

function readingOrder(a: BoardWidget, b: BoardWidget): number {
  return a.rect.y - b.rect.y || a.rect.x - b.rect.x;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function requestPalette(definition: RawDefinition): string | undefined {
  const style = isObject(definition.style) ? definition.style : undefined;
  if (style && str(style.palette)) return str(style.palette);
  for (const request of requestList(definition)) {
    if (request.style?.palette) return request.style.palette;
    for (const formula of request.formulas ?? []) {
      if (formula.style?.palette) return formula.style.palette;
    }
  }
  return undefined;
}

/** Toplists rank one series, so a categorical palette means its first hue. */
function singleHue(value: Palette): Palette {
  return value === 'categorical' ? 'blue' : value;
}

function unsupported(base: Base, reason: string): BoardWidget {
  return { ...base, type: 'unsupported', needsData: false, spec: { reason } };
}

/** Builds one widget. `children` is filled for groups by the caller. */
function toWidget(definition: RawDefinition, base: Base): BoardWidget {
  const type = base.sourceType;
  const requests = requestList(definition);
  const first = requests[0];

  switch (type) {
    case 'timeseries':
      return {
        ...base,
        type: 'timeseries',
        needsData: true,
        spec: {
          showLegend: bool(definition.show_legend, true),
          yAxis: axis(definition.yaxis),
          markers: markers(definition.markers),
        },
      };

    case 'query_value': {
      const background = isObject(definition.timeseries_background)
        ? definition.timeseries_background
        : undefined;
      const backgroundType = str(background?.type);
      const precision = num(definition.precision);
      const customUnit = str(definition.custom_unit)?.trim();
      return {
        ...base,
        type: 'value',
        needsData: true,
        spec: {
          ...(precision !== undefined ? { precision } : {}),
          autoscale: bool(definition.autoscale, true),
          ...(customUnit ? { customUnit } : {}),
          align: align(definition.text_align, 'center'),
          trend:
            backgroundType === 'bars'
              ? 'bars'
              : backgroundType === 'area'
                ? 'area'
                : backgroundType === 'line'
                  ? 'line'
                  : 'none',
        },
      };
    }

    case 'alert_value': {
      const precision = num(definition.precision);
      const unitName = str(definition.unit)?.trim();
      return {
        ...base,
        type: 'value',
        needsData: true,
        spec: {
          ...(precision !== undefined ? { precision } : {}),
          autoscale: true,
          ...(unitName && unitName !== 'auto' ? { customUnit: unitName } : {}),
          align: align(definition.text_align, 'center'),
          trend: 'none',
        },
      };
    }

    case 'alert_graph':
      if (definition.viz_type === 'toplist') {
        return { ...base, type: 'toplist', needsData: true, spec: { palette: 'blue' } };
      }
      return {
        ...base,
        type: 'timeseries',
        needsData: true,
        spec: { showLegend: true, yAxis: axis(undefined), markers: [] },
      };

    case 'toplist':
    case 'bar_chart': {
      if (!first) return unsupported(base, unsupportedReason(type));
      return {
        ...base,
        type: 'toplist',
        needsData: true,
        // Datadog paints toplist bars in one color unless a palette says otherwise.
        spec: { palette: singleHue(palette(requestPalette(definition), 'blue')) },
      };
    }

    case 'query_table':
      return { ...base, type: 'table', needsData: true, spec: {} };

    case 'heatmap':
      return {
        ...base,
        type: 'heatmap',
        needsData: true,
        spec: {
          palette: palette(requestPalette(definition), 'blue'),
          yAxis: axis(definition.yaxis),
        },
      };

    case 'distribution':
      return {
        ...base,
        type: 'distribution',
        needsData: true,
        spec: { palette: palette(requestPalette(definition), 'blue') },
      };

    case 'change': {
      const compare = compareOffset(first?.compare_to);
      return {
        ...base,
        type: 'change',
        needsData: true,
        spec: {
          compareLabel: compare.label,
          increaseGood: first?.increase_good !== false,
          showAbsolute: first?.change_type === 'absolute',
        },
      };
    }

    case 'sunburst':
    case 'pie': {
      const legend = isObject(definition.legend) ? str(definition.legend.type) : undefined;
      return {
        ...base,
        type: 'pie',
        needsData: true,
        spec: { showLegend: legend !== 'none', palette: palette(requestPalette(definition)) },
      };
    }

    case 'treemap':
      return {
        ...base,
        type: 'treemap',
        needsData: true,
        spec: { palette: palette(requestPalette(definition)) },
      };

    case 'geomap': {
      const style = isObject(definition.style) ? definition.style : {};
      const view = isObject(definition.view) ? definition.view : {};
      return {
        ...base,
        type: 'geomap',
        needsData: true,
        spec: {
          palette: palette(style.palette, 'blue'),
          flip: style.palette_flip === true,
          focus: str(view.focus) ?? 'WORLD',
        },
      };
    }

    case 'hostmap': {
      const style = isObject(definition.style) ? definition.style : {};
      return {
        ...base,
        type: 'hostmap',
        needsData: true,
        spec: {
          palette: palette(style.palette, 'green'),
          flip: style.palette_flip === true,
          nodeLabel: str(definition.node_type) === 'container' ? 'container' : 'host',
        },
      };
    }

    case 'list_stream': {
      const query = isObject(first?.query) ? first.query : {};
      const found = listStreamSource(str(query.data_source));
      if ('reason' in found) return unsupported(base, found.reason);
      const fields = (first?.columns ?? []).map((column) => str(column?.field) ?? '');
      const hasMessage =
        found.source === 'events' ||
        fields.some((field) => MESSAGE_FIELDS.has(field)) ||
        fields.length === 0;
      return {
        ...base,
        type: 'stream',
        needsData: true,
        spec: {
          source: found.source,
          columns: streamColumns(fields, found.source),
          showMessage: hasMessage,
        },
      };
    }

    case 'log_stream': {
      const fields = Array.isArray(definition.columns)
        ? definition.columns.filter((field): field is string => typeof field === 'string')
        : [];
      return {
        ...base,
        type: 'stream',
        needsData: true,
        spec: {
          source: 'logs',
          columns: streamColumns(fields, 'logs'),
          showMessage: definition.show_message_column !== false,
        },
      };
    }

    case 'event_stream':
    case 'event_timeline':
      return {
        ...base,
        type: 'stream',
        needsData: true,
        spec: { source: 'events', columns: [], showMessage: true },
      };

    case 'manage_status': {
      const format = str(definition.display_format);
      return {
        ...base,
        type: 'monitors',
        needsData: true,
        spec: {
          display: format === 'list' ? 'list' : format === 'countsAndList' ? 'both' : 'counts',
          // Combined lists each group of a multi-alert monitor, so it reads as groups.
          unit: str(definition.summary_type) === 'monitors' ? 'monitors' : 'groups',
          // Datadog's hide_zero_counts hides count figures of zero, which the
          // monitors body always does. Datadog has no setting that hides OK monitors.
          hideOk: false,
          emphasis: str(definition.color_preference) === 'text' ? 'text' : 'fill',
        },
      };
    }

    case 'slo':
      return { ...base, type: 'slo', needsData: true, spec: { list: false } };

    case 'slo_list':
      return { ...base, type: 'slo', needsData: true, spec: { list: true } };

    case 'check_status': {
      const tags = Array.isArray(definition.tags)
        ? definition.tags.filter((tag): tag is string => typeof tag === 'string')
        : [];
      const group = str(definition.group);
      return {
        ...base,
        type: 'check',
        needsData: true,
        spec: {
          check: str(definition.check) ?? '',
          scope: group ?? (tags.length > 0 ? tags.join(', ') : '*'),
        },
      };
    }

    case 'note': {
      const background = swatch(definition.background_color);
      return {
        ...base,
        type: 'note',
        needsData: false,
        spec: {
          markdown: str(definition.content) ?? '',
          ...(background ? { swatch: background } : {}),
          size: relativeSize(definition.font_size),
          align: align(definition.text_align, 'left'),
          valign: valign(definition.vertical_align),
          padded: definition.has_padding !== false,
        },
      };
    }

    case 'free_text': {
      const color = str(definition.color);
      return {
        ...base,
        type: 'text',
        needsData: false,
        spec: {
          text: str(definition.text) ?? '',
          size: relativeSize(definition.font_size),
          align: align(definition.text_align, 'left'),
          ...(color ? { color } : {}),
        },
      };
    }

    case 'image': {
      const url = str(definition.url) ?? '';
      const urlDark = str(definition.url_dark_theme);
      const sizing = str(definition.sizing);
      const fit =
        sizing === 'cover' || sizing === 'zoom'
          ? 'cover'
          : sizing === 'fill'
            ? 'fill'
            : sizing === 'none' || sizing === 'center'
              ? 'none'
              : 'contain';
      return {
        ...base,
        type: 'image',
        needsData: false,
        spec: { url, ...(urlDark ? { urlDark } : {}), fit },
      };
    }

    default:
      return unsupported(base, unsupportedReason(type));
  }
}

function widgetId(raw: RawWidget, path: number[], used: Set<string>): string {
  let id =
    typeof raw.id === 'number' || (typeof raw.id === 'string' && raw.id !== '')
      ? String(raw.id)
      : `w${path.join('-')}`;
  if (used.has(id)) {
    let n = 2;
    while (used.has(`${id}-${n}`)) n += 1;
    id = `${id}-${n}`;
  }
  used.add(id);
  return id;
}

function normalizeList(
  rawWidgets: RawWidget[],
  path: number[],
  used: Set<string>,
  entries: Map<string, WidgetEntry>,
  ordered: boolean,
): BoardWidget[] {
  const rects = flowLayout(rawWidgets);
  const out: BoardWidget[] = [];
  rawWidgets.forEach((raw, index) => {
    if (!isObject(raw) || !isObject(raw.definition)) return;
    const definition = raw.definition as RawDefinition;
    const sourceType = str(definition.type) ?? 'unknown';
    const id = widgetId(raw, [...path, index], used);
    const title = str(definition.title)?.trim();
    const pinned = pinnedSpan(definition.time);
    const base: Base = {
      id,
      sourceType,
      ...(title ? { title } : {}),
      rect: rects[index] ?? { x: 0, y: 0, w: 4, h: 2 },
      ...(pinned ? { pinnedTimeframe: pinned.label } : {}),
    };
    let widget: BoardWidget;
    if (sourceType === 'group') {
      const childList = Array.isArray(definition.widgets) ? definition.widgets : [];
      const freeGroup = !ordered || str(definition.layout_type) === 'free';
      const children = normalizeList(childList, [...path, index], used, entries, !freeGroup);
      if (!freeGroup && children.length > 0) {
        // Children pack up inside the group, and the group fits them under its title row.
        const rects = compactRects(children.map((child) => child.rect));
        children.forEach((child, i) => (child.rect = rects[i]!));
        base.rect = { ...base.rect, h: 1 + bounds(children).height };
      }
      children.sort(readingOrder);
      const background = swatch(definition.background_color);
      const size = bounds(children);
      widget = {
        ...base,
        type: 'group',
        needsData: false,
        spec: {
          ...(background ? { swatch: background } : {}),
          showTitle: definition.show_title !== false,
          columns: str(definition.layout_type) === 'free' ? Math.max(size.width, 1) : 12,
          rows: size.height,
        },
        children,
      };
    } else {
      widget = toWidget(definition, base);
    }
    entries.set(id, { widget, raw, definition });
    out.push(widget);
  });
  return out;
}

/** The dashboard's tabs and, for each, the raw ids of its widgets. */
function readTabs(raw: RawDashboard): { tab: BoardTab; members: string[] }[] {
  if (!Array.isArray(raw.tabs)) return [];
  const used = new Set<string>();
  return raw.tabs.filter(isObject).map((tab, index) => {
    let id = str(tab.id) ?? (typeof tab.id === 'number' ? String(tab.id) : `tab-${index + 1}`);
    while (used.has(id)) id = `${id}-${index + 1}`;
    used.add(id);
    const name = str(tab.name)?.trim() || `Tab ${index + 1}`;
    const members = Array.isArray(tab.widget_ids)
      ? tab.widget_ids
          .filter((w): w is string | number => typeof w === 'string' || typeof w === 'number')
          .map(String)
      : [];
    return { tab: { id, name }, members };
  });
}

/**
 * Assigns top-level widgets to tabs and, on an ordered board, packs each tab
 * (or the whole board when it has no tabs) the way Datadog does, from row 0.
 */
function arrange(
  widgets: BoardWidget[],
  entries: Map<string, WidgetEntry>,
  tabs: { tab: BoardTab; members: string[] }[],
  ordered: boolean,
): BoardWidget[] {
  const lists: BoardWidget[][] = tabs.length > 0 ? tabs.map(() => []) : [[]];
  if (tabs.length > 0) {
    const rawId = (w: BoardWidget) => {
      const id = entries.get(w.id)?.raw.id;
      return typeof id === 'number' || typeof id === 'string' ? String(id) : undefined;
    };
    const position = new Map<string, [number, number]>();
    tabs.forEach(({ members }, t) =>
      members.forEach((member, i) => {
        if (!position.has(member)) position.set(member, [t, i]);
      }),
    );
    const placed = widgets.map((w, index) => {
      const id = rawId(w);
      const [tab, at] = (id !== undefined && position.get(id)) || [0, Infinity];
      return { w, tab, at, index };
    });
    placed.sort((a, b) => a.tab - b.tab || a.at - b.at || a.index - b.index);
    for (const { w, tab } of placed) {
      w.tabId = tabs[tab]!.tab.id;
      lists[tab]!.push(w);
    }
  } else {
    lists[0]!.push(...widgets);
  }
  if (ordered) {
    for (const list of lists) {
      const rects = compactRects(list.map((w) => w.rect));
      list.forEach((w, i) => (w.rect = rects[i]!));
    }
  }
  return lists.flatMap((list) => [...list].sort(readingOrder));
}

/** Turns a Datadog dashboard definition into a Board, with an index of every widget. */
export function indexDashboard(raw: RawDashboard, id?: string): NormalizedDashboard {
  const entries = new Map<string, WidgetEntry>();
  const layout = raw.layout_type === 'free' ? 'free' : 'ordered';
  const tabs = readTabs(raw);
  const widgets = arrange(
    normalizeList(
      Array.isArray(raw.widgets) ? raw.widgets : [],
      [],
      new Set(),
      entries,
      layout === 'ordered',
    ),
    entries,
    tabs,
    layout === 'ordered',
  );
  const size = bounds(widgets);
  const defaults = isObject(raw.default_timeframe) ? raw.default_timeframe : undefined;
  const defaultTimeframe =
    defaults?.type === 'live' ? liveSpan(defaults.unit, defaults.value) : undefined;
  const variables: TemplateVariable[] = templateVariables(raw.template_variables);
  const description = str(raw.description)?.trim();
  const board: Board = {
    id: id ?? str(raw.id) ?? '',
    title: str(raw.title)?.trim() || 'Untitled dashboard',
    ...(description ? { description } : {}),
    layout,
    columns: layout === 'ordered' ? 12 : Math.max(size.width, 1),
    rows: size.height,
    widgets,
    templateVariables: variables,
    ...(tabs.length > 0 ? { tabs: tabs.map(({ tab }) => tab) } : {}),
    ...(defaultTimeframe ? { defaultTimeframe } : {}),
  };
  return { board, entries };
}

/** Turns a Datadog dashboard definition into a Board. Pure. */
export function normalizeDashboard(raw: RawDashboard, id?: string): Board {
  return indexDashboard(raw, id).board;
}
export { compactRects } from './compact';
