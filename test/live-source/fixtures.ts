/**
 * An invented dashboard for a fictional parcel company, Lumen Parcel. It holds
 * one widget of every kind the live source handles, in Datadog's JSON shapes.
 */

export const ORDERED_DASHBOARD = {
  id: 'lmn-abc-001',
  title: 'Lumen Parcel depots',
  description: 'Scans, deliveries and depot health.',
  layout_type: 'ordered',
  reflow_type: 'fixed',
  template_variables: [
    { name: 'depot', prefix: 'depot', default: '*', available_values: ['north', 'south'] },
    { name: 'region', prefix: '@region', defaults: ['east', 'west'] },
    { name: 'free', prefix: null, default: null },
  ],
  widgets: [
    {
      id: 101,
      layout: { x: 0, y: 0, width: 12, height: 5 },
      definition: {
        type: 'group',
        title: 'Headline',
        background_color: 'vivid_blue',
        layout_type: 'ordered',
        show_title: true,
        widgets: [
          {
            id: 201,
            layout: { x: 6, y: 0, width: 6, height: 4 },
            definition: {
              type: 'timeseries',
              title: 'Scans per minute',
              show_legend: false,
              yaxis: { include_zero: false, min: '0', max: 'auto', scale: 'log', label: 'scans' },
              markers: [
                { value: 'y = 500', display_type: 'error dashed', label: 'Ceiling' },
                { value: '100 < y < 200', display_type: 'warning solid' },
                { value: 'y = 1,000', display_type: 'ok bold' },
              ],
              time: { live_span: '1w' },
              requests: [
                {
                  response_format: 'timeseries',
                  display_type: 'bars',
                  style: { palette: 'warm', line_type: 'dashed', line_width: 'thick' },
                  queries: [
                    {
                      data_source: 'metrics',
                      name: 'a',
                      query: 'sum:parcel.scans{$depot,!depot:test} by {depot}.as_count()',
                    },
                  ],
                  formulas: [{ formula: 'a', alias: 'scans' }],
                },
              ],
            },
          },
          {
            id: 202,
            layout: { x: 0, y: 0, width: 3, height: 2 },
            definition: {
              type: 'query_value',
              title: 'Parcels late',
              precision: 1,
              autoscale: false,
              custom_unit: 'parcels',
              text_align: 'left',
              timeseries_background: { type: 'area' },
              requests: [
                {
                  response_format: 'scalar',
                  queries: [
                    {
                      data_source: 'metrics',
                      name: 'q',
                      query: 'sum:parcel.late{$depot}.as_count()',
                    },
                  ],
                  formulas: [{ formula: 'q' }],
                  conditional_formats: [
                    { comparator: '>', value: 10, palette: 'white_on_red' },
                    { comparator: '>', value: 0, palette: 'yellow_on_white' },
                    { comparator: '<=', value: 0, palette: 'white_on_green' },
                  ],
                },
              ],
            },
          },
          {
            layout: { x: 3, y: 0, width: 3, height: 2 },
            definition: {
              type: 'note',
              content: '## Depots\nAll times are local.',
              background_color: 'yellow',
              font_size: '20',
              text_align: 'center',
              vertical_align: 'bottom',
              has_padding: false,
            },
          },
        ],
      },
    },
    {
      id: 301,
      layout: { x: 6, y: 5, width: 6, height: 3 },
      definition: {
        type: 'toplist',
        title: 'Busiest depots',
        requests: [
          {
            response_format: 'scalar',
            queries: [
              {
                data_source: 'metrics',
                name: 'a',
                query: 'sum:parcel.scans{*} by {depot}.as_count()',
                aggregator: 'sum',
              },
            ],
            formulas: [{ formula: 'a', limit: { count: 2, order: 'desc' } }],
            conditional_formats: [{ comparator: '>', value: 900, palette: 'white_on_yellow' }],
          },
        ],
      },
    },
    {
      id: 302,
      layout: { x: 0, y: 5, width: 6, height: 3 },
      definition: {
        type: 'query_table',
        title: 'Depot latency',
        requests: [
          {
            response_format: 'scalar',
            queries: [
              {
                data_source: 'metrics',
                name: 'a',
                query: 'avg:parcel.handoff.latency{*} by {depot}',
                aggregator: 'avg',
              },
              {
                data_source: 'metrics',
                name: 'b',
                query: 'sum:parcel.errors{*} by {depot}.as_count()',
                aggregator: 'sum',
              },
            ],
            formulas: [
              {
                formula: 'a',
                alias: 'Latency',
                limit: { count: 10, order: 'asc' },
                conditional_formats: [{ comparator: '>', value: 300, palette: 'red_on_white' }],
              },
              {
                formula: 'b',
                alias: 'Errors',
                number_format: { unit: { type: 'canonical_unit', unit_name: 'error' } },
              },
            ],
          },
        ],
      },
    },
    {
      id: 401,
      layout: { x: 0, y: 8, width: 4, height: 4 },
      definition: {
        type: 'funnel',
        title: 'Checkout',
        requests: [
          { request_type: 'funnel', query: { data_source: 'rum', query_string: '', steps: [] } },
        ],
      },
    },
    {
      id: 402,
      layout: { x: 4, y: 8, width: 4, height: 4 },
      definition: {
        type: 'list_stream',
        title: 'Driver errors',
        requests: [
          {
            response_format: 'event_list',
            columns: [
              { field: 'status_line', width: 'auto' },
              { field: 'timestamp', width: 'auto' },
              { field: 'service', width: 'auto' },
              { field: '@usr.id', width: 'auto' },
              { field: '@http.status_code', width: 'auto' },
            ],
            query: {
              data_source: 'logs_stream',
              query_string: 'service:driver-app status:error $depot',
              indexes: ['main'],
              sort: { column: 'timestamp', order: 'desc' },
            },
          },
        ],
      },
    },
    {
      id: 403,
      layout: { x: 8, y: 8, width: 4, height: 4 },
      definition: {
        type: 'list_stream',
        title: 'Traces',
        requests: [
          {
            response_format: 'event_list',
            columns: [],
            query: { data_source: 'logs_transaction_stream', query_string: '' },
          },
        ],
      },
    },
    {
      id: 404,
      layout: { x: 0, y: 12, width: 4, height: 4 },
      definition: {
        type: 'manage_status',
        title: 'Depot monitors',
        query: 'tag:team:depots',
        summary_type: 'monitors',
        display_format: 'countsAndList',
        hide_zero_counts: true,
        color_preference: 'background',
        sort: 'status,asc',
      },
    },
    {
      id: 405,
      layout: { x: 4, y: 12, width: 4, height: 4 },
      definition: {
        type: 'slo_list',
        title: 'Objectives',
        requests: [{ request_type: 'slo_list', query: { query_string: 'team:depots', limit: 10 } }],
      },
    },
    {
      id: 406,
      layout: { x: 8, y: 12, width: 2, height: 2 },
      definition: {
        type: 'check_status',
        title: 'Agent',
        check: 'datadog.agent.up',
        grouping: 'check',
        group_by: [],
        tags: ['host:depot-north-1'],
      },
    },
    {
      id: 407,
      layout: { x: 10, y: 12, width: 2, height: 2 },
      definition: {
        type: 'hostmap',
        title: 'Scanner CPU',
        node_type: 'host',
        scope: ['env:prod'],
        group: ['depot'],
        style: { palette: 'green_to_orange', palette_flip: true },
        requests: { fill: { q: 'avg:system.cpu.user{*} by {host}' } },
      },
    },
    {
      id: 408,
      layout: { x: 0, y: 16, width: 6, height: 4 },
      definition: {
        type: 'geomap',
        title: 'Senders by country',
        style: { palette: 'hostmap_blues', palette_flip: false },
        view: { focus: 'WORLD' },
        requests: [
          {
            response_format: 'scalar',
            queries: [
              {
                data_source: 'rum',
                name: 'q',
                indexes: ['*'],
                compute: { aggregation: 'count' },
                search: { query: '@type:session' },
                group_by: [{ facet: '@geo.country_iso_code', limit: 250 }],
              },
            ],
            formulas: [{ formula: 'q' }],
          },
        ],
      },
    },
    {
      id: 409,
      layout: { x: 6, y: 16, width: 6, height: 4 },
      definition: {
        type: 'log_stream',
        title: 'Slow handoffs',
        query: 'service:handoff @duration:>1s',
        indexes: [],
        columns: ['host', '@duration'],
        show_message_column: false,
        sort: { column: 'time', order: 'desc' },
      },
    },
    {
      id: 410,
      layout: { x: 0, y: 20, width: 6, height: 3 },
      definition: { type: 'event_stream', title: 'Deploys', query: 'tags:deploy', event_size: 's' },
    },
    {
      id: 411,
      layout: { x: 6, y: 20, width: 3, height: 3 },
      definition: {
        type: 'timeseries',
        title: 'Legacy CPU',
        requests: [
          {
            q: 'avg:system.cpu.user{$depot} by {host}',
            display_type: 'line',
            metadata: [
              { expression: 'avg:system.cpu.user{depot:north,host:a}', alias_name: 'North A' },
            ],
          },
        ],
      },
    },
    {
      id: 412,
      layout: { x: 9, y: 20, width: 3, height: 3 },
      definition: {
        type: 'query_value',
        title: 'Legacy uptime',
        precision: 0,
        requests: [{ q: 'avg:parcel.uptime{*}' }],
      },
    },
    {
      id: 413,
      layout: { x: 0, y: 23, width: 6, height: 3 },
      definition: {
        type: 'timeseries',
        title: 'Handoff codes',
        requests: [
          {
            display_type: 'bars',
            log_query: {
              index: 'main',
              search: { query: 'service:handoff' },
              compute: { aggregation: 'count' },
              group_by: [
                {
                  facet: '@http.status_code',
                  limit: 5,
                  sort: { aggregation: 'count', order: 'desc' },
                },
              ],
            },
          },
        ],
      },
    },
    {
      id: 414,
      layout: { x: 6, y: 23, width: 3, height: 3 },
      definition: {
        type: 'toplist',
        title: 'Processes',
        requests: [{ process_query: { metric: 'process.stat.cpu.total_pct', filter_by: [] } }],
      },
    },
    {
      id: 415,
      layout: { x: 9, y: 23, width: 3, height: 3 },
      definition: {
        type: 'change',
        title: 'Scans vs yesterday',
        requests: [
          {
            response_format: 'scalar',
            queries: [
              {
                data_source: 'metrics',
                name: 'a',
                query: 'sum:parcel.scans{*} by {depot}.as_count()',
              },
            ],
            formulas: [{ formula: 'a' }],
            compare_to: 'day_before',
            change_type: 'absolute',
            increase_good: false,
            order_by: 'change',
            order_dir: 'desc',
          },
        ],
      },
    },
  ],
};

export const EVERY_TYPE_DASHBOARD = {
  id: 'lmn-abc-002',
  title: 'Every widget',
  layout_type: 'free',
  widgets: [
    ['timeseries', {}],
    ['query_value', {}],
    ['toplist', { requests: [{ q: 'avg:a{*}' }] }],
    ['query_table', {}],
    ['note', { content: 'hi' }],
    ['free_text', { text: 'Big', font_size: '48', color: '#4d4d4d', text_align: 'right' }],
    [
      'image',
      {
        url: 'https://example.com/a.png',
        url_dark_theme: 'https://example.com/b.png',
        sizing: 'zoom',
      },
    ],
    ['group', { widgets: [] }],
    [
      'list_stream',
      { requests: [{ query: { data_source: 'rum_stream', query_string: '' }, columns: [] }] },
    ],
    ['log_stream', {}],
    ['event_stream', {}],
    ['event_timeline', {}],
    ['manage_status', { display_format: 'list', summary_type: 'groups', color_preference: 'text' }],
    ['slo', { slo_id: 'abc', time_windows: ['7d'] }],
    ['slo_list', {}],
    ['check_status', { check: 'http.can_connect', group: 'instance:web' }],
    ['hostmap', { node_type: 'container' }],
    ['geomap', {}],
    ['heatmap', { requests: [{ q: 'avg:a{*}', style: { palette: 'purple' } }] }],
    ['distribution', { requests: [{ q: 'avg:a{*}', style: { palette: 'oranges' } }] }],
    ['change', { requests: [{ q: 'avg:a{*}', compare_to: 'week_before' }] }],
    [
      'sunburst',
      { legend: { type: 'none' }, requests: [{ q: 'avg:a{*}', style: { palette: 'semantic' } }] },
    ],
    ['pie', {}],
    ['treemap', {}],
    ['alert_graph', { alert_id: '7', viz_type: 'timeseries' }],
    ['alert_value', { alert_id: '7', precision: 2, unit: 'ms', text_align: 'right' }],
    ['bar_chart', { requests: [{ response_format: 'scalar', queries: [], formulas: [] }] }],
    ['funnel', {}],
    ['scatterplot', {}],
    ['servicemap', {}],
    ['topology_map', {}],
    ['trace_service', {}],
    ['iframe', { url: 'https://example.com' }],
    ['powerpack', {}],
    ['split_group', {}],
    ['run_workflow', {}],
    ['sankey', {}],
    ['wildcard', {}],
    ['something_new', {}],
  ].map(([type, extra], index) => ({
    id: 1000 + index,
    layout: { x: (index % 10) * 20, y: Math.floor(index / 10) * 10, width: 18, height: 8 },
    definition: { type, title: `${type} widget`, ...(extra as object) },
  })),
};
