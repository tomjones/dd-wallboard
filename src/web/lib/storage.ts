/**
 * Small preferences kept in this browser: the theme, the boards shown
 * recently, and per-board settings. Storage can be missing or full (a private
 * window, a locked-down kiosk), so every read and write tolerates failure.
 */
import type { ThemeSetting, TimeframeId } from '../../shared/model';
import { isTimeframeId } from '../../shared/timeframes';
import { parseRotate, type Density, type Fit, type Lists, type RotateSeconds } from './route';

const PREFIX = 'ddw.';

function read<T>(key: string): T | undefined {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw === null ? undefined : (JSON.parse(raw) as T);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage is unavailable; the setting lasts until the page closes.
  }
}

export function loadTheme(): ThemeSetting | undefined {
  const value = read<string>('theme');
  return value === 'dark' || value === 'light' || value === 'system' ? value : undefined;
}

export function saveTheme(theme: ThemeSetting): void {
  write('theme', theme);
}

const RECENT_LIMIT = 12;

/** Board ids, most recently shown first. */
export function loadRecent(): string[] {
  const value = read<unknown>('recent');
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function rememberShown(id: string): void {
  write('recent', [id, ...loadRecent().filter((v) => v !== id)].slice(0, RECENT_LIMIT));
}

export function forgetShown(id: string): void {
  write(
    'recent',
    loadRecent().filter((v) => v !== id),
  );
}

export interface BoardPrefs {
  /** Set only once the person picks a timeframe on this board; until then it opens on its default. */
  timeframe?: TimeframeId;
  /** The tab shown last: its name, or "all". */
  tab?: string;
  variables?: Record<string, string[]>;
  rotate?: RotateSeconds;
  density?: Density;
  fit?: Fit;
  lists?: Lists;
}

export function loadBoardPrefs(id: string): BoardPrefs {
  const raw = read<Record<string, unknown>>(`board.${id}`);
  if (!raw || typeof raw !== 'object') return {};
  const prefs: BoardPrefs = {};
  // Older versions saved `timeframe` whether or not it was chosen, so it is not read.
  if (isTimeframeId(raw.chosenTimeframe)) prefs.timeframe = raw.chosenTimeframe;
  if (typeof raw.tab === 'string' && raw.tab) prefs.tab = raw.tab;
  const rotate = parseRotate(raw.rotate === undefined ? undefined : String(raw.rotate));
  if (rotate !== undefined) prefs.rotate = rotate;
  if (raw.density === 'compact' || raw.density === 'comfortable') prefs.density = raw.density;
  if (raw.fit === 'one' || raw.fit === 'auto') prefs.fit = raw.fit;
  if (raw.lists === 'all' || raw.lists === 'top') prefs.lists = raw.lists;
  if (raw.variables && typeof raw.variables === 'object') {
    const variables: Record<string, string[]> = {};
    for (const [name, values] of Object.entries(raw.variables as Record<string, unknown>)) {
      if (Array.isArray(values)) variables[name] = values.filter((v) => typeof v === 'string');
    }
    prefs.variables = variables;
  }
  return prefs;
}

export function saveBoardPrefs(id: string, prefs: BoardPrefs): void {
  const { timeframe, ...rest } = prefs;
  write(`board.${id}`, { ...rest, ...(timeframe ? { chosenTimeframe: timeframe } : {}) });
}
