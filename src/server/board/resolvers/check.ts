import type { CheckData } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { isObject, str, type Json } from '../raw';

type CheckState = CheckData['state'];

function checkState(status: unknown): CheckState {
  switch (str(status)?.toLowerCase()) {
    case 'ok':
      return 'ok';
    case 'warn':
    case 'warning':
      return 'warn';
    case 'alert':
    case 'critical':
      return 'critical';
    default:
      return 'unknown';
  }
}

const RANK: Record<CheckState, number> = { critical: 0, warn: 1, unknown: 2, ok: 3 };

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item !== '')
    : [];
}

function summarize(counts: CheckData['counts'] & object, grouped: boolean): CheckData {
  const state =
    (Object.keys(counts) as CheckState[])
      .filter((key) => counts[key] > 0)
      .sort((a, b) => RANK[a] - RANK[b])[0] ?? 'unknown';
  return { kind: 'check', state, ...(grouped ? { counts } : {}) };
}

/** The agent check is the host's own up state, which the hosts API reports directly. */
async function agentUp(
  context: ResolveContext,
  tags: string[],
  group: string | undefined,
): Promise<CheckData> {
  const filter = group ?? tags.join(' ');
  const response = await context.call<Json>({
    method: 'GET',
    path: '/api/v1/hosts',
    query: { filter, count: 1000, include_muted_hosts_data: false },
    cacheMs: 30_000,
  });
  const hosts = (Array.isArray(response.host_list) ? response.host_list : []).filter(isObject);
  const counts = { ok: 0, warn: 0, critical: 0, unknown: 0 };
  for (const host of hosts) {
    if (host.up === true) counts.ok += 1;
    else if (host.up === false) counts.critical += 1;
    else counts.unknown += 1;
  }
  if (hosts.length === 0) counts.unknown = 1;
  return summarize(counts, str(context.definition.grouping) === 'cluster' && hosts.length > 1);
}

/**
 * check_status widgets. Datadog has no API that reads a service check's
 * status, so this reads the groups of the service check monitors that watch it.
 */
export async function resolveCheck(context: ResolveContext): Promise<CheckData> {
  const definition = context.definition;
  const check = str(definition.check);
  if (!check) throw new UnsupportedError('This check widget does not name a check.');
  const tags = strings(definition.tags);
  const group = str(definition.group);
  if (check === 'datadog.agent.up') return agentUp(context, tags, group);
  const response = await context.call<Json>({
    method: 'GET',
    path: '/api/v1/monitor/groups/search',
    query: { query: `"${check.replace(/"/g, '')}"`, per_page: 100, page: 0 },
    cacheMs: 30_000,
  });
  const groups = (Array.isArray(response.groups) ? response.groups : [])
    .filter(isObject)
    .filter((entry) => {
      if (str(entry.type) !== 'service check') return false;
      const groupTags = [...strings(entry.group_tags), ...strings(entry.all_tags)];
      const name = str(entry.group) ?? '';
      if (group && name !== group && !groupTags.includes(group)) return false;
      return tags.every((tag) => groupTags.includes(tag) || name.split(',').includes(tag));
    });
  if (groups.length === 0) {
    throw new UnsupportedError(
      `The ${check} check can be shown only when a service check monitor watches it.`,
    );
  }
  const counts = { ok: 0, warn: 0, critical: 0, unknown: 0 };
  for (const entry of groups) counts[checkState(entry.status)] += 1;
  return summarize(counts, str(definition.grouping) === 'cluster' || groups.length > 1);
}
