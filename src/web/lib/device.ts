/**
 * The screen the wall runs on: keeping it awake, full screen, and moving the
 * picture a pixel now and then so a static wall does not burn in.
 */
import { useCallback, useEffect, useState } from 'react';

export const desktop = () =>
  typeof window === 'undefined' ? undefined : window.ddWallboardDesktop;

/** Keeps the display on while `active`: the desktop app's power blocker, or a browser wake lock. */
export function useKeepAwake(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const bridge = desktop();
    if (bridge) {
      bridge.setKeepAwake(true);
      return () => bridge.setKeepAwake(false);
    }
    type Sentinel = { release(): Promise<void>; released?: boolean };
    const wakeLock = (
      navigator as Navigator & {
        wakeLock?: { request(type: 'screen'): Promise<Sentinel> };
      }
    ).wakeLock;
    if (!wakeLock) return;
    let sentinel: Sentinel | undefined;
    let stopped = false;
    const acquire = () => {
      if (stopped || document.visibilityState !== 'visible') return;
      wakeLock
        .request('screen')
        .then((s) => {
          if (stopped) void s.release().catch(() => {});
          else sentinel = s;
        })
        .catch(() => {
          // Refused (no user gesture yet, or battery saver). The wall still works.
        });
    };
    // The browser drops the lock whenever the tab is hidden; take it again on return.
    const onVisible = () => {
      if (!sentinel || sentinel.released) acquire();
    };
    acquire();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pointerdown', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, [active]);
}

/** Full screen through the desktop bridge in the app, or the Fullscreen API in a browser. */
export function useFullScreen(): { on: boolean; toggle(): void; available: boolean } {
  const bridge = desktop();
  // The desktop app's full screen does not show in document.fullscreenElement; a
  // window that covers the whole screen is the best sign of it.
  const coversScreen = () =>
    typeof screen !== 'undefined' &&
    window.innerWidth >= screen.width &&
    window.innerHeight >= screen.height;
  const [on, setOn] = useState(() => (bridge ? coversScreen() : !!document.fullscreenElement));
  useEffect(() => {
    if (bridge) {
      const onResize = () => setOn(coversScreen());
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
    const onChange = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [bridge]);
  const toggle = useCallback(() => {
    if (bridge) {
      bridge.setFullScreen(!on);
      setOn(!on);
      return;
    }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }, [bridge, on]);
  const available = !!bridge || (typeof document !== 'undefined' && !!document.fullscreenEnabled);
  return { on, toggle, available };
}

/** A slow walk around a 2-pixel square, one step a minute. */
const SHIFTS: [number, number][] = [
  [0, 0],
  [1, 0],
  [2, 1],
  [1, 2],
  [0, 2],
  [-1, 1],
  [-2, 0],
  [-1, -1],
  [0, -2],
  [1, -1],
];

export function useBurnInShift(active: boolean): [number, number] {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setStep((s) => (s + 1) % SHIFTS.length), 60_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return active ? SHIFTS[step]! : [0, 0];
}

/** The window's size, updated on resize. */
export function useViewport(): { width: number; height: number } {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setSize(read()));
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return size;
}

/** The smallest rem, in pixels. A wall held to one page may go below it, as far as `ONE_PAGE_MIN_REM`. */
export const MIN_REM = 12;
export const ONE_PAGE_MIN_REM = 4;

/** The rem in pixels for a window height and density, matching tokens.css. */
export function remFor(height: number, density: number, least: number = MIN_REM): number {
  return Math.min(48, Math.max(least, (height / 67.5) * density));
}

export const DENSITY_SCALE = { comfortable: 1, compact: 0.875 } as const;

/**
 * The rem the control bar and the key list are drawn at, in pixels. It ignores
 * density and the one-page shrink, and stays at 15 until the window is taller
 * than 1350 pixels, so the controls keep one size on a desk monitor and grow
 * on a large panel.
 */
export function uiRemFor(height: number): number {
  return Math.min(24, Math.max(15, height / 90));
}
