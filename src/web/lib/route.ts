/**
 * Hash routes, so the app works from any server path and a kiosk browser can
 * be pointed straight at one wall:
 *
 *   #/                    decide: setup, the last board, or the picker
 *   #/connect             setup
 *   #/dashboards          the picker
 *   #/board/<id>?tf=4h&tab=2&theme=dark&page=2&rotate=30&density=compact&fit=one&var.env=prod
 *
 * `tf` is a preset or `default` (the dashboard's own). `tab` is a tab's name
 * (any case), its 1-based position, or `all`. `fit=one` holds the dashboard,
 * or each of its tabs, to one page. `lists=top` keeps list rows tall and
 * leaves out the ones that do not fit.
 */
import type { ThemeSetting, TimeframeId } from '../../shared/model';
import { isTimeframeId } from '../../shared/timeframes';

export type Density = 'comfortable' | 'compact';

/** `auto` splits a tall dashboard into pages; `one` fits it on one page whatever its height. */
export type Fit = 'auto' | 'one';

/** `all` shortens list rows until every row shows; `top` keeps them tall and drops the rest. */
export type Lists = 'all' | 'top';

/** Seconds a page stays before the wall turns to the next. 0 is off. */
export const ROTATE_CHOICES = [15, 30, 60, 0] as const;
export type RotateSeconds = (typeof ROTATE_CHOICES)[number];
export const DEFAULT_ROTATE: RotateSeconds = 30;

export interface BoardParams {
  timeframe?: TimeframeId;
  /** A tab's name, its 1-based position, or "all", as written in the address. */
  tab?: string;
  theme?: ThemeSetting;
  /** 1-based, as a person would write it. */
  page?: number;
  rotate?: RotateSeconds;
  density?: Density;
  fit?: Fit;
  lists?: Lists;
  /** Template variable values by name. */
  variables: Record<string, string[]>;
}

export type Route =
  | { name: 'home' }
  | { name: 'connect' }
  | { name: 'dashboards' }
  | { name: 'board'; id: string; params: BoardParams };

function isTheme(value: string | null): value is ThemeSetting {
  return value === 'dark' || value === 'light' || value === 'system';
}

export function parseRotate(value: string | null | undefined): RotateSeconds | undefined {
  if (value === null || value === undefined) return undefined;
  if (value === 'off') return 0;
  const n = Number(value);
  return (ROTATE_CHOICES as readonly number[]).includes(n) ? (n as RotateSeconds) : undefined;
}

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const queryAt = raw.indexOf('?');
  const path = (queryAt === -1 ? raw : raw.slice(0, queryAt)).replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(queryAt === -1 ? '' : raw.slice(queryAt + 1));

  if (path === '/connect') return { name: 'connect' };
  if (path === '/dashboards') return { name: 'dashboards' };
  const board = /^\/board\/([^/]+)$/.exec(path);
  if (board) {
    let id: string;
    try {
      id = decodeURIComponent(board[1]!);
    } catch {
      return { name: 'home' };
    }
    const params: BoardParams = { variables: {} };
    const tf = query.get('tf');
    if (isTimeframeId(tf)) params.timeframe = tf;
    const tab = query.get('tab')?.trim();
    if (tab) params.tab = tab;
    const theme = query.get('theme');
    if (isTheme(theme)) params.theme = theme;
    const page = Number(query.get('page'));
    if (Number.isInteger(page) && page >= 1) params.page = page;
    const rotate = parseRotate(query.get('rotate'));
    if (rotate !== undefined) params.rotate = rotate;
    const density = query.get('density');
    if (density === 'compact' || density === 'comfortable') params.density = density;
    const fit = query.get('fit');
    if (fit === 'one' || fit === 'auto') params.fit = fit;
    const lists = query.get('lists');
    if (lists === 'all' || lists === 'top') params.lists = lists;
    for (const [key, value] of query) {
      if (!key.startsWith('var.') || key.length <= 4) continue;
      const name = key.slice(4);
      const values = value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      if (values.length > 0) params.variables[name] = values;
    }
    return { name: 'board', id, params };
  }
  return { name: 'home' };
}

export function formatRoute(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'connect':
      return '#/connect';
    case 'dashboards':
      return '#/dashboards';
    case 'board': {
      const { params } = route;
      const query: string[] = [];
      if (params.timeframe) query.push(`tf=${params.timeframe}`);
      if (params.tab) query.push(`tab=${encodeURIComponent(params.tab)}`);
      if (params.theme) query.push(`theme=${params.theme}`);
      if (params.page && params.page > 1) query.push(`page=${params.page}`);
      if (params.rotate !== undefined) query.push(`rotate=${params.rotate || 'off'}`);
      if (params.density) query.push(`density=${params.density}`);
      if (params.fit) query.push(`fit=${params.fit}`);
      if (params.lists) query.push(`lists=${params.lists}`);
      for (const [name, values] of Object.entries(params.variables)) {
        query.push(`var.${encodeURIComponent(name)}=${values.map(encodeURIComponent).join(',')}`);
      }
      const id = encodeURIComponent(route.id);
      return `#/board/${id}${query.length ? `?${query.join('&')}` : ''}`;
    }
  }
}
