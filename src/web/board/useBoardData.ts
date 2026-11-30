import { useEffect, useRef, useState } from 'react';
import type { DataLine, TimeframeId, TimeRange, WidgetData, WidgetError } from '../../shared/model';
import { ApiFailure, describeFailure, streamData } from '../lib/api';
import { RefreshScheduler, realClock } from '../lib/scheduler';

export interface WidgetState {
  /** The latest good data, kept through failed refreshes and setting changes. */
  data?: WidgetData;
  range?: TimeRange;
  fetchedAt?: number;
  /** The latest failure. With data present, the data is shown and this is a quiet mark. */
  error?: WidgetError;
}

export interface BoardDataOptions {
  dashboardId: string;
  timeframe: TimeframeId;
  variables: Record<string, string[]>;
  /** The widgets to keep fresh now: the page on screen, and the next one shortly before it shows. */
  activeIds: readonly string[];
}

export interface BoardData {
  widgets: Record<string, WidgetState>;
  /** One quiet line for the header when the server stopped answering. */
  problem?: string;
}

/**
 * Fetches widget data in batches, reading the NDJSON stream so each widget
 * appears as soon as it resolves, and refreshes each one when it asks.
 */
export function useBoardData(options: BoardDataOptions): BoardData {
  const { dashboardId, timeframe, variables, activeIds } = options;
  const [widgets, setWidgets] = useState<Record<string, WidgetState>>({});
  const [problem, setProblem] = useState<string>();

  const queryKey = JSON.stringify([dashboardId, timeframe, variables]);
  const current = useRef({ queryKey, dashboardId, timeframe, variables });
  current.current = { queryKey, dashboardId, timeframe, variables };
  const requests = useRef(new Set<AbortController>());
  const schedulerRef = useRef<RefreshScheduler | null>(null);
  const hasData = useRef(false);

  // One scheduler per board.
  useEffect(() => {
    const inFlight = requests.current;
    const scheduler = new RefreshScheduler({
      clock: realClock,
      onDue: (ids) => {
        const {
          queryKey: key,
          dashboardId: board,
          timeframe: tf,
          variables: vars,
        } = current.current;
        const controller = new AbortController();
        inFlight.add(controller);
        const pending = new Set(ids);
        const onLine = (line: DataLine) => {
          if (current.current.queryKey !== key || !pending.has(line.widgetId)) return;
          pending.delete(line.widgetId);
          const { result } = line;
          setWidgets((prev) => {
            const before = prev[line.widgetId] ?? {};
            const next: WidgetState = result.ok
              ? { data: result.data, range: result.range, fetchedAt: result.fetchedAt }
              : { ...before, error: result.error };
            return { ...prev, [line.widgetId]: next };
          });
          if (result.ok) hasData.current = true;
          setProblem(undefined);
          scheduler.settle(line.widgetId, result.refreshIn);
        };
        streamData(
          { dashboardId: board, timeframe: tf, variables: vars, widgetIds: ids },
          onLine,
          controller.signal,
        )
          .then(() => {
            // Widgets the stream left out try again later.
            if (pending.size > 0) scheduler.fail([...pending]);
          })
          .catch((error: unknown) => {
            if (controller.signal.aborted) {
              scheduler.release([...pending]);
              return;
            }
            scheduler.fail([...pending]);
            if (current.current.queryKey !== key) return;
            if (error instanceof ApiFailure && (error.unreachable || error.status === 0)) {
              const time = new Date().toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              });
              setProblem(
                hasData.current
                  ? `The server stopped answering at ${time}. Showing the last data.`
                  : `The server stopped answering at ${time}. Trying again.`,
              );
            } else {
              setProblem(describeFailure(error));
            }
          })
          .finally(() => inFlight.delete(controller));
      },
    });
    schedulerRef.current = scheduler;
    return () => {
      scheduler.dispose();
      schedulerRef.current = null;
      for (const controller of inFlight) controller.abort();
      inFlight.clear();
    };
  }, [dashboardId]);

  // A new timeframe or variable: everything is due, and old requests are dropped.
  // The old data stays on screen until the new arrives.
  const firstKey = useRef(queryKey);
  useEffect(() => {
    if (firstKey.current === queryKey) return;
    firstKey.current = queryKey;
    for (const controller of requests.current) controller.abort();
    requests.current.clear();
    schedulerRef.current?.invalidateAll();
  }, [queryKey]);

  const activeKey = activeIds.join('\n');
  useEffect(() => {
    schedulerRef.current?.setActive(activeKey ? activeKey.split('\n') : []);
  }, [activeKey, dashboardId]);

  return { widgets, problem };
}
