import { useCallback, useEffect, useRef, useState } from 'react';

export interface Paging {
  page: number;
  /** -1 when the last turn went backwards, 1 otherwise. */
  direction: 1 | -1;
  paused: boolean;
  /** Increments on every turn, so the progress line restarts its fill. */
  turn: number;
  /** True in the last few seconds before the wall turns by itself. */
  nearTurn: boolean;
  go(page: number): void;
  next(): void;
  prev(): void;
  setPaused(paused: boolean): void;
}

/** Seconds before a turn when the next page's data is fetched. */
export const PREFETCH_SECONDS = 6;

/**
 * Which page is showing, and the timer that turns pages by itself every
 * `dwellMs` (0 is off). Pausing keeps the time left on the current page.
 */
export function usePaging(count: number, dwellMs: number, initial = 0): Paging {
  const [page, setPage] = useState(() => Math.max(0, Math.min(count - 1, initial)));
  const [direction, setDirection] = useState<1 | -1>(1);
  const [paused, setPaused] = useState(false);
  const [turn, setTurn] = useState(0);
  const [nearTurn, setNearTurn] = useState(false);
  const left = useRef(dwellMs);

  const go = useCallback(
    (target: number) => {
      if (count <= 0) return;
      const wrapped = ((target % count) + count) % count;
      setDirection(target < page ? -1 : 1);
      setPage(wrapped);
      setTurn((t) => t + 1);
    },
    [count, page],
  );

  // Keep the page in range when the layout changes (resize, density).
  useEffect(() => {
    if (count > 0 && page >= count) setPage(count - 1);
  }, [count, page]);

  // A new turn, a new dwell time or a new page count starts the full dwell again.
  useEffect(() => {
    left.current = dwellMs;
  }, [turn, dwellMs, count]);

  useEffect(() => {
    setNearTurn(false);
    if (paused || dwellMs <= 0 || count <= 1) return;
    const started = Date.now();
    const remaining = left.current;
    const prefetchIn = Math.max(0, remaining - PREFETCH_SECONDS * 1000);
    const near = window.setTimeout(() => setNearTurn(true), prefetchIn);
    const timer = window.setTimeout(() => {
      setPage((current) => (current + 1) % count);
      setDirection(1);
      setTurn((t) => t + 1);
    }, remaining);
    return () => {
      window.clearTimeout(near);
      window.clearTimeout(timer);
      left.current = Math.max(0, remaining - (Date.now() - started));
    };
  }, [paused, dwellMs, count, turn]);

  return {
    page: Math.max(0, Math.min(count - 1, page)),
    direction,
    paused,
    turn,
    nearTurn,
    go,
    next: useCallback(() => go(page + 1), [go, page]),
    prev: useCallback(() => {
      if (count <= 0) return;
      setDirection(-1);
      setPage((current) => (current - 1 + count) % count);
      setTurn((t) => t + 1);
    }, [count]),
    setPaused,
  };
}
