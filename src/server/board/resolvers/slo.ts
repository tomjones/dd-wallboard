import type { SloData, SloItem } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { isObject, num, requestList, str, type Json } from '../raw';

const SLO_LIMIT = 50;

const STATE_ORDER: Record<SloItem['state'], number> = {
  breached: 0,
  warning: 1,
  no_data: 2,
  ok: 3,
};

function sloState(value: unknown): SloItem['state'] {
  switch (str(value)) {
    case 'breached':
      return 'breached';
    case 'warning':
      return 'warning';
    case 'ok':
      return 'ok';
    default:
      return 'no_data';
  }
}

interface SearchSlo {
  id: string;
  name: string;
  timeframe?: string;
  statuses: Json[];
  thresholds: Json[];
}

function readSearch(response: unknown): SearchSlo[] {
  const data = isObject(response) && isObject(response.data) ? response.data : {};
  const attributes = isObject(data.attributes) ? data.attributes : {};
  const slos = Array.isArray(attributes.slos) ? attributes.slos : [];
  const out: SearchSlo[] = [];
  for (const entry of slos) {
    const inner = isObject(entry) && isObject(entry.data) ? entry.data : undefined;
    if (!inner) continue;
    const attrs = isObject(inner.attributes) ? inner.attributes : {};
    const timeframe = str(attrs.timeframe);
    out.push({
      id: str(inner.id) ?? '',
      name: str(attrs.name) ?? 'Unnamed objective',
      ...(timeframe ? { timeframe } : {}),
      statuses: Array.isArray(attrs.overall_status) ? attrs.overall_status.filter(isObject) : [],
      thresholds: Array.isArray(attrs.thresholds) ? attrs.thresholds.filter(isObject) : [],
    });
  }
  return out;
}

function itemFor(slo: SearchSlo, window: string): SloItem | undefined {
  const status = slo.statuses.find((entry) => entry.timeframe === window);
  const threshold = slo.thresholds.find((entry) => entry.timeframe === window);
  const target = num(status?.target) ?? num(threshold?.target);
  if (target === undefined) return undefined;
  const state = sloState(status?.state);
  const value = state === 'no_data' ? null : (num(status?.status) ?? null);
  const budget = state === 'no_data' ? null : (num(status?.error_budget_remaining) ?? null);
  return {
    id: `${slo.id}|${window}`,
    name: slo.name,
    target,
    value,
    budgetRemaining: budget,
    window,
    state,
  };
}

function primaryWindow(slo: SearchSlo): string | undefined {
  return slo.timeframe ?? str(slo.statuses[0]?.timeframe) ?? str(slo.thresholds[0]?.timeframe);
}

/** slo and slo_list widgets. */
export async function resolveSlo(context: ResolveContext): Promise<SloData> {
  const definition = context.definition;
  if (context.widget.sourceType === 'slo_list') {
    const request = requestList(definition)[0];
    const query = isObject(request?.query) ? request.query : {};
    const limit = Math.min(num(query.limit) ?? 25, SLO_LIMIT);
    const response = await context.call<unknown>({
      method: 'GET',
      path: '/api/v1/slo/search',
      query: { query: str(query.query_string) ?? '', 'page[size]': limit, 'page[number]': 0 },
      cacheMs: 30_000,
    });
    const items = readSearch(response)
      .map((slo) => {
        const window = primaryWindow(slo);
        return window ? itemFor(slo, window) : undefined;
      })
      .filter((item): item is SloItem => item !== undefined)
      .sort(
        (a, b) =>
          STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
          (a.budgetRemaining ?? 100) - (b.budgetRemaining ?? 100),
      );
    return { kind: 'slo', items };
  }

  const id = str(definition.slo_id);
  if (!id) throw new UnsupportedError('This widget does not name a service level objective.');
  const response = await context.call<unknown>({
    method: 'GET',
    path: '/api/v1/slo/search',
    query: { query: `id:${id}`, 'page[size]': 1, 'page[number]': 0 },
    cacheMs: 30_000,
  });
  const slo = readSearch(response)[0];
  if (!slo)
    throw new UnsupportedError(
      'Datadog could not find the service level objective this widget shows.',
    );
  const asked = Array.isArray(definition.time_windows)
    ? definition.time_windows.filter((window): window is string => typeof window === 'string')
    : [];
  let items = asked
    .map((window) => itemFor(slo, window))
    .filter((item): item is SloItem => item !== undefined);
  if (items.length === 0) {
    const window = primaryWindow(slo);
    const item = window ? itemFor(slo, window) : undefined;
    items = item ? [item] : [];
  }
  return { kind: 'slo', items };
}
