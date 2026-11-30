import type { MonitorItem, MonitorState, MonitorsData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { isObject, num, str, type Json } from '../raw';

export const MONITOR_LIMIT = 50;

const SEVERITY: Record<MonitorState, number> = {
  alert: 0,
  warn: 1,
  no_data: 2,
  unknown: 3,
  muted: 4,
  ok: 5,
};

/** Datadog's state names ("Alert", "No Data"...) to ours. */
export function monitorState(status: unknown): MonitorState {
  switch (str(status)?.toLowerCase()) {
    case 'alert':
      return 'alert';
    case 'warn':
    case 'warning':
      return 'warn';
    case 'no data':
    case 'no_data':
      return 'no_data';
    case 'ok':
      return 'ok';
    default:
      return 'unknown';
  }
}

export function emptyCounts(): Record<MonitorState, number> {
  return { alert: 0, warn: 0, no_data: 0, ok: 0, muted: 0, unknown: 0 };
}

/** Worst first, then by priority (P1 first), then most recent. */
export function worstFirst(a: MonitorItem, b: MonitorItem): number {
  return (
    SEVERITY[a.state] - SEVERITY[b.state] ||
    (a.priority ?? 6) - (b.priority ?? 6) ||
    (b.since ?? 0) - (a.since ?? 0) ||
    a.name.localeCompare(b.name)
  );
}

function seconds(value: unknown): number | undefined {
  const n = num(value);
  return n && n > 0 ? n * 1000 : undefined;
}

function isMuted(item: Json): boolean {
  if (item.muted === true) return true;
  const until = num(item.muted_until_ts);
  return until !== undefined && (until === -1 || until * 1000 > Date.now());
}

function itemFrom(item: Json, groups: boolean): MonitorItem | undefined {
  const id = groups ? num(item.monitor_id) : num(item.id);
  if (id === undefined) return undefined;
  let state = monitorState(item.status);
  if (state !== 'ok' && isMuted(item)) state = 'muted';
  const since = groups
    ? state === 'no_data'
      ? seconds(item.last_nodata_ts)
      : state === 'ok'
        ? undefined
        : seconds(item.last_triggered_ts)
    : (seconds(item.overall_state_modified) ?? seconds(item.last_triggered_ts));
  const priority = num(item.priority);
  const scope = groups ? str(item.group) : undefined;
  return {
    id: groups ? `${id}|${scope ?? ''}` : String(id),
    name: str(groups ? item.monitor_name : item.name) ?? `Monitor ${id}`,
    state,
    ...(scope && scope !== '*' ? { scope } : {}),
    ...(since ? { since } : {}),
    ...(priority !== undefined ? { priority } : {}),
  };
}

/** Keeps one item per monitor, in its worst group's state. */
export function collapseGroups(items: MonitorItem[]): MonitorItem[] {
  const byMonitor = new Map<string, MonitorItem>();
  for (const item of [...items].sort(worstFirst)) {
    const id = item.id.split('|')[0]!;
    if (byMonitor.has(id)) continue;
    const { scope: _scope, ...rest } = item;
    byMonitor.set(id, { ...rest, id });
  }
  return [...byMonitor.values()];
}

/** manage_status widgets: counts by state and the worst monitors or groups. */
export async function resolveMonitors(context: ResolveContext): Promise<MonitorsData> {
  const definition = context.definition;
  const summary = str(definition.summary_type);
  const query = str(definition.query) ?? '';
  // Monitor search rejects group filters, so a monitors summary with one reads groups and collapses them.
  const collapse = summary === 'monitors' && /(^|[\s(-])group:/.test(query);
  const groups = summary !== 'monitors' || collapse;
  const response = await context.call<Json>({
    method: 'GET',
    path: groups ? '/api/v1/monitor/groups/search' : '/api/v1/monitor/search',
    query: { query, per_page: collapse ? 1000 : 100, page: 0, sort: 'status,asc' },
    cacheMs: 10_000,
  });

  const counts = emptyCounts();
  const statusCounts =
    isObject(response.counts) && Array.isArray(response.counts.status)
      ? response.counts.status
      : [];
  for (const entry of statusCounts) {
    if (!isObject(entry)) continue;
    counts[monitorState(entry.name)] += num(entry.count) ?? 0;
  }

  const rawList = groups ? response.groups : response.monitors;
  let items: MonitorItem[] = [];
  for (const entry of Array.isArray(rawList) ? rawList : []) {
    if (!isObject(entry)) continue;
    const item = itemFrom(entry, groups);
    if (!item) continue;
    items.push(item);
    // A muted item still sits in its own state's count; move it to muted.
    if (item.state === 'muted') {
      const original = monitorState(entry.status);
      if (counts[original] > 0) counts[original] -= 1;
      counts.muted += 1;
    }
  }

  if (collapse) {
    items = collapseGroups(items);
    const collapsed = emptyCounts();
    for (const item of items) collapsed[item.state] += 1;
    Object.assign(counts, collapsed);
  }

  items.sort(worstFirst);
  return { kind: 'monitors', counts, items: items.slice(0, MONITOR_LIMIT) };
}
