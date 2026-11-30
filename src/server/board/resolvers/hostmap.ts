import type { HostmapData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { parseLegacy, reduce, tagValue } from '../parse';
import { legacyQueryParams } from '../queries';
import { isObject, str, type RawRequest } from '../raw';

const MAX_NODES = 500;

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];
}

/**
 * Adds the widget's scope to the first filter of a metric query and its group
 * tags to the `by {}` clause.
 */
export function scopeHostQuery(q: string, scope: string[], group: string[]): string {
  let out = q;
  if (scope.length > 0) {
    out = out.replace(/\{([^{}]*)\}/, (_match, inner: string) => {
      const parts = inner
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && part !== '*');
      return `{${[...parts, ...scope].join(',')}}`;
    });
  }
  if (group.length > 0) {
    if (/\bby\s*\{([^{}]*)\}/.test(out)) {
      out = out.replace(/\bby\s*\{([^{}]*)\}/, (_match, inner: string) => {
        const parts = inner
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean);
        for (const tag of group) if (!parts.includes(tag)) parts.push(tag);
        return `by {${parts.join(',')}}`;
      });
    } else {
      out = `${out} by {host,${group.join(',')}}`;
    }
  }
  return out;
}

/** hostmap widgets: the fill query, one node per host or container. */
export async function resolveHostmap(context: ResolveContext): Promise<HostmapData> {
  const requests = context.definition.requests;
  const fill =
    isObject(requests) && !Array.isArray(requests)
      ? ((requests as Record<string, unknown>).fill as RawRequest | undefined)
      : undefined;
  const q = str(fill?.q);
  if (!q) throw new UnsupportedError('This host map has no fill query to show.');
  const scope = strings(context.definition.scope);
  const group = strings(context.definition.group);
  const request: RawRequest = { q: scopeHostQuery(q, scope, group) };
  const response = await context.call<unknown>({
    method: 'GET',
    path: '/api/v1/query',
    query: legacyQueryParams(request.q!, context.range),
    cacheMs: 10_000,
  });
  const series = parseLegacy(response, request);
  const nodes: HostmapData['nodes'] = series.slice(0, MAX_NODES).map((item) => {
    const tags = item.tags;
    const groupTags = tags.filter((tag) => group.some((key) => tag.startsWith(`${key}:`)));
    const nameTag = tags.find((tag) => !groupTags.includes(tag));
    const groupText = groupTags.map(tagValue).join(', ');
    return {
      name: nameTag ? tagValue(nameTag) : item.label,
      ...(groupText ? { group: groupText } : {}),
      value: reduce(item.points, 'avg'),
    };
  });
  const unit = series[0]?.unit;
  return { kind: 'hostmap', nodes, ...(unit ? { unit } : {}) };
}
