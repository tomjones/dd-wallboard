import type { TemplateVariable } from '../../shared/model';
import { isObject, type RawTemplateVariable } from './raw';

/** Template variables of a definition, with their defaults. */
export function templateVariables(
  raw: RawTemplateVariable[] | null | undefined,
): TemplateVariable[] {
  if (!Array.isArray(raw)) return [];
  const out: TemplateVariable[] = [];
  for (const item of raw) {
    if (!isObject(item) || typeof item.name !== 'string' || item.name === '') continue;
    let defaults: string[];
    if (Array.isArray(item.defaults) && item.defaults.length > 0) {
      defaults = item.defaults.filter((value): value is string => typeof value === 'string');
    } else if (typeof item.default === 'string' && item.default !== '') {
      defaults = [item.default];
    } else {
      defaults = ['*'];
    }
    if (defaults.length === 0) defaults = ['*'];
    const available = Array.isArray(item.available_values)
      ? item.available_values.filter((value): value is string => typeof value === 'string')
      : [];
    out.push({
      name: item.name,
      ...(typeof item.prefix === 'string' && item.prefix !== '' ? { prefix: item.prefix } : {}),
      defaults,
      ...(available.length > 0 ? { availableValues: available } : {}),
    });
  }
  return out;
}

export interface VariableValues {
  name: string;
  prefix?: string;
  values: string[];
}

/** The values in force: the request's choice for each variable, or its default. */
export function variableValues(
  variables: TemplateVariable[],
  chosen: Record<string, string[]> | undefined,
): VariableValues[] {
  return variables.map((variable) => {
    const picked = chosen?.[variable.name]?.filter(
      (value) => typeof value === 'string' && value !== '',
    );
    const values = picked && picked.length > 0 ? picked : variable.defaults;
    return {
      name: variable.name,
      ...(variable.prefix ? { prefix: variable.prefix } : {}),
      values: values.includes('*') ? ['*'] : values,
    };
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function orGroup(terms: string[]): string {
  return terms.length === 1 ? terms[0]! : `(${terms.join(' OR ')})`;
}

/**
 * Replaces `$name` (prefix:value, or `*` for all) and `$name.value` (the bare
 * value) in a query string. Several values become an OR group.
 */
export function substitute(text: string, values: VariableValues[]): string {
  if (!text.includes('$')) return text;
  const sorted = [...values].sort((a, b) => b.name.length - a.name.length);
  let out = text;
  for (const variable of sorted) {
    // `.value` binds first, so "$tenant.value-1" is the value followed by "-1".
    const name = escapeRegExp(variable.name);
    if (variable.values.length > 1 && !variable.values.includes('*')) {
      // Several values for `$name.value` repeat the whole term, so
      // "host:web-$t.value-1" becomes "(host:web-a-1 OR host:web-b-1)".
      const bare = new RegExp(`\\$${name}\\.value(?!\\w)`, 'g');
      const term = new RegExp(`([^\\s,{}()]*)\\$${name}\\.value(?!\\w)[^\\s,{}()]*`, 'g');
      out = out.replace(term, (whole: string) => {
        const negated = whole.startsWith('-') ? '-' : '';
        const body = negated ? whole.slice(1) : whole;
        const terms = variable.values.map((value) => body.replace(bare, value));
        return `${negated}(${terms.join(' OR ')})`;
      });
    }
    const pattern = new RegExp(`\\$${name}(?:(\\.value)(?!\\w)|(?!\\w))`, 'g');
    out = out.replace(pattern, (_match, bare: string | undefined) => {
      if (variable.values.includes('*')) return '*';
      if (bare || !variable.prefix) return orGroup(variable.values);
      return orGroup(variable.values.map((value) => `${variable.prefix}:${value}`));
    });
  }
  return out;
}

/** Keys whose strings are shown to people and never hold queries. */
const SKIP_KEYS = new Set([
  'title',
  'content',
  'text',
  'url',
  'url_dark_theme',
  'custom_links',
  'label',
  'alias',
]);

/** Applies `substitute` to every query string in a definition. Returns a copy. */
export function substituteDeep<T>(value: T, values: VariableValues[]): T {
  if (values.length === 0) return value;
  const walk = (node: unknown, key?: string): unknown => {
    if (typeof node === 'string')
      return key && SKIP_KEYS.has(key) ? node : substitute(node, values);
    if (Array.isArray(node)) return node.map((item) => walk(item, key));
    if (isObject(node)) {
      const copy: Record<string, unknown> = {};
      for (const [childKey, child] of Object.entries(node)) {
        copy[childKey] = childKey === 'widgets' ? child : walk(child, childKey);
      }
      return copy;
    }
    return node;
  };
  return walk(value) as T;
}

/**
 * Tidies a metric query after substitution: `{*,env:prod}` becomes `{env:prod}`,
 * and an all-wildcard filter becomes `{*}`.
 */
export function tidyMetricQuery(query: string): string {
  return query.replace(/\{([^{}]*)\}/g, (match, inner: string) => {
    if (!inner.includes('*') || !inner.includes(',')) return match;
    const parts = inner.split(',').map((part) => part.trim());
    const kept = parts.filter((part) => part !== '*' && part !== '');
    return `{${kept.length > 0 ? kept.join(',') : '*'}}`;
  });
}
