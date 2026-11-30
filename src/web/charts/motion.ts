/**
 * Motion: new data settles in over --t-data. Nothing loops. The tokens zero
 * --t-data for viewers who ask for reduced motion, so these respect it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** --t-data in ms, read from the page; 0 outside a browser. */
export function dataDuration(): number {
  if (typeof document === 'undefined') return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--t-data').trim();
  const ms = raw.endsWith('ms') ? parseFloat(raw) : raw.endsWith('s') ? parseFloat(raw) * 1000 : 0;
  return Number.isFinite(ms) ? ms : 0;
}

/** The ease of --ease, cubic-bezier(0.2, 0.7, 0.2, 1), close enough for numbers. */
export function easeOut(t: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
}

/** Where a tween from `from` to `to` is after `elapsed` of `duration` ms. */
export function tweenAt(from: number, to: number, elapsed: number, duration: number): number {
  if (duration <= 0 || elapsed >= duration) return to;
  return from + (to - from) * easeOut(elapsed / duration);
}

/**
 * A number that glides to each new target over --t-data. The first value
 * shows at once; nulls and non-finite values switch instantly.
 */
export function useTween(target: number | null): number | null {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  shownRef.current = shown;
  useEffect(() => {
    const from = shownRef.current;
    if (target === null || from === null || !Number.isFinite(target) || !Number.isFinite(from)) {
      setShown(target);
      return;
    }
    if (from === target) return;
    const duration = dataDuration();
    if (duration <= 0) {
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const value = tweenAt(from, target, now - start, duration);
      setShown(value);
      if (value !== target) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

export interface Layer<T> {
  id: number;
  value: T;
  /** 'in' while fading in over the old layer, 'out' while fading away, 'still' otherwise. */
  phase: 'in' | 'out' | 'still';
}

/**
 * Layers for crossfading between renders of new data: the old render fades out
 * while the new one fades in, so a chart is never empty between the two.
 */
export function useCrossfade<T>(value: T): Layer<T>[] {
  const [layers, setLayers] = useState<Layer<T>[]>(() => [{ id: 0, value, phase: 'still' }]);
  const last = useRef(value);
  const next = useRef(1);
  useLayoutEffect(() => {
    if (Object.is(last.current, value)) return;
    last.current = value;
    const duration = dataDuration();
    const id = next.current++;
    if (duration <= 0) {
      setLayers([{ id, value, phase: 'still' }]);
      return;
    }
    setLayers((current) => {
      const top = current[current.length - 1]!;
      return [
        { ...top, phase: 'out' },
        { id, value, phase: 'in' },
      ];
    });
    const timer = window.setTimeout(() => {
      setLayers((current) =>
        current.filter((l) => l.id === id).map((l) => ({ ...l, phase: 'still' })),
      );
    }, duration + 30);
    return () => window.clearTimeout(timer);
  }, [value]);
  return layers;
}
