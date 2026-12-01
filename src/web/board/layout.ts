/**
 * The wall's layout engine: a Board and the size of the screen in, pages of
 * positioned frames (in CSS pixels) out. Pure functions, so they are tested on
 * their own and the board component only draws what they return.
 *
 * Ordered boards sit on a 12-column grid. Each grid row of the board is a
 * "track"; the first row of a group is its heading and gets a band of its own
 * height. Rows stretch to fill the screen, up to a cap. A board taller than
 * one screen turns into as few pages as it needs, cut so the pages come out as
 * even as possible: between groups where the balance allows, and inside a
 * group at a row no widget crosses.
 *
 * Row heights follow content: rows of prose notes take the height their text
 * needs, rows of one-row value tiles keep a readable minimum, and the other
 * rows share what is left, up to the stretch cap.
 *
 * Free boards keep their author's arrangement and are scaled to the screen.
 * One up to twice the screen's height is fitted whole; a taller one is cut
 * into pages.
 *
 * `fit: 'one'` puts a whole board, or each tab of it, on one page whatever its
 * height. The wall first shrinks its rem until an ordered board fits
 * (`onePageScale`), so type and widgets get smaller together; a board that
 * still does not fit at the smallest rem is squeezed.
 *
 * A tabbed board is laid out one tab at a time; every page says which tab it
 * belongs to.
 */
import type { Board, BoardWidget, GroupWidget } from '../../shared/model';
import type { Density, Fit } from '../lib/route';
import { labelText } from '../widgets/other/noteLabel';
import { estimable, noteHeight } from './noteHeight';

export interface LayoutMetrics {
  /** Gutter between columns and between rows. */
  gap: number;
  /** The shortest a row may get before the board turns into pages. */
  minRow: number;
  /** The tallest a row may stretch, so a sparse board does not balloon. */
  maxRow: number;
  /** The band a group heading takes: the title and its rule. */
  headingHeight: number;
  /** The rem in pixels, for estimating how tall a note's text is. */
  rem: number;
  /** The least height of a row that holds one-row value tiles, so the figure reads across a room. */
  valueRow: number;
  /** From a group heading's rule to its first row of widgets. */
  headingGap: number;
  /** Space above a group heading, between one section and the next. */
  sectionGap: number;
}

/** The metrics for a rem size (which already carries the density) and a density. */
export function metricsFor(rem: number, density: Density = 'comfortable'): LayoutMetrics {
  const gap = 1.75 * rem;
  // A row plus its gutter: about 4.5rem is the least that keeps a two-row value tile readable.
  const minPitch = (density === 'compact' ? 4.0 : 4.5) * rem;
  return {
    gap,
    minRow: minPitch - gap,
    maxRow: 8 * rem,
    headingHeight: 2.5 * rem,
    rem,
    valueRow: (density === 'compact' ? 5 : 5.75) * rem,
    headingGap: 1 * rem,
    sectionGap: 2.25 * rem,
  };
}

export interface Size {
  width: number;
  height: number;
}

export interface WidgetFrame {
  kind: 'widget';
  key: string;
  widget: Exclude<BoardWidget, GroupWidget>;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HeadingFrame {
  kind: 'heading';
  key: string;
  group: GroupWidget;
  /** True when the group began on an earlier page and its heading is repeated here. */
  continued: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Frame = WidgetFrame | HeadingFrame;

export interface Page {
  frames: Frame[];
  /** The extent of the frames, at most the size the layout was given. */
  width: number;
  height: number;
  /** Ids of the widgets on this page that need data, in reading order. */
  dataIds: string[];
  /** Index into `board.tabs`, on a tabbed board. */
  tab?: number;
}

export interface WallLayout {
  pages: Page[];
}

export function layoutBoard(
  board: Board,
  size: Size,
  metrics: LayoutMetrics,
  fit: Fit = 'auto',
): WallLayout {
  if (size.width <= 0 || size.height <= 0 || board.widgets.length === 0) return { pages: [] };
  const layoutOne = (b: Board) =>
    (b.layout === 'free'
      ? layoutFree(b, size, metrics, fit)
      : layoutOrdered(b, size, metrics, fit)
    ).map(finishPage);
  const tabs = board.tabs ?? [];
  if (tabs.length === 0) return { pages: layoutOne(board) };
  const known = new Set(tabs.map((t) => t.id));
  const tabOf = (w: BoardWidget) => (w.tabId && known.has(w.tabId) ? w.tabId : tabs[0]!.id);
  const pages = tabs.flatMap((tab, index) => {
    const widgets = board.widgets.filter((w) => tabOf(w) === tab.id);
    if (widgets.length === 0) return [];
    const rows = Math.max(...widgets.map((w) => w.rect.y + w.rect.h));
    return layoutOne({ ...board, widgets, rows }).map((page) => ({ ...page, tab: index }));
  });
  return { pages };
}

/**
 * The scale for a wall held to one page: the largest in [least, most] at which
 * `fits` holds, found by bisection, or `least` when none does. `fits` is
 * expected to hold more easily as the scale gets smaller.
 */
export function onePageScale(
  most: number,
  least: number,
  fits: (scale: number) => boolean,
): number {
  if (fits(most)) return most;
  if (least >= most || !fits(least)) return Math.min(least, most);
  let lo = least;
  let hi = most;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Whether a layout shows each tab (or a board without tabs) on at most one page. */
export function onePagePerTab(layout: WallLayout, tab?: number): boolean {
  const counts = new Map<number, number>();
  for (const page of layout.pages) {
    if (tab !== undefined && page.tab !== tab) continue;
    const key = page.tab ?? -1;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()].every((count) => count <= 1);
}

/**
 * Where a row of groups breaks when it is wider than `limit`: the indexes of
 * the groups that start a new row. The rows are the fewest that fit, and as
 * even in width as the groups allow. `between` is the space a separator takes
 * between two groups on one row.
 */
export function balancedBreaks(widths: number[], between: number, limit: number): number[] {
  const rows = (cap: number): number[] => {
    const starts: number[] = [];
    let used = 0;
    widths.forEach((w, i) => {
      const next = used === 0 ? w : used + between + w;
      if (used > 0 && next > cap) {
        starts.push(i);
        used = w;
      } else {
        used = next;
      }
    });
    return starts;
  };
  const fewest = rows(limit);
  if (fewest.length === 0) return fewest;
  let lo = Math.max(...widths);
  let hi = Math.max(limit, lo);
  let best = fewest;
  for (let i = 0; i < 24 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    const tried = rows(mid);
    if (tried.length <= fewest.length) {
      best = tried;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

/** A note that reads as a section heading: it belongs with the rows below it. */
export function isLabelNote(widget: BoardWidget): boolean {
  return widget.type === 'note' && labelText(widget.spec.markdown) !== undefined;
}

function finishPage(page: { frames: Frame[]; width: number; height: number }): Page {
  const frames = [...page.frames].sort((a, b) => a.y - b.y || a.x - b.x);
  return {
    frames,
    width: page.width,
    height: page.height,
    dataIds: frames
      .filter((f): f is WidgetFrame => f.kind === 'widget' && f.widget.needsData)
      .map((f) => f.widget.id),
  };
}

// ---------------------------------------------------------------- ordered

/**
 * A row of widgets, a group heading, a group with no heading, a row of notes
 * used as headings, or a row of prose notes (which takes the height its text needs).
 */
type TrackKind = 'row' | 'heading' | 'blank' | 'label' | 'prose';

interface Placed {
  widget: Exclude<BoardWidget, GroupWidget>;
  /** Tracks [top, bottom). */
  top: number;
  bottom: number;
  x: number;
  w: number;
}

interface PlacedHeading {
  group: GroupWidget;
  track: number;
  /** The group's tracks [top, bottom), heading included. */
  top: number;
  bottom: number;
  x: number;
  w: number;
}

/** Pixel position of a column span on a grid of `columns` across `width`. */
function columnSpan(
  x: number,
  w: number,
  columns: number,
  width: number,
  gap: number,
): { x: number; w: number } {
  const cols = Math.max(1, columns);
  const col = (width + gap) / cols - gap;
  const cx = Math.max(0, Math.min(cols - 1, x));
  const cw = Math.max(1, Math.min(cols - cx, w));
  return { x: cx * (col + gap), w: cw * col + (cw - 1) * gap };
}

export function layoutOrdered(
  board: Board,
  size: Size,
  m: LayoutMetrics,
  fit: Fit = 'auto',
): { frames: Frame[]; width: number; height: number }[] {
  const one = fit === 'one';
  const columns = board.columns > 0 ? board.columns : 12;
  const bottomOf = (w: BoardWidget) => w.rect.y + Math.max(1, w.rect.h);
  const n = Math.max(board.rows, ...board.widgets.map(bottomOf), 1);

  // Which tracks are group headings: the first row of a group, when nothing
  // else on the board occupies that row.
  const kinds: TrackKind[] = Array.from({ length: n }, () => 'row');
  const groups = board.widgets.filter((w): w is GroupWidget => w.type === 'group');
  const occupied = new Set<number>();
  for (const w of board.widgets) {
    const from = w.type === 'group' ? w.rect.y + 1 : w.rect.y;
    for (let t = from; t < bottomOf(w); t++) occupied.add(t);
  }
  for (const g of groups) {
    const t = g.rect.y;
    if (t >= n || occupied.has(t)) continue;
    const starting = groups.filter((o) => o.rect.y === t);
    kinds[t] = starting.some((o) => o.spec.showTitle && o.title) ? 'heading' : 'blank';
  }

  const placed: Placed[] = [];
  const headings: PlacedHeading[] = [];
  for (const w of board.widgets) {
    const span = columnSpan(w.rect.x, w.rect.w, columns, size.width, m.gap);
    if (w.type !== 'group') {
      placed.push({ widget: w, top: w.rect.y, bottom: Math.min(n, bottomOf(w)), ...span });
      continue;
    }
    if (w.spec.showTitle && w.title) {
      headings.push({ group: w, track: w.rect.y, top: w.rect.y, bottom: bottomOf(w), ...span });
    }
    const inner = w.spec.columns > 0 ? w.spec.columns : 12;
    for (const child of w.children) {
      if (child.type === 'group') continue; // Datadog does not nest groups.
      const c = columnSpan(child.rect.x, child.rect.w, inner, span.w, m.gap);
      const top = w.rect.y + 1 + child.rect.y;
      if (top >= n) continue;
      placed.push({
        widget: child,
        top,
        bottom: Math.min(n, top + Math.max(1, child.rect.h)),
        x: span.x + c.x,
        w: c.w,
      });
    }
  }

  // A row that holds only one-row notes used as headings is drawn as a heading
  // band; a row that holds only prose notes takes the height of their text.
  // A row with a one-row value tile keeps a readable minimum.
  const valueTrack: boolean[] = new Array<boolean>(n).fill(false);
  for (let t = 0; t < n; t++) {
    if (kinds[t] !== 'row') continue;
    const here = placed.filter((p) => p.top <= t && t < p.bottom);
    valueTrack[t] = here.some((p) => p.widget.type === 'value' && p.bottom - p.top === 1);
    if (here.length === 0 || !here.every((p) => p.widget.type === 'note')) continue;
    if (here.every((p) => isLabelNote(p.widget) && p.bottom - p.top === 1)) kinds[t] = 'label';
    else if (
      here.every(
        (p) =>
          p.widget.type === 'note' && !isLabelNote(p.widget) && estimable(p.widget.spec.markdown),
      )
    )
      kinds[t] = 'prose';
  }

  // Boundaries: b is between track b-1 and track b.
  const crosses = (b: number, top: number, bottom: number) => top < b && b < bottom;
  const innerCut = (b: number) =>
    b === n ||
    (kinds[b - 1] !== 'heading' &&
      kinds[b - 1] !== 'blank' &&
      kinds[b - 1] !== 'label' &&
      !placed.some((p) => crosses(b, p.top, p.bottom)));
  const groupCut = (b: number) =>
    b === n || (innerCut(b) && !groups.some((g) => crosses(b, g.rect.y, bottomOf(g))));
  const groupEndsAt = (t: number) => groups.some((g) => bottomOf(g) === t);
  const repeatedAt = (start: number) =>
    headings.filter((h) => crosses(start, h.top, h.bottom) && kinds[h.track] === 'heading');

  const gapBefore = (t: number): number => {
    if (kinds[t] === 'heading' || kinds[t] === 'label') return m.sectionGap;
    if (kinds[t] === 'blank') return 0;
    if (kinds[t - 1] === 'heading' || kinds[t - 1] === 'label') return m.headingGap;
    if (groupEndsAt(t)) return m.sectionGap;
    return m.gap;
  };
  /** The least a stretching track may get: the value-tile minimum where it applies. */
  const floorOf = (t: number) => (valueTrack[t] ? m.valueRow : 0);
  /** A track's height when rows are `row` tall (0 leaves stretching tracks out). */
  const trackHeight = (t: number, row: number) =>
    kinds[t] === 'heading' || kinds[t] === 'label'
      ? m.headingHeight
      : kinds[t] === 'blank'
        ? 0
        : row === 0
          ? 0
          : Math.max(row, floorOf(t));
  const rowsIn = (s: number, e: number) => {
    let count = 0;
    for (let t = s; t < e; t++) if (kinds[t] === 'row') count++;
    return count;
  };
  const heightOf = (s: number, e: number, row: number) => {
    let total = repeatedAt(s).length > 0 ? m.headingHeight + m.headingGap : 0;
    for (let t = s; t < e; t++) {
      if (t > s) total += gapBefore(t);
      total += trackHeight(t, row);
    }
    return total;
  };

  const ranges: [number, number][] = one
    ? [[0, n]]
    : pageRanges(n, size.height, {
        innerCut,
        groupCut,
        heightOf,
        rowsIn,
        placed,
        groups,
        bottomOf,
        minRow: m.minRow,
      });

  /**
   * Every track's height on the page [s, e). Stretching rows first share the
   * room evenly (above their floors); each run of prose rows then takes the
   * height its text needs, at most what it had, and the room it frees goes
   * to the other rows, up to the stretch cap.
   */
  const trackHeights = (s: number, e: number): number[] => {
    const heights: number[] = [];
    const fixed = heightOf(s, e, 0);
    const stretching: number[] = [];
    for (let t = s; t < e; t++) {
      if (kinds[t] === 'row' || kinds[t] === 'prose') stretching.push(t);
      else heights[t] = trackHeight(t, 1);
    }
    const even = solveRow(size.height - fixed, stretching.map(floorOf), m.maxRow, m.gap * 0.5);
    // Runs of prose rows, and the height their notes need.
    let freed = 0;
    const prose = new Set<number>();
    for (let t = s; t < e; t++) {
      if (kinds[t] !== 'prose' || kinds[t - 1] === 'prose') continue;
      let end = t;
      while (end < e && kinds[end] === 'prose') end++;
      const count = end - t;
      let inner = 0;
      for (let k = t + 1; k < end; k++) inner += gapBefore(k);
      const had = count * even + inner;
      let need = 0;
      for (const p of placed) {
        if (p.top < t || p.top >= end || p.widget.type !== 'note') continue;
        need = Math.max(need, noteHeight(p.widget, p.w, m.rem) ?? had);
      }
      const band = Math.min(had, Math.max(need, m.headingHeight));
      for (let k = t; k < end; k++) {
        heights[k] = Math.max(0, (band - inner) / count);
        prose.add(k);
      }
      freed += had - band;
    }
    const rest = stretching.filter((t) => !prose.has(t));
    let proseTotal = 0;
    for (const t of prose) proseTotal += heights[t]!;
    const row =
      freed > 0
        ? solveRow(size.height - fixed - proseTotal, rest.map(floorOf), m.maxRow, m.gap * 0.5)
        : even;
    for (const t of rest) heights[t] = Math.max(row, floorOf(t));
    return heights;
  };

  return ranges
    .map(([s, e]) => {
      const heights = trackHeights(s, e);
      const frames: Frame[] = [];
      const top: number[] = [];
      let cursor = 0;
      const repeat = repeatedAt(s);
      for (const h of repeat) {
        frames.push({
          kind: 'heading',
          key: `${h.group.id}~${s}`,
          group: h.group,
          continued: true,
          x: h.x,
          y: 0,
          w: h.w,
          h: m.headingHeight,
        });
      }
      if (repeat.length > 0) cursor = m.headingHeight + m.headingGap;
      for (let t = s; t < e; t++) {
        if (t > s) cursor += gapBefore(t);
        top[t] = cursor;
        cursor += heights[t]!;
      }
      const bottomPx = (t: number) => top[t]! + heights[t]!;
      for (const h of headings) {
        if (h.track < s || h.track >= e) continue;
        frames.push({
          kind: 'heading',
          key: h.group.id,
          group: h.group,
          continued: false,
          x: h.x,
          y: top[h.track]!,
          w: h.w,
          h: m.headingHeight,
        });
      }
      for (const p of placed) {
        if (p.top < s || p.top >= e) continue;
        const last = Math.min(e, p.bottom) - 1;
        frames.push({
          kind: 'widget',
          key: p.widget.id,
          widget: p.widget,
          x: p.x,
          y: top[p.top]!,
          w: p.w,
          h: bottomPx(last) - top[p.top]!,
        });
      }
      // Headings and gutters alone can be taller than the screen on a board held
      // to one page; everything is then squeezed by the same factor.
      if (one && cursor > size.height) {
        const squeeze = size.height / cursor;
        for (const frame of frames) {
          frame.y *= squeeze;
          frame.h *= squeeze;
        }
        cursor = size.height;
      }
      return { frames, width: size.width, height: cursor };
    })
    .filter((page) => page.frames.length > 0);
}

/**
 * The common row height `r` at which rows with these floors fill `room`:
 * each row is max(r, its floor). At most `cap`, at least `least`.
 */
export function solveRow(room: number, floors: number[], cap: number, least: number): number {
  if (floors.length === 0) return 0;
  const total = (r: number) => floors.reduce((sum, f) => sum + Math.max(r, f), 0);
  if (total(cap) <= room) return cap;
  if (total(least) >= room) return least;
  let lo = least;
  let hi = cap;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (total(mid) <= room) lo = mid;
    else hi = mid;
  }
  return lo;
}

interface CutRules {
  innerCut(b: number): boolean;
  groupCut(b: number): boolean;
  heightOf(s: number, e: number, row: number): number;
  rowsIn(s: number, e: number): number;
  placed: Placed[];
  groups: GroupWidget[];
  bottomOf(w: BoardWidget): number;
  minRow: number;
}

/** How much worse a cut inside a group must balance before it beats one between groups. */
const SECTION_PREFERENCE = 0.1;

/**
 * Where the pages of an ordered board (or tab) start and end, in tracks. The
 * page count is the fewest that hold the board at the minimum row height; the
 * cuts are then chosen among the legal ones so the pages are as even as they
 * can be. A cut between sections (groups, or a note used as a heading) wins
 * over a cut inside one when the balance is close. A page always holds more
 * than headings.
 */
function pageRanges(n: number, height: number, rules: CutRules): [number, number][] {
  const { innerCut, groupCut, heightOf, rowsIn, placed, groups, bottomOf } = rules;
  const labels = placed.filter((p) => isLabelNote(p.widget));
  const labelEnds = new Set(labels.map((p) => p.bottom));
  const labelStarts = new Set(labels.map((p) => p.top));
  const groupEdges = new Set(groups.flatMap((g) => [g.rect.y, bottomOf(g)]));

  // A heading note stays with the rows it labels.
  const legal = (b: number) => b === n || (innerCut(b) && !labelEnds.has(b));
  const preferred = (b: number) =>
    groupCut(b) && (labelStarts.size === 0 || labelStarts.has(b) || groupEdges.has(b));
  const cuts = [0];
  for (let b = 1; b < n; b++) if (legal(b)) cuts.push(b);
  cuts.push(n);

  const memo = new Map<number, number>();
  const minHeight = (s: number, e: number) => {
    const key = s * (n + 1) + e;
    let h = memo.get(key);
    if (h === undefined) {
      h = heightOf(s, e, rules.minRow);
      memo.set(key, h);
    }
    return h;
  };
  const content = (s: number, e: number) =>
    rowsIn(s, e) > 0 && placed.some((p) => p.top >= s && p.top < e && !isLabelNote(p.widget));
  // A range is a possible page when it fits, or when no legal cut could make it smaller.
  const feasible = (i: number, j: number) => {
    if (i > 0 || j < cuts.length - 1) {
      if (!content(cuts[i]!, cuts[j]!)) return false;
    }
    return minHeight(cuts[i]!, cuts[j]!) <= height || j === i + 1;
  };

  // The fewest pages.
  const C = cuts.length;
  const fewest = new Array<number>(C).fill(Infinity);
  fewest[0] = 0;
  for (let j = 1; j < C; j++) {
    for (let i = 0; i < j; i++) {
      if (fewest[i]! + 1 < fewest[j]! && feasible(i, j)) fewest[j] = fewest[i]! + 1;
    }
  }
  const count = fewest[C - 1]!;
  if (!Number.isFinite(count)) return [[0, n]];
  if (count <= 1) return [[0, n]];

  // The most even split into that many pages.
  const penalty = 2 * (SECTION_PREFERENCE * height) ** 2;
  const cost: number[][] = Array.from({ length: count + 1 }, () =>
    new Array<number>(C).fill(Infinity),
  );
  const from: number[][] = Array.from({ length: count + 1 }, () => new Array<number>(C).fill(-1));
  cost[0]![0] = 0;
  for (let k = 1; k <= count; k++) {
    for (let j = 1; j < C; j++) {
      for (let i = k - 1; i < j; i++) {
        const before = cost[k - 1]![i]!;
        if (!Number.isFinite(before) || !feasible(i, j)) continue;
        const h = minHeight(cuts[i]!, cuts[j]!);
        const over = Math.max(0, h - height);
        const c =
          before + h * h + over * over * 100 + (i > 0 && !preferred(cuts[i]!) ? penalty : 0);
        // On a tie, the earlier pages take more.
        if (c <= cost[k]![j]! + 1e-6) {
          cost[k]![j] = c;
          from[k]![j] = i;
        }
      }
    }
  }
  if (!Number.isFinite(cost[count]![C - 1]!)) return [[0, n]];
  const ranges: [number, number][] = [];
  for (let k = count, j = C - 1; k > 0; k--) {
    const i = from[k]![j]!;
    ranges.unshift([cuts[i]!, cuts[j]!]);
    j = i;
  }
  return ranges;
}

// ---------------------------------------------------------------- free

/**
 * A free board is fitted whole when that leaves it at least this much of its
 * width-fitted size, which is a board up to twice the screen's height.
 */
const FREE_FIT_TOLERANCE = 0.5;

export function layoutFree(
  board: Board,
  size: Size,
  m: LayoutMetrics,
  fit: Fit = 'auto',
): { frames: Frame[]; width: number; height: number }[] {
  const widgets = board.widgets;
  const right = Math.max(...widgets.map((w) => w.rect.x + w.rect.w));
  const bottom = Math.max(...widgets.map((w) => w.rect.y + w.rect.h));
  const minX = Math.min(...widgets.map((w) => w.rect.x));
  const minY = Math.min(...widgets.map((w) => w.rect.y));
  const cols = Math.max(1, Math.max(board.columns, right) - Math.min(0, minX));
  const rows = Math.max(1, Math.max(board.rows, bottom) - Math.min(0, minY));
  const originX = Math.min(0, minX);
  const originY = Math.min(0, minY);

  const byWidth = size.width / cols;
  const byHeight = size.height / rows;

  // Cut lines: from the top, and at each widget top no other widget crosses.
  const clean = (line: number) =>
    !widgets.some((w) => w.rect.y - originY < line && line < w.rect.y - originY + w.rect.h);
  let ranges: [number, number][];
  if (fit === 'one' || rows * byWidth <= size.height || byHeight >= FREE_FIT_TOLERANCE * byWidth) {
    ranges = [[0, rows]];
  } else {
    const lines = [...new Set(widgets.map((w) => w.rect.y - originY).concat(rows))]
      .filter((y) => y > 0 && clean(y))
      .sort((a, b) => a - b);
    ranges = [];
    for (let start = 0; start < rows;) {
      const fitting = lines.filter((y) => y > start && (y - start) * byWidth <= size.height);
      const end = fitting.length > 0 ? fitting[fitting.length - 1]! : lines.find((y) => y > start)!;
      ranges.push([start, end]);
      start = end;
    }
  }

  return ranges
    .map(([start, end]) => {
      const scale = Math.min(byWidth, size.height / (end - start));
      const width = cols * scale;
      const offsetX = (size.width - width) / 2;
      const frames: Frame[] = [];
      const at = (x: number, y: number, w: number, h: number) => ({
        x: offsetX + (x - originX) * scale,
        y: (y - originY - start) * scale,
        w: w * scale,
        h: h * scale,
      });
      for (const w of widgets) {
        const y = w.rect.y - originY;
        if (y < start || y >= end) continue;
        if (w.type !== 'group') {
          frames.push({
            kind: 'widget',
            key: w.id,
            widget: w,
            ...at(w.rect.x, w.rect.y, w.rect.w, w.rect.h),
          });
          continue;
        }
        const head = at(w.rect.x, w.rect.y, w.rect.w, 1);
        if (w.spec.showTitle && w.title) {
          frames.push({
            kind: 'heading',
            key: w.id,
            group: w,
            continued: false,
            ...head,
            h: Math.max(head.h, Math.min(m.headingHeight, (w.rect.h * scale) / 4)),
          });
        }
        for (const child of w.children) {
          if (child.type === 'group') continue;
          frames.push({
            kind: 'widget',
            key: child.id,
            widget: child,
            ...at(w.rect.x + child.rect.x, w.rect.y + 1 + child.rect.y, child.rect.w, child.rect.h),
          });
        }
      }
      return { frames, width: size.width, height: (end - start) * scale };
    })
    .filter((page) => page.frames.length > 0);
}
