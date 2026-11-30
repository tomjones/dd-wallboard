import { describe, expect, it } from 'vitest';
import type { BoardWidget, WidgetOf, WidgetType } from '../../src/shared/model';
import { normalizeDashboard } from '../../src/server/board/normalize';
import { EVERY_TYPE_DASHBOARD, ORDERED_DASHBOARD } from './fixtures';

function flat(widgets: BoardWidget[]): BoardWidget[] {
  return widgets.flatMap((widget) =>
    widget.type === 'group' ? [widget, ...flat(widget.children)] : [widget],
  );
}

function find<T extends WidgetType>(widgets: BoardWidget[], id: string, type: T): WidgetOf<T> {
  const widget = flat(widgets).find((candidate) => candidate.id === id);
  expect(widget?.type).toBe(type);
  return widget as WidgetOf<T>;
}

describe('normalizeDashboard: board', () => {
  const board = normalizeDashboard(ORDERED_DASHBOARD as never, 'lmn-abc-001');

  it('reads the title, layout and grid size', () => {
    expect(board.id).toBe('lmn-abc-001');
    expect(board.title).toBe('Lumen Parcel depots');
    expect(board.description).toBe('Scans, deliveries and depot health.');
    expect(board.layout).toBe('ordered');
    expect(board.columns).toBe(12);
    expect(board.rows).toBe(26);
  });

  it('sorts widgets top to bottom, then left to right', () => {
    const order = board.widgets.map((widget) => widget.id);
    expect(order.slice(0, 3)).toEqual(['101', '302', '301']);
    const group = board.widgets[0] as WidgetOf<'group'>;
    expect(group.children.map((child) => child.id)).toEqual(['202', 'w0-2', '201']);
  });

  it('reads template variables from default, defaults, prefix and available values', () => {
    expect(board.templateVariables).toEqual([
      { name: 'depot', prefix: 'depot', defaults: ['*'], availableValues: ['north', 'south'] },
      { name: 'region', prefix: '@region', defaults: ['east', 'west'] },
      { name: 'free', defaults: ['*'] },
    ]);
  });

  it('builds a group with its swatch and its own grid', () => {
    const group = find(board.widgets, '101', 'group');
    expect(group.rect).toEqual({ x: 0, y: 0, w: 12, h: 5 });
    expect(group.spec).toEqual({
      swatch: { hue: 'blue', vivid: true },
      showTitle: true,
      columns: 12,
      rows: 4,
    });
    expect(group.needsData).toBe(false);
  });

  it('fills a timeseries spec: legend, y-axis, markers and a pinned span', () => {
    const widget = find(board.widgets, '201', 'timeseries');
    expect(widget.pinnedTimeframe).toBe('1w');
    expect(widget.spec.showLegend).toBe(false);
    expect(widget.spec.yAxis).toEqual({ min: 0, scale: 'log', includeZero: false, label: 'scans' });
    expect(widget.spec.markers).toEqual([
      { value: 500, label: 'Ceiling', level: 'critical', dashed: true },
      { value: 100, to: 200, level: 'warning', dashed: false },
      { value: 1000, level: 'good', dashed: false },
    ]);
  });

  it('fills a value spec', () => {
    const widget = find(board.widgets, '202', 'value');
    expect(widget.sourceType).toBe('query_value');
    expect(widget.spec).toEqual({
      precision: 1,
      autoscale: false,
      customUnit: 'parcels',
      align: 'left',
      trend: 'area',
    });
  });

  it('gives a widget without an id a path-based id, and fills a note', () => {
    const widget = find(board.widgets, 'w0-2', 'note');
    expect(widget.spec).toEqual({
      markdown: '## Depots\nAll times are local.',
      swatch: { hue: 'yellow', vivid: false },
      size: 1.33,
      align: 'center',
      valign: 'bottom',
      padded: false,
    });
  });

  it('maps streams, with columns and message visibility', () => {
    const logs = find(board.widgets, '402', 'stream');
    expect(logs.spec).toEqual({
      source: 'logs',
      columns: [
        { key: 'service', label: 'Service' },
        { key: '@usr.id', label: 'User ID' },
        { key: '@http.status_code', label: 'Status code' },
      ],
      showMessage: false,
    });
    const logStream = find(board.widgets, '409', 'stream');
    expect(logStream.spec).toEqual({
      source: 'logs',
      columns: [
        { key: 'host', label: 'Host' },
        { key: '@duration', label: 'Duration' },
      ],
      showMessage: false,
    });
    expect(find(board.widgets, '410', 'stream').spec).toEqual({
      source: 'events',
      columns: [],
      showMessage: true,
    });
  });

  it('marks list streams with no public API unsupported', () => {
    const widget = find(board.widgets, '403', 'unsupported');
    expect(widget.spec.reason).toBe(
      'Log transaction streams cannot be read through the Datadog API.',
    );
    expect(widget.needsData).toBe(false);
  });

  it('fills manage_status from display format, summary type and color preference', () => {
    // hide_zero_counts is set on this fixture; zero counts are always hidden, OK monitors never.
    expect(find(board.widgets, '404', 'monitors').spec).toEqual({
      display: 'both',
      unit: 'monitors',
      hideOk: false,
      emphasis: 'fill',
    });
  });

  it('fills hostmap, geomap, check and change specs', () => {
    expect(find(board.widgets, '407', 'hostmap').spec).toEqual({
      palette: 'warm',
      flip: true,
      nodeLabel: 'host',
    });
    expect(find(board.widgets, '408', 'geomap').spec).toEqual({
      palette: 'blue',
      flip: false,
      focus: 'WORLD',
    });
    expect(find(board.widgets, '406', 'check').spec).toEqual({
      check: 'datadog.agent.up',
      scope: 'host:depot-north-1',
    });
    expect(find(board.widgets, '415', 'change').spec).toEqual({
      compareLabel: 'a day before',
      increaseGood: false,
      showAbsolute: true,
    });
  });

  it('marks a funnel unsupported with a plain sentence', () => {
    expect(find(board.widgets, '401', 'unsupported').spec.reason).toBe(
      'Funnel widgets cannot be read through the Datadog API.',
    );
  });
});

describe('normalizeDashboard: every widget type', () => {
  const board = normalizeDashboard(EVERY_TYPE_DASHBOARD as never);
  const byType = new Map(board.widgets.map((widget) => [widget.sourceType, widget]));
  const typeOf = (source: string) => byType.get(source)?.type;

  it('uses the bounding box of a free layout', () => {
    expect(board.layout).toBe('free');
    expect(board.columns).toBe(198);
    expect(board.rows).toBe(38);
    expect(board.id).toBe('lmn-abc-002');
  });

  it.each([
    ['timeseries', 'timeseries'],
    ['query_value', 'value'],
    ['toplist', 'toplist'],
    ['query_table', 'table'],
    ['note', 'note'],
    ['free_text', 'text'],
    ['image', 'image'],
    ['group', 'group'],
    ['list_stream', 'stream'],
    ['log_stream', 'stream'],
    ['event_stream', 'stream'],
    ['event_timeline', 'stream'],
    ['manage_status', 'monitors'],
    ['slo', 'slo'],
    ['slo_list', 'slo'],
    ['check_status', 'check'],
    ['hostmap', 'hostmap'],
    ['geomap', 'geomap'],
    ['heatmap', 'heatmap'],
    ['distribution', 'distribution'],
    ['change', 'change'],
    ['sunburst', 'pie'],
    ['pie', 'pie'],
    ['treemap', 'treemap'],
    ['alert_graph', 'timeseries'],
    ['alert_value', 'value'],
    ['bar_chart', 'toplist'],
  ])('maps %s to %s', (source, type) => {
    expect(typeOf(source)).toBe(type);
  });

  it.each([
    ['funnel', 'Funnel widgets cannot be read through the Datadog API.'],
    ['scatterplot', 'Scatter plot widgets are not supported on the wallboard.'],
    ['servicemap', 'Service map widgets cannot be read through the Datadog API.'],
    ['topology_map', 'Topology map widgets cannot be read through the Datadog API.'],
    ['trace_service', 'Service summary widgets cannot be read through the Datadog API.'],
    ['iframe', 'Embedded web pages are not shown on the wallboard.'],
    ['powerpack', 'Powerpack widgets cannot be shown yet; copy their widgets into the dashboard.'],
    ['split_group', 'Split graph widgets are not supported on the wallboard.'],
    ['run_workflow', 'Run workflow widgets are buttons, which a wallboard cannot press.'],
    ['sankey', 'Sankey widgets cannot be read through the Datadog API.'],
    ['wildcard', 'Wildcard widgets are not supported on the wallboard.'],
    ['something_new', 'Something new widgets are not supported on the wallboard.'],
  ])('marks %s unsupported', (source, reason) => {
    const widget = byType.get(source);
    expect(widget?.type).toBe('unsupported');
    expect(widget?.type === 'unsupported' && widget.spec.reason).toBe(reason);
  });

  it('fills text, image, pie, heatmap, distribution and slo specs', () => {
    expect(byType.get('free_text')?.spec).toEqual({
      text: 'Big',
      size: 3.2,
      align: 'right',
      color: '#4d4d4d',
    });
    expect(byType.get('image')?.spec).toEqual({
      url: 'https://example.com/a.png',
      urlDark: 'https://example.com/b.png',
      fit: 'cover',
    });
    expect(byType.get('sunburst')?.spec).toEqual({ showLegend: false, palette: 'semantic' });
    expect(byType.get('heatmap')?.spec).toMatchObject({ palette: 'purple' });
    expect(byType.get('distribution')?.spec).toEqual({ palette: 'orange' });
    expect(byType.get('slo')?.spec).toEqual({ list: false });
    expect(byType.get('slo_list')?.spec).toEqual({ list: true });
    expect(byType.get('change')?.spec).toMatchObject({ compareLabel: 'a week before' });
    expect(byType.get('manage_status')?.spec).toEqual({
      display: 'list',
      unit: 'groups',
      hideOk: false,
      emphasis: 'text',
    });
    expect(byType.get('alert_value')?.spec).toEqual({
      precision: 2,
      autoscale: true,
      customUnit: 'ms',
      align: 'right',
      trend: 'none',
    });
    expect(byType.get('hostmap')?.spec).toMatchObject({ nodeLabel: 'container' });
    expect(byType.get('check_status')?.spec).toEqual({
      check: 'http.can_connect',
      scope: 'instance:web',
    });
    expect(byType.get('list_stream')?.spec).toEqual({
      source: 'rum',
      columns: [],
      showMessage: true,
    });
  });

  it('says which widgets need data', () => {
    for (const widget of board.widgets) {
      const staticTypes = ['note', 'text', 'image', 'group', 'unsupported'];
      expect(widget.needsData).toBe(!staticTypes.includes(widget.type));
    }
  });
});

describe('normalizeDashboard: layouts', () => {
  it('flows widgets without a layout into a 12-column grid', () => {
    const board = normalizeDashboard({
      title: 'Auto',
      layout_type: 'ordered',
      reflow_type: 'auto',
      widgets: [
        { id: 1, definition: { type: 'timeseries', requests: [] } },
        { id: 2, definition: { type: 'timeseries', requests: [] } },
        { id: 3, definition: { type: 'timeseries', requests: [] } },
        { id: 4, definition: { type: 'query_value', requests: [] } },
      ],
    });
    expect(board.widgets.map((widget) => widget.rect)).toEqual([
      { x: 0, y: 0, w: 4, h: 2 },
      { x: 4, y: 0, w: 4, h: 2 },
      { x: 8, y: 0, w: 4, h: 2 },
      { x: 0, y: 2, w: 2, h: 2 },
    ]);
    expect(board.rows).toBe(4);
  });

  it('keeps ids unique and names an untitled dashboard', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [
        {
          id: 5,
          layout: { x: 0, y: 0, width: 2, height: 2 },
          definition: { type: 'note', content: '' },
        },
        {
          id: 5,
          layout: { x: 2, y: 0, width: 2, height: 2 },
          definition: { type: 'note', content: '' },
        },
      ],
    });
    expect(board.title).toBe('Untitled dashboard');
    expect(board.widgets.map((widget) => widget.id)).toEqual(['5', '5-2']);
  });

  it('labels other pinned spans', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [
        {
          id: 1,
          layout: { x: 0, y: 0, width: 2, height: 2 },
          definition: { type: 'timeseries', time: { live_span: 'week_to_date' } },
        },
        {
          id: 2,
          layout: { x: 2, y: 0, width: 2, height: 2 },
          definition: { type: 'timeseries', time: { type: 'live', unit: 'hour', value: 6 } },
        },
        {
          id: 3,
          layout: { x: 4, y: 0, width: 2, height: 2 },
          definition: { type: 'timeseries', time: {} },
        },
      ],
    });
    expect(board.widgets.map((widget) => widget.pinnedTimeframe)).toEqual([
      'Week to date',
      '6h',
      undefined,
    ]);
  });
});

describe('normalizeDashboard: tabs and packing', () => {
  const tile = (id: number, x: number, y: number, width: number, height: number) => ({
    id,
    definition: { type: 'query_value', title: `Tile ${id}`, requests: [] },
    layout: { x, y, width, height },
  });
  const section = (id: number, y: number, children: ReturnType<typeof tile>[]) => ({
    id,
    definition: {
      type: 'group',
      title: `Section ${id}`,
      layout_type: 'ordered',
      widgets: children,
    },
    layout: {
      x: 0,
      y,
      width: 12,
      height: 1 + Math.max(...children.map((c) => c.layout.y + c.layout.height)),
    },
  });
  const rects = (board: ReturnType<typeof normalizeDashboard>) =>
    Object.fromEntries(board.widgets.map((w) => [w.id, [w.tabId, w.rect.y, w.rect.h]]));

  it('stacks top-level widgets that all sit at row 0, in tab order', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [
        section(1, 0, [tile(11, 0, 0, 12, 2)]),
        section(2, 0, [tile(21, 0, 0, 12, 1)]),
        section(3, 0, [tile(31, 0, 0, 12, 3)]),
      ],
      tabs: [{ id: 'a', name: 'Everything', widget_ids: [3, 1, 2] }],
    } as never);
    expect(board.tabs).toEqual([{ id: 'a', name: 'Everything' }]);
    expect(rects(board)).toEqual({ '3': ['a', 0, 4], '1': ['a', 4, 3], '2': ['a', 7, 2] });
    expect(board.widgets.map((w) => w.id)).toEqual(['3', '1', '2']);
    expect(board.rows).toBe(9);
  });

  it('starts each tab at the top when rows restart per tab', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [tile(1, 0, 0, 12, 2), tile(2, 0, 2, 12, 2), tile(3, 0, 0, 12, 5)],
      tabs: [
        { id: 'a', name: 'First', widget_ids: [1, 2] },
        { id: 'b', name: 'Second', widget_ids: [3] },
      ],
    } as never);
    expect(rects(board)).toEqual({ '1': ['a', 0, 2], '2': ['a', 2, 2], '3': ['b', 0, 5] });
    expect(board.rows).toBe(5);
  });

  it('packs a tab whose rows continue from the tab before, with a leading offset', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [
        tile(1, 0, 3, 12, 3),
        tile(2, 0, 6, 12, 2),
        tile(3, 0, 11, 12, 4),
        tile(4, 0, 15, 12, 2),
      ],
      tabs: [
        { id: 'a', name: 'First', widget_ids: [1, 2] },
        { id: 'b', name: 'Second', widget_ids: [3, 4] },
      ],
    } as never);
    expect(rects(board)).toEqual({
      '1': ['a', 0, 3],
      '2': ['a', 3, 2],
      '3': ['b', 0, 4],
      '4': ['b', 4, 2],
    });
  });

  it('keeps side-by-side widgets side by side and fills gaps upward', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [
        tile(1, 0, 4, 6, 2),
        tile(2, 6, 4, 6, 3),
        tile(3, 0, 9, 6, 1),
        tile(4, 0, 9, 12, 1),
      ],
    } as never);
    const at = Object.fromEntries(board.widgets.map((w) => [w.id, w.rect]));
    expect(at['1']).toEqual({ x: 0, y: 0, w: 6, h: 2 });
    expect(at['2']).toEqual({ x: 6, y: 0, w: 6, h: 3 });
    // Under the shorter tile, beside the taller one.
    expect(at['3']).toEqual({ x: 0, y: 2, w: 6, h: 1 });
    expect(at['4']).toEqual({ x: 0, y: 3, w: 12, h: 1 });
    expect(board.tabs).toBeUndefined();
  });

  it('packs the children of a group and fits the group to them', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [section(1, 0, [tile(11, 0, 0, 6, 2), tile(12, 0, 0, 6, 3), tile(13, 6, 0, 6, 1)])],
    } as never);
    const group = board.widgets[0] as WidgetOf<'group'>;
    const at = Object.fromEntries(group.children.map((w) => [w.id, w.rect]));
    expect(at['11']).toEqual({ x: 0, y: 0, w: 6, h: 2 });
    expect(at['13']).toEqual({ x: 6, y: 0, w: 6, h: 1 });
    expect(at['12']).toEqual({ x: 0, y: 2, w: 6, h: 3 });
    expect(group.rect.h).toBe(6);
    expect(group.spec.rows).toBe(5);
  });

  it('puts a widget that no tab lists on the first tab', () => {
    const board = normalizeDashboard({
      layout_type: 'ordered',
      widgets: [tile(1, 0, 0, 12, 2), tile(2, 0, 0, 12, 2), tile(3, 0, 0, 12, 2)],
      tabs: [
        { id: 'a', name: 'First', widget_ids: [1] },
        { id: 'b', name: 'Second', widget_ids: [2] },
      ],
    } as never);
    expect(rects(board)).toEqual({ '1': ['a', 0, 2], '3': ['a', 2, 2], '2': ['b', 0, 2] });
  });

  it('reads a live default timeframe', () => {
    const read = (default_timeframe: unknown) =>
      normalizeDashboard({ layout_type: 'ordered', widgets: [], default_timeframe } as never)
        .defaultTimeframe;
    expect(read({ type: 'live', unit: 'week', value: 2 })).toEqual({
      ms: 14 * 86_400_000,
      label: 'Past 2 weeks',
      short: '2w',
    });
    expect(read({ type: 'live', unit: 'day', value: 1 })).toEqual({
      ms: 86_400_000,
      label: 'Past day',
      short: '1d',
    });
    expect(read({ type: 'live', unit: 'minute', value: 30 })?.label).toBe('Past 30 minutes');
    expect(read({ type: 'fixed', from: 1, to: 2 })).toBeUndefined();
    expect(read(undefined)).toBeUndefined();
  });
});
