/**
 * Loose shapes of the Datadog JSON this folder reads. Datadog adds fields
 * often, so everything is optional and read defensively.
 */

export type Json = Record<string, unknown>;

export interface RawLayout {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface RawWidget {
  id?: number | string;
  layout?: RawLayout;
  definition?: RawDefinition;
}

export interface RawTime {
  live_span?: string;
  type?: 'live' | 'fixed';
  unit?: string;
  value?: number;
  from?: number;
  to?: number;
}

export interface RawDefinition {
  type?: string;
  title?: string;
  time?: RawTime;
  requests?: RawRequest[] | Record<string, RawRequest>;
  widgets?: RawWidget[];
  [key: string]: unknown;
}

export interface RawFormula {
  formula: string;
  alias?: string;
  limit?: { count?: number; order?: 'asc' | 'desc' };
  number_format?: RawNumberFormat;
  conditional_formats?: RawConditionalFormat[];
  style?: { palette?: string; palette_index?: number };
  cell_display_mode?: string;
}

export interface RawNumberFormat {
  unit?: { type?: string; unit_name?: string; label?: string; per_unit_name?: string };
  unit_scale?: { type?: string; unit_name?: string };
}

export interface RawConditionalFormat {
  comparator?: string;
  value?: number;
  palette?: string;
  custom_fg_color?: string;
  custom_bg_color?: string;
  custom_text?: string;
  hide_value?: boolean;
  image_url?: string;
  metric?: string;
}

export interface RawQuery {
  data_source?: string;
  name?: string;
  query?: string;
  aggregator?: string;
  compute?: { aggregation?: string; metric?: string; interval?: number };
  search?: { query?: string };
  indexes?: string[];
  group_by?: unknown[];
  [key: string]: unknown;
}

export interface RawLegacyEventQuery {
  index?: string;
  indexes?: string[];
  search?: { query?: string };
  compute?: { aggregation?: string; facet?: string; interval?: number };
  multi_compute?: { aggregation?: string; facet?: string; interval?: number }[];
  group_by?: {
    facet?: string;
    limit?: number;
    sort?: { aggregation?: string; facet?: string; order?: string };
  }[];
}

export interface RawRequest {
  q?: string;
  queries?: RawQuery[];
  formulas?: RawFormula[];
  response_format?: string;
  display_type?: string;
  style?: { palette?: string; line_type?: string; line_width?: string };
  aggregator?: string;
  alias?: string;
  limit?: number;
  order?: string;
  conditional_formats?: RawConditionalFormat[];
  metadata?: { expression?: string; alias_name?: string }[];
  compare_to?: string;
  change_type?: string;
  increase_good?: boolean;
  order_by?: string;
  order_dir?: string;
  show_present?: boolean;
  sort?: {
    count?: number;
    order_by?: { type?: string; name?: string; index?: number; order?: string }[];
  };
  query?: Json;
  columns?: { field?: string; width?: string }[];
  request_type?: string;
  fill?: RawRequest;
  size?: RawRequest;
  log_query?: RawLegacyEventQuery;
  rum_query?: RawLegacyEventQuery;
  apm_query?: RawLegacyEventQuery;
  event_query?: RawLegacyEventQuery;
  security_query?: RawLegacyEventQuery;
  network_query?: RawLegacyEventQuery;
  audit_query?: RawLegacyEventQuery;
  profile_metrics_query?: RawLegacyEventQuery;
  process_query?: unknown;
  apm_stats_query?: unknown;
  [key: string]: unknown;
}

export interface RawTemplateVariable {
  name?: string;
  prefix?: string | null;
  default?: string | null;
  defaults?: string[];
  available_values?: string[] | null;
}

export interface RawDashboard {
  id?: string;
  title?: string;
  description?: string | null;
  layout_type?: string;
  reflow_type?: string;
  widgets?: RawWidget[];
  template_variables?: RawTemplateVariable[] | null;
  /** Tabs: each lists the ids of its top-level widgets. */
  tabs?: { id?: unknown; name?: unknown; widget_ids?: unknown }[] | null;
  /** The span the dashboard opens on: `{type: 'live', unit: 'week', value: 2}`. */
  default_timeframe?: { type?: unknown; unit?: unknown; value?: unknown } | null;
}

export interface RawUnit {
  family?: string;
  name?: string;
  plural?: string;
  scale_factor?: number;
  short_name?: string;
  id?: number;
}

export type RawUnitPair = [RawUnit | null, RawUnit | null] | null | undefined;

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

/** The request list of a definition, whether Datadog sent an array or a keyed object. */
export function requestList(definition: RawDefinition): RawRequest[] {
  const requests = definition.requests;
  if (Array.isArray(requests)) return requests.filter(isObject) as RawRequest[];
  if (isObject(requests)) return Object.values(requests).filter(isObject) as RawRequest[];
  return [];
}
