import type { ServerResponse } from 'node:http';
import type { DataLine, DataRequest, WidgetResult } from '../../shared/model';
import type { DataSource } from '../types';

/** Widgets resolved at once for one request. The Datadog client caps its own calls further. */
export const DATA_CONCURRENCY = 12;

/**
 * Writes one DataLine per widget as each settles, then ends the response. Stops
 * starting new widgets, and aborts those in progress, once `signal` aborts
 * (the browser went away).
 */
export async function streamData(
  res: ServerResponse,
  source: DataSource,
  request: DataRequest,
  signal: AbortSignal,
  clean: (error: unknown) => string,
): Promise<void> {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const ids = request.widgetIds;
  let next = 0;

  // Every worker that meets backpressure waits on the same promise, so the
  // response carries one drain and one close listener at most.
  let drained: Promise<void> | undefined;
  const waitForDrain = () =>
    (drained ??= new Promise<void>((resolve) => {
      const done = () => {
        res.off('drain', done);
        res.off('close', done);
        drained = undefined;
        resolve();
      };
      res.on('drain', done);
      res.on('close', done);
    }));

  const write = async (line: DataLine) => {
    if (signal.aborted || res.writableEnded) return;
    if (!res.write(`${JSON.stringify(line)}\n`)) await waitForDrain();
  };

  const worker = async () => {
    while (!signal.aborted && next < ids.length) {
      const widgetId = ids[next++]!;
      let result: WidgetResult;
      try {
        result = await source.resolveWidget({
          dashboardId: request.dashboardId,
          widgetId,
          timeframe: request.timeframe,
          variables: request.variables,
          signal,
        });
      } catch (error) {
        // resolveWidget promises never to reject; this keeps one bad widget from ending the stream.
        result = {
          ok: false,
          error: { code: 'internal', message: `This widget could not be loaded: ${clean(error)}` },
          refreshIn: 60_000,
        };
      }
      await write({ widgetId, result });
    }
  };

  const workers = Array.from({ length: Math.min(DATA_CONCURRENCY, ids.length) }, worker);
  await Promise.all(workers);
  if (!signal.aborted && !res.writableEnded) res.end();
}
