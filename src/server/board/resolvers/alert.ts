import type { TimeRange } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { num, type RawRequest } from '../raw';

interface RawMonitor {
  type?: string;
  query?: string;
  name?: string;
}

const UNIT_MS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

export interface MonitorQuery {
  /** The metric query the monitor evaluates, as a legacy `q`. */
  q: string;
  /** The time aggregation of the monitor: avg, sum, min, max, last... */
  aggregator: string;
  /** The monitor's own evaluation window, in ms. */
  evaluationMs?: number;
}

/**
 * Splits a metric monitor query, such as
 * `avg(last_5m):avg:system.cpu.user{env:prod} by {host} > 90`.
 */
export function parseMonitorQuery(query: string): MonitorQuery | undefined {
  const match = /^\s*(\w+)\(([^)]*)\)\s*:\s*(.+?)\s*(?:>=|<=|>|<|==|!=)\s*-?[\d.e+]+\s*$/s.exec(
    query,
  );
  if (!match) return undefined;
  const reducer = match[1]!;
  const window = /^last_(\d+)(m|h|d|w)$/.exec(match[2]!.trim());
  const evaluationMs = window ? Number(window[1]) * UNIT_MS[window[2]!]! : undefined;
  return {
    q: match[3]!,
    aggregator: reducer === 'percentile' ? 'avg' : reducer,
    ...(evaluationMs ? { evaluationMs } : {}),
  };
}

/** The monitor behind an alert_graph or alert_value widget, as a request we can run. */
export async function alertRequest(
  context: ResolveContext,
  displayType: 'line' | 'bars' = 'line',
): Promise<{ request: RawRequest; evaluationRange?: TimeRange }> {
  const id = num(context.definition.alert_id);
  if (id === undefined) throw new UnsupportedError('This alert widget does not name a monitor.');
  const monitor = await context.call<RawMonitor>({
    method: 'GET',
    path: `/api/v1/monitor/${id}`,
    cacheMs: 60_000,
  });
  if (monitor.type !== 'metric alert' && monitor.type !== 'query alert') {
    throw new UnsupportedError('Only metric monitors can be drawn from their query.');
  }
  const parsed = monitor.query ? parseMonitorQuery(monitor.query) : undefined;
  if (!parsed) throw new UnsupportedError('This monitor query is too complex to draw.');
  return {
    request: { q: parsed.q, aggregator: parsed.aggregator, display_type: displayType },
    ...(parsed.evaluationMs
      ? { evaluationRange: { from: context.now - parsed.evaluationMs, to: context.now } }
      : {}),
  };
}
