import { describe, expect, it, vi } from 'vitest';
import { formatRoute, parseRoute } from '../../src/web/lib/route';
import { LineSplitter, readNdjson } from '../../src/web/lib/ndjson';
import { backoff, RefreshScheduler, type Clock } from '../../src/web/lib/scheduler';
import { changedLabel, orderDashboards } from '../../src/web/app/Picker';

describe('routes', () => {
  it('reads the fixed screens', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/connect')).toEqual({ name: 'connect' });
    expect(parseRoute('#/dashboards/')).toEqual({ name: 'dashboards' });
    expect(parseRoute('#/nowhere')).toEqual({ name: 'home' });
  });

  it('reads a kiosk link with every setting', () => {
    expect(
      parseRoute(
        '#/board/abc-123?tf=4h&theme=dark&page=2&rotate=30&density=compact&fit=one&lists=top&var.env=prod&var.region=us-east,us-west',
      ),
    ).toEqual({
      name: 'board',
      id: 'abc-123',
      params: {
        timeframe: '4h',
        theme: 'dark',
        page: 2,
        rotate: 30,
        density: 'compact',
        fit: 'one',
        lists: 'top',
        variables: { env: ['prod'], region: ['us-east', 'us-west'] },
      },
    });
  });

  it('ignores values it does not know', () => {
    expect(
      parseRoute('#/board/x?tf=5y&theme=pink&page=0&rotate=7&density=huge&fit=two&lists=some'),
    ).toEqual({
      name: 'board',
      id: 'x',
      params: { variables: {} },
    });
  });

  it('reads rotate=off and rotate=0 as no turning', () => {
    const off = parseRoute('#/board/x?rotate=off');
    const zero = parseRoute('#/board/x?rotate=0');
    expect(off.name === 'board' && off.params.rotate).toBe(0);
    expect(zero.name === 'board' && zero.params.rotate).toBe(0);
  });

  it('writes what it reads', () => {
    const route = parseRoute('#/board/a%2Fb?tf=1w&rotate=off&var.env=prod');
    expect(route).toMatchObject({ name: 'board', id: 'a/b' });
    expect(formatRoute(route)).toBe('#/board/a%2Fb?tf=1w&rotate=off&var.env=prod');
    expect(parseRoute(formatRoute(route))).toEqual(route);
  });
});

describe('NDJSON', () => {
  it('joins a line split across chunks', () => {
    const s = new LineSplitter();
    expect(s.push('{"a":')).toEqual([]);
    expect(s.push('1}\n{"b"')).toEqual(['{"a":1}']);
    expect(s.push(':2}\n')).toEqual(['{"b":2}']);
    expect(s.flush()).toEqual([]);
  });

  it('splits many lines in one chunk and keeps a last line with no newline', () => {
    const s = new LineSplitter();
    expect(s.push('1\r\n2\n\n3\n4')).toEqual(['1', '2', '3']);
    expect(s.flush()).toEqual(['4']);
  });

  it('reads a byte stream, including a character split between chunks', async () => {
    const bytes = new TextEncoder().encode('{"w":"é"}\n{"w":"b"}\n');
    const cut = 7; // inside the two bytes of "é"
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    const seen: unknown[] = [];
    await readNdjson(body, (v) => seen.push(v));
    expect(seen).toEqual([{ w: 'é' }, { w: 'b' }]);
  });

  it('skips a broken line and keeps going', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"a":1}\n{oops\n{"b":2}\n'));
        controller.close();
      },
    });
    const seen: unknown[] = [];
    await readNdjson(body, (v) => seen.push(v));
    expect(seen).toEqual([{ a: 1 }, { b: 2 }]);
  });
});

/** A clock the test moves by hand. */
function fakeClock() {
  let now = 0;
  let timers: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  const clock: Clock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = next++;
      timers.push({ at: now + ms, fn, id });
      return id;
    },
    clearTimeout: (id) => {
      timers = timers.filter((t) => t.id !== id);
    },
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const first = timers[0];
      if (!first || first.at > end) break;
      timers.shift();
      now = first.at;
      first.fn();
    }
    now = end;
  };
  return { clock, advance };
}

describe('refresh scheduler', () => {
  it('asks for every active widget at once, then each when its refresh is due', () => {
    const { clock, advance } = fakeClock();
    const calls: string[][] = [];
    const s = new RefreshScheduler({ clock, onDue: (ids) => calls.push(ids), batchWindow: 2000 });
    s.setActive(['a', 'b', 'c']);
    expect(calls).toEqual([]);
    advance(0);
    expect(calls).toEqual([['a', 'b', 'c']]);

    s.settle('a', 30_000);
    s.settle('b', 31_000); // within the batch window of a
    s.settle('c', 60_000);
    advance(29_999);
    expect(calls).toHaveLength(1);
    advance(1);
    expect(calls[1]).toEqual(['a', 'b']);
    s.settle('a', 30_000);
    s.settle('b', 30_000);
    advance(30_000);
    // c (due at 60 s) and a and b (due again at 60 s) share one request.
    expect(calls[2]).toEqual(['a', 'b', 'c']);
  });

  it('does not ask again for a widget whose request is still running', () => {
    const { clock, advance } = fakeClock();
    const calls: string[][] = [];
    const s = new RefreshScheduler({ clock, onDue: (ids) => calls.push(ids) });
    s.setActive(['a']);
    advance(0);
    s.setActive(['a', 'b']);
    advance(0);
    expect(calls).toEqual([['a'], ['b']]);
  });

  it('keeps inactive widgets waiting until they are active and due', () => {
    const { clock, advance } = fakeClock();
    const calls: string[][] = [];
    const s = new RefreshScheduler({ clock, onDue: (ids) => calls.push(ids) });
    s.setActive(['a']);
    advance(0);
    s.settle('a', 10_000);
    s.setActive(['b']);
    advance(0);
    expect(calls).toEqual([['a'], ['b']]);
    s.settle('b', 10_000);
    advance(20_000);
    // b is due again; a is not active, so it is not asked for.
    expect(calls[2]).toEqual(['b']);
    s.setActive(['a']);
    advance(0);
    expect(calls[3]).toEqual(['a']);
  });

  it('backs off after failures and starts over when everything is invalidated', () => {
    const { clock, advance } = fakeClock();
    const calls: string[][] = [];
    const s = new RefreshScheduler({ clock, onDue: (ids) => calls.push(ids) });
    s.setActive(['a']);
    advance(0);
    s.fail(['a']);
    advance(backoff(1) - 1);
    expect(calls).toHaveLength(1);
    advance(1);
    expect(calls).toHaveLength(2);
    s.fail(['a']);
    expect(backoff(2)).toBe(2 * backoff(1));
    s.invalidateAll();
    advance(0);
    expect(calls).toHaveLength(3);
    expect(backoff(10)).toBe(120_000);
  });

  it('stops after dispose', () => {
    const { clock, advance } = fakeClock();
    const onDue = vi.fn();
    const s = new RefreshScheduler({ clock, onDue });
    s.setActive(['a']);
    s.dispose();
    advance(1000);
    expect(onDue).not.toHaveBeenCalled();
  });
});

describe('picker helpers', () => {
  it('puts recently shown boards first, then the rest by title', () => {
    const list = [
      { id: '1', title: 'Zeta', layout: 'ordered' as const },
      { id: '2', title: 'Alpha', layout: 'ordered' as const },
      { id: '3', title: 'Mid', layout: 'free' as const },
    ];
    expect(orderDashboards(list, ['3', '1']).map((d) => d.id)).toEqual(['3', '1', '2']);
  });

  it('says when a board changed', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(changedLabel('2026-11-30T08:00:00Z', now)).toBe('Changed today');
    expect(changedLabel('2026-11-29T08:00:00Z', now)).toBe('Changed yesterday');
    expect(changedLabel('2026-11-20T12:00:00Z', now)).toBe('Changed 10 days ago');
    expect(changedLabel(undefined, now)).toBeUndefined();
  });
});
