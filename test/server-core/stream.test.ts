import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import type { DataLine, WidgetResult } from '../../src/shared/model';
import { streamData } from '../../src/server/http/data';
import type { DataSource } from '../../src/server/types';

/** A response whose buffer is always full, so every write waits for 'drain'. */
class FullResponse extends EventEmitter {
  statusCode = 0;
  writableEnded = false;
  lines: DataLine[] = [];
  maxDrainListeners = 0;
  setHeader() {}
  flushHeaders() {}
  write(chunk: string) {
    this.lines.push(JSON.parse(chunk) as DataLine);
    queueMicrotask(() => {
      this.maxDrainListeners = Math.max(this.maxDrainListeners, this.listenerCount('drain'));
      setTimeout(() => this.emit('drain'), 1);
    });
    return false;
  }
  end() {
    this.writableEnded = true;
  }
}

const ok: WidgetResult = {
  ok: true,
  data: { kind: 'value', value: 1 },
  range: { from: 0, to: 1 },
  fetchedAt: 1,
  refreshIn: 1000,
};

const source: DataSource = {
  listDashboards: async () => [],
  getBoard: async () => {
    throw new Error('unused');
  },
  resolveWidget: async () => ok,
};

describe('streamData backpressure', () => {
  it('shares one drain wait across workers and writes every line', async () => {
    const res = new FullResponse();
    const ids = Array.from({ length: 30 }, (_, i) => `w${i}`);
    await streamData(
      res as unknown as ServerResponse,
      source,
      { dashboardId: 'd', timeframe: '1h', variables: {}, widgetIds: ids },
      new AbortController().signal,
      String,
    );
    expect(res.lines.map((l) => l.widgetId).sort()).toEqual([...ids].sort());
    expect(res.maxDrainListeners).toBe(1);
    expect(res.listenerCount('drain')).toBe(0);
    expect(res.listenerCount('close')).toBe(0);
    expect(res.writableEnded).toBe(true);
  });
});
