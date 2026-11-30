/** Pure rules for the monitor summary: order, counts and the tile's tone. */
import type {
  MonitorItem,
  MonitorState,
  MonitorsData,
  Tone,
  ToneLevel,
  WidgetOf,
} from '../../../shared/model';

/** Worst first. */
export const STATE_RANK: Record<MonitorState, number> = {
  alert: 0,
  warn: 1,
  no_data: 2,
  unknown: 3,
  muted: 4,
  ok: 5,
};

export const STATE_LABEL: Record<MonitorState, string> = {
  alert: 'Alert',
  warn: 'Warn',
  no_data: 'No data',
  unknown: 'Unknown',
  muted: 'Muted',
  ok: 'OK',
};

/** The status color a state's mark takes. */
export const STATE_LEVEL: Record<MonitorState, ToneLevel> = {
  alert: 'critical',
  warn: 'warning',
  no_data: 'neutral',
  unknown: 'neutral',
  muted: 'neutral',
  ok: 'good',
};

/** Worst state first; within a state, higher priority (P1) first, then the newest change. */
export function worstFirst(items: readonly MonitorItem[]): MonitorItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const rank = STATE_RANK[a.item.state] - STATE_RANK[b.item.state];
      if (rank) return rank;
      const pa = a.item.priority ?? 99;
      const pb = b.item.priority ?? 99;
      if (pa !== pb) return pa - pb;
      const since = (b.item.since ?? 0) - (a.item.since ?? 0);
      return since || a.index - b.index;
    })
    .map(({ item }) => item);
}

function count(data: MonitorsData, state: MonitorState): number {
  return data.counts[state] ?? 0;
}

export function totalCount(data: MonitorsData): number {
  return (Object.keys(STATE_RANK) as MonitorState[]).reduce((sum, s) => sum + count(data, s), 0);
}

/** True when every counted monitor is OK (muted ones aside) and there is at least one. */
export function allOk(data: MonitorsData): boolean {
  return (
    count(data, 'ok') > 0 &&
    count(data, 'alert') === 0 &&
    count(data, 'warn') === 0 &&
    count(data, 'no_data') === 0 &&
    count(data, 'unknown') === 0
  );
}

/** The figures the counts view shows: each of alert, warn, no data and OK that has any. */
export function countEntries(
  data: MonitorsData,
  hideOk: boolean,
): { state: MonitorState; count: number }[] {
  const states: MonitorState[] = ['alert', 'warn', 'no_data', 'ok'];
  const entries = states
    .map((state) => ({ state, count: count(data, state) }))
    .filter((entry) => entry.count > 0);
  const problems = entries.filter((entry) => entry.state !== 'ok');
  return hideOk && problems.length > 0 ? problems : entries;
}

/**
 * The tile's state. With fill emphasis: critical when any monitor alerts,
 * warning when any warns, good when all are OK; otherwise none.
 */
export function monitorsTone(widget: WidgetOf<'monitors'>, data: MonitorsData): Tone | undefined {
  if (widget.spec.emphasis !== 'fill') return undefined;
  if (count(data, 'alert') > 0) return { level: 'critical', emphasis: 'fill' };
  if (count(data, 'warn') > 0) return { level: 'warning', emphasis: 'fill' };
  if (allOk(data)) return { level: 'good', emphasis: 'fill' };
  return undefined;
}
