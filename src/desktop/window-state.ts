import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the app remembers between runs. */
export interface DesktopState {
  /** The window's normal (not maximized, not full screen) bounds. */
  bounds?: Rectangle;
  maximized: boolean;
  fullScreen: boolean;
  /**
   * The port the local server used last time. Reusing it keeps the page's
   * origin, and with it the web app's saved settings, the same across runs.
   */
  port?: number;
}

export const MIN_WIDTH = 640;
export const MIN_HEIGHT = 400;
/** How much of a saved window must still be on some screen for it to reopen there. */
const MIN_VISIBLE = 96;

export const EMPTY_STATE: DesktopState = { maximized: false, fullScreen: false };

/** Reads the state file's text. Anything missing or malformed falls back to defaults. */
export function parseDesktopState(text: string | undefined): DesktopState {
  if (!text) return { ...EMPTY_STATE };
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...EMPTY_STATE };
    raw = parsed as Record<string, unknown>;
  } catch {
    return { ...EMPTY_STATE };
  }
  const state: DesktopState = {
    maximized: raw.maximized === true,
    fullScreen: raw.fullScreen === true,
  };
  const bounds = asRectangle(raw.bounds);
  if (bounds) state.bounds = bounds;
  if (
    typeof raw.port === 'number' &&
    Number.isInteger(raw.port) &&
    raw.port >= 1024 &&
    raw.port <= 65535
  ) {
    state.port = raw.port;
  }
  return state;
}

function asRectangle(value: unknown): Rectangle | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const r = value as Record<string, unknown>;
  const nums = [r.x, r.y, r.width, r.height];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  const [x, y, width, height] = nums.map((n) => Math.round(n as number)) as [
    number,
    number,
    number,
    number,
  ];
  if (width <= 0 || height <= 0) return undefined;
  return { x, y, width, height };
}

/** The size and place for the window on first run: most of the primary screen, centered. */
export function defaultBounds(primary: Rectangle): Rectangle {
  const width = Math.max(
    Math.min(MIN_WIDTH, primary.width),
    Math.min(1600, Math.round(primary.width * 0.8)),
  );
  const height = Math.max(
    Math.min(MIN_HEIGHT, primary.height),
    Math.min(1000, Math.round(primary.height * 0.8)),
  );
  return center({ width, height }, primary);
}

function center(size: { width: number; height: number }, area: Rectangle): Rectangle {
  return {
    x: area.x + Math.round((area.width - size.width) / 2),
    y: area.y + Math.round((area.height - size.height) / 2),
    width: size.width,
    height: size.height,
  };
}

function overlap(a: Rectangle, b: Rectangle): { width: number; height: number } {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

/**
 * Where to open the window, given the screens attached now. A window saved on
 * a screen that is gone, or mostly off every screen, opens centered on the
 * primary screen at its saved size (shrunk to fit).
 */
export function placeWindow(
  saved: Rectangle | undefined,
  workAreas: readonly Rectangle[],
  primary: Rectangle,
): Rectangle {
  if (!saved) return defaultBounds(primary);
  const home = workAreas
    .map((area) => ({ area, seen: overlap(saved, area) }))
    .filter(({ seen }) => seen.width >= MIN_VISIBLE && seen.height >= MIN_VISIBLE)
    .sort((a, b) => b.seen.width * b.seen.height - a.seen.width * a.seen.height)[0]?.area;
  const area = home ?? primary;
  const width = clamp(saved.width, Math.min(MIN_WIDTH, area.width), area.width);
  const height = clamp(saved.height, Math.min(MIN_HEIGHT, area.height), area.height);
  if (!home) return center({ width, height }, area);
  return {
    x: clamp(saved.x, area.x, area.x + area.width - width),
    y: clamp(saved.y, area.y, area.y + area.height - height),
    width,
    height,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** A small JSON file for `DesktopState`. Reads and writes are synchronous so a quit cannot cut one short. */
export function createStateFile(file: string) {
  return {
    file,
    load(): DesktopState {
      try {
        return parseDesktopState(readFileSync(file, 'utf8'));
      } catch {
        return { ...EMPTY_STATE };
      }
    },
    save(state: DesktopState): void {
      const temp = `${file}.${process.pid}.tmp`;
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`);
        renameSync(temp, file);
      } catch {
        // Losing the window position is not worth interrupting anyone for.
        rmSync(temp, { force: true });
      }
    },
  };
}
