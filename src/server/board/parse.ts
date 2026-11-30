import type { Series, Unit } from '../../shared/model';
import { DatadogError } from '../types';
import {
  isObject,
  num,
  str,
  type RawFormula,
  type RawQuery,
  type RawRequest,
  type RawUnitPair,
} from './raw';
import { describeLegacy, describeQuery } from './queries';
import { palette } from './style';
import { unitFromNumberFormat, unitFromPair } from './units';

/** The value part of a tag: "env:prod" is "prod". */
export function tagValue(tag: string): string {
  const index = tag.indexOf(':');
  return index > 0 ? tag.slice(index + 1) : tag;
}

function tagKey(tag: string): string {
  const index = tag.indexOf(':');
  return index > 0 ? tag.slice(0, index) : tag;
}

function points(times: number[], values: unknown): [number, number | null][] {
  const list = Array.isArray(values) ? values : [];
  const out: [number, number | null][] = [];
  times.forEach((time, index) => {
    const value = list[index];
    out.push([time, typeof value === 'number' && Number.isFinite(value) ? value : null]);
  });
  return out;
}

/**
 * The bucket width of a series' times: the smallest step between neighbors.
 * Event-based queries (logs, RUM) leave out empty buckets, so the times can be
 * sparse and most steps are several buckets wide; the smallest step is the
 * one that is a single bucket. Steps under a second are rounding noise.
 */
export function bucketStep(times: number[]): number | undefined {
  let best: number | undefined;
  for (let i = 1; i < times.length; i += 1) {
    const step = times[i]! - times[i - 1]!;
    if (step >= 1000 && (best === undefined || step < best)) best = step;
  }
  return best;
}

function seriesStyle(request: RawRequest, formula: RawFormula | undefined, requestIndex: number) {
  const display =
    request.display_type === 'area' || request.display_type === 'bars'
      ? request.display_type
      : 'line';
  const lineType = request.style?.line_type;
  const lineWidth = request.style?.line_width;
  return {
    display,
    palette: palette(formula?.style?.palette ?? request.style?.palette),
    group: requestIndex,
    lineStyle: lineType === 'dashed' || lineType === 'dotted' ? lineType : 'solid',
    lineWidth: lineWidth === 'thin' || lineWidth === 'thick' ? lineWidth : 'normal',
  } as const;
}

/** Throws when Datadog answered 200 with an error inside. */
function checkErrors(response: unknown, hasData: boolean): void {
  if (!isObject(response)) return;
  const candidates = [
    response.errors,
    isObject(response.data) ? (response.data as Record<string, unknown>).errors : undefined,
  ];
  if (isObject(response.data) && isObject((response.data as Record<string, unknown>).attributes)) {
    candidates.push(
      ((response.data as Record<string, unknown>).attributes as Record<string, unknown>).errors,
    );
  }
  if (response.status === 'error' && typeof response.error === 'string')
    candidates.push(response.error);
  for (const candidate of candidates) {
    const text = Array.isArray(candidate)
      ? candidate.filter((item) => typeof item === 'string').join('; ')
      : str(candidate);
    if (text && !hasData) throw new DatadogError(text, 400, [text]);
  }
}

export interface ParseContext {
  request: RawRequest;
  requestIndex: number;
  queries: RawQuery[];
  formulas: RawFormula[];
  /** True when the widget shows several formulas or requests, so labels name the formula. */
  nameFormulas: boolean;
}

function formulaName(formula: RawFormula | undefined, queries: RawQuery[]): string {
  if (!formula) return '';
  if (formula.alias?.trim()) return formula.alias.trim();
  const query = queries.find((candidate) => candidate.name === formula.formula.trim());
  return query ? describeQuery(query) : formula.formula;
}

/** Top-level terms of a search: `a:b (c OR d) -e` gives ["a:b", "(c OR d)", "-e"]. */
export function searchTerms(text: string): string[] {
  const terms: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === '(') depth += 1;
    else if (!quoted && char === ')') depth = Math.max(0, depth - 1);
    if (!quoted && depth === 0 && /\s/.test(char)) {
      if (current) terms.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current) terms.push(current);
  return terms;
}

/** The parts of a query that can tell it apart from a sibling: aggregator and filter, or search terms. */
function queryTerms(query: RawQuery): string[] {
  if (typeof query.query === 'string') {
    const aggregator = /^\s*(\w+):[\w.]+\s*\{/.exec(query.query)?.[1];
    const filter = /\{([^}]*)\}/.exec(query.query)?.[1] ?? '';
    const tags = filter
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag && tag !== '*');
    return [...(aggregator ? [aggregator] : []), ...tags];
  }
  return searchTerms(query.search?.query?.trim() ?? '');
}

const MAX_TERMS_LABEL = 40;

/**
 * A label for every formula. Formulas without an alias that would read the
 * same (three event counts, one metric under two filters) are told apart by
 * the terms of their queries that the others lack.
 */
export function formulaNames(formulas: RawFormula[], queries: RawQuery[]): string[] {
  const names = formulas.map((formula) => formulaName(formula, queries));
  const single = formulas.map((formula) =>
    formula.alias?.trim()
      ? undefined
      : queries.find((candidate) => candidate.name === formula.formula.trim()),
  );
  const groups = new Map<string, number[]>();
  names.forEach((name, index) => {
    if (!single[index]) return;
    groups.set(name, [...(groups.get(name) ?? []), index]);
  });
  for (const [name, members] of groups) {
    if (members.length < 2) continue;
    const terms = members.map((index) => queryTerms(single[index]!));
    const shared = terms[0]!.filter((term) => terms.every((list) => list.includes(term)));
    members.forEach((index, position) => {
      const own = terms[position]!.filter((term) => !shared.includes(term)).join(' ');
      const query = single[index]!;
      if (!own) {
        names[index] = `${name} (${formulas[index]!.formula.trim()})`;
      } else if (typeof query.query === 'string') {
        names[index] = `${name} (${own})`;
      } else {
        names[index] =
          own.length > MAX_TERMS_LABEL ? `${own.slice(0, MAX_TERMS_LABEL - 1).trimEnd()}…` : own;
      }
    });
  }
  return names;
}

/** Group-by keys in the order the author listed them: `by {a,b}` or `group_by[].facet`. */
export function groupOrder(queries: RawQuery[]): string[] {
  const keys: string[] = [];
  for (const query of queries) {
    if (Array.isArray(query.group_by)) {
      for (const group of query.group_by) {
        const facet = isObject(group) ? str(group.facet) : str(group);
        if (facet && !keys.includes(facet)) keys.push(facet);
      }
    }
    if (typeof query.query === 'string') {
      const by = /\bby\s*\{([^}]*)\}/.exec(query.query);
      for (const key of by?.[1]?.split(',') ?? []) {
        const trimmed = key.trim();
        if (trimmed && !keys.includes(trimmed)) keys.push(trimmed);
      }
    }
  }
  return keys;
}

/** Sorts "key:value" tags into the author's group-by order. Datadog returns them alphabetically. */
export function orderTags(tags: string[], order: string[]): string[] {
  if (order.length < 2) return tags;
  const rank = (tag: string) => {
    const index = order.indexOf(tagKey(tag));
    return index < 0 ? order.length : index;
  };
  return [...tags].sort((a, b) => rank(a) - rank(b));
}

function seriesLabel(
  tags: string[],
  formula: RawFormula | undefined,
  name: string,
  context: ParseContext,
): string {
  const tagText = orderTags(tags, groupOrder(context.queries)).map(tagValue).join(', ');
  if (!tagText) return name;
  if (formula?.alias?.trim() || context.nameFormulas) return `${name} (${tagText})`;
  return tagText;
}

/** POST /api/v2/query/timeseries response to Series. */
export function parseTimeseries(
  response: unknown,
  context: ParseContext,
): { series: Series[]; interval?: number } {
  const attributes =
    isObject(response) && isObject(response.data)
      ? (response.data as Record<string, unknown>).attributes
      : undefined;
  const attrs = isObject(attributes) ? attributes : {};
  const times = Array.isArray(attrs.times)
    ? attrs.times.filter((time): time is number => typeof time === 'number')
    : [];
  const rawSeries = Array.isArray(attrs.series) ? attrs.series : [];
  const values = Array.isArray(attrs.values) ? attrs.values : [];
  checkErrors(response, rawSeries.length > 0);
  const names = formulaNames(context.formulas, context.queries);
  const series: Series[] = [];
  rawSeries.forEach((entry, index) => {
    if (!isObject(entry)) return;
    const formulaIndex = num(entry.query_index) ?? 0;
    const formula = context.formulas[formulaIndex];
    const tags = Array.isArray(entry.group_tags)
      ? entry.group_tags.filter((tag): tag is string => typeof tag === 'string')
      : [];
    const unit =
      unitFromNumberFormat(formula?.number_format) ?? unitFromPair(entry.unit as RawUnitPair);
    series.push({
      key: `${context.requestIndex}.${formulaIndex}|${tags.join(',')}`,
      label: seriesLabel(tags, formula, names[formulaIndex] ?? '', context),
      ...seriesStyle(context.request, formula, context.requestIndex),
      ...(unit ? { unit } : {}),
      points: points(times, values[index]),
    });
  });
  const interval = bucketStep(times);
  return { series, ...(interval ? { interval } : {}) };
}

export interface ScalarColumn {
  /** The formula expression Datadog echoes as the column name. */
  name: string;
  label: string;
  formulaIndex: number;
  unit?: Unit;
}

export interface ScalarRow {
  /** One value per group column. */
  groups: string[];
  /** One value per number column. */
  values: (number | null)[];
}

/** A scalar answer: group columns, then one number column per formula. */
export interface ScalarTable {
  groupNames: string[];
  columns: ScalarColumn[];
  rows: ScalarRow[];
}

function groupCell(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
  return value === null || value === undefined ? '' : String(value);
}

/** POST /api/v2/query/scalar response to a table. */
export function parseScalar(
  response: unknown,
  formulas: RawFormula[],
  queries: RawQuery[],
): ScalarTable {
  const attributes =
    isObject(response) && isObject(response.data)
      ? (response.data as Record<string, unknown>).attributes
      : undefined;
  const rawColumns =
    isObject(attributes) && Array.isArray(attributes.columns)
      ? attributes.columns.filter(isObject)
      : [];
  checkErrors(response, rawColumns.length > 0);
  const groupColumns = rawColumns.filter((column) => column.type === 'group');
  const numberColumns = rawColumns.filter((column) => column.type !== 'group');
  const rowCount = Math.max(
    0,
    ...rawColumns.map((column) => (Array.isArray(column.values) ? column.values.length : 0)),
  );
  const names = formulaNames(formulas, queries);
  const columns: ScalarColumn[] = numberColumns.map((column, index) => {
    const formula = formulas[index];
    const meta = isObject(column.meta) ? column.meta : {};
    const unit =
      unitFromNumberFormat(formula?.number_format) ?? unitFromPair(meta.unit as RawUnitPair);
    return {
      name: str(column.name) ?? formula?.formula ?? '',
      label: names[index] || (str(column.name) ?? ''),
      formulaIndex: index,
      ...(unit ? { unit } : {}),
    };
  });
  const rows: ScalarRow[] = [];
  for (let row = 0; row < rowCount; row += 1) {
    rows.push({
      groups: groupColumns.map((column) =>
        groupCell(Array.isArray(column.values) ? column.values[row] : undefined),
      ),
      values: numberColumns.map((column) => {
        const value = Array.isArray(column.values) ? column.values[row] : null;
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
      }),
    });
  }
  return { groupNames: groupColumns.map((column) => str(column.name) ?? ''), columns, rows };
}

export interface LegacySeries {
  scope: string;
  /**
   * The "key:value" tags this series is grouped by, in the author's order. The
   * scope also carries the query's filter tags, which every series shares.
   */
  tags: string[];
  expression: string;
  label: string;
  unit?: Unit;
  points: [number, number | null][];
}

/** The keys a legacy query groups by: every `by {a,b}` clause. */
export function legacyGroupKeys(q: string): string[] {
  const keys: string[] = [];
  for (const match of q.matchAll(/\bby\s*\{([^}]*)\}/g)) {
    for (const key of match[1]!.split(',')) {
      const trimmed = key.trim();
      if (trimmed && !keys.includes(trimmed)) keys.push(trimmed);
    }
  }
  return keys;
}

/**
 * The group tags of one v1 series. Datadog lists them in `tag_set`; an older
 * answer without it has only the scope, from which the group keys are picked.
 */
function legacyTags(series: Record<string, unknown>, scope: string, keys: string[]): string[] {
  const tagSet = Array.isArray(series.tag_set)
    ? series.tag_set.filter((tag): tag is string => typeof tag === 'string' && tag !== '')
    : undefined;
  const tags =
    tagSet ??
    (scope === '*'
      ? []
      : scope
          .split(',')
          .map((tag) => tag.trim())
          .filter((tag) => tag && keys.includes(tagKey(tag))));
  return orderTags(tags, keys);
}

/**
 * GET /api/v1/query response to plain series. `nameSeries` puts the metric in
 * every grouped label, for a widget whose other requests draw other metrics.
 */
export function parseLegacy(
  response: unknown,
  request: RawRequest,
  nameSeries = false,
): LegacySeries[] {
  const list =
    isObject(response) && Array.isArray(response.series) ? response.series.filter(isObject) : [];
  checkErrors(response, list.length > 0);
  const aliases = new Map<string, string>();
  for (const item of request.metadata ?? []) {
    if (item?.expression && item.alias_name) aliases.set(item.expression, item.alias_name);
  }
  const multiple = nameSeries || new Set(list.map((series) => str(series.metric) ?? '')).size > 1;
  const keys = legacyGroupKeys(request.q ?? '');
  return list.map((series) => {
    const scope = str(series.scope) ?? '*';
    const expression = str(series.expression) ?? str(series.metric) ?? '';
    const tags = legacyTags(series, scope, keys);
    const name =
      aliases.get(expression) ??
      request.alias ??
      str(series.display_name) ??
      describeLegacy(request.q ?? '');
    const tagText = tags.map(tagValue).join(', ');
    const label = tagText
      ? multiple || aliases.has(expression)
        ? `${name} (${tagText})`
        : tagText
      : name;
    const pointlist = Array.isArray(series.pointlist) ? series.pointlist : [];
    const unit = unitFromPair(series.unit as RawUnitPair);
    return {
      scope,
      tags,
      expression,
      label,
      ...(unit ? { unit } : {}),
      points: pointlist
        .filter((point): point is unknown[] => Array.isArray(point) && typeof point[0] === 'number')
        .map((point) => [
          point[0] as number,
          typeof point[1] === 'number' && Number.isFinite(point[1]) ? point[1] : null,
        ]),
    };
  });
}

/** The keys of group tags, for table headers: ["host:a", "env:b"] gives ["host", "env"]. */
export function scopeKeys(tags: string[]): string[] {
  return tags.map((tag) => tagKey(tag.trim())).filter(Boolean);
}

export function scopeValues(tags: string[]): string[] {
  return tags.map((tag) => tagValue(tag.trim())).filter(Boolean);
}

/** Reduces points to one value the way a Datadog aggregator does. */
export function reduce(
  values: [number, number | null][],
  aggregator: string | undefined,
): number | null {
  const numbers = values
    .map(([, value]) => value)
    .filter((value): value is number => value !== null);
  if (numbers.length === 0) return null;
  switch (aggregator) {
    case 'sum':
    case 'area':
      return numbers.reduce((sum, value) => sum + value, 0);
    case 'min':
      return Math.min(...numbers);
    case 'max':
      return Math.max(...numbers);
    case 'last':
      return numbers[numbers.length - 1]!;
    case 'avg':
    case 'mean':
    default:
      return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
  }
}
