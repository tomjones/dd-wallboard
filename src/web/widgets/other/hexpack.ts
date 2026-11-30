/**
 * Packs host hexagons into a box. Hexagons are pointy-top with circumradius
 * `r`: a column is sqrt(3)·r wide, rows step down 1.5·r, and odd rows shift
 * half a column to the right.
 */

const SQRT3 = Math.sqrt(3);

export interface HexGroupInput {
  name?: string;
  count: number;
}

export interface HexCell {
  cx: number;
  cy: number;
}

export interface HexGroupLayout {
  name?: string;
  /** Top-left of the group's slot, label included. */
  x: number;
  y: number;
  width: number;
  /** Baseline area for the label, when the group has one. */
  labelHeight: number;
  cells: HexCell[];
}

export interface HexLayout {
  r: number;
  groups: HexGroupLayout[];
  /** The extent actually used. */
  width: number;
  height: number;
}

export interface PackOptions {
  /** Room above each named group for its label. */
  labelHeight?: number;
  /** Space between group slots. */
  gap?: number;
  /** The largest radius, so a few hosts do not become huge. */
  maxR?: number;
  /** The smallest radius tried. */
  minR?: number;
  /** Narrowest slot a named group gets, so its label has room. */
  minSlotWidth?: number;
}

/** Width and height of a block of `count` hexes in `cols` columns at radius `r`. */
export function blockSize(
  count: number,
  cols: number,
  r: number,
): { width: number; height: number } {
  if (count <= 0) return { width: 0, height: 0 };
  const c = Math.max(1, Math.min(cols, count));
  const rows = Math.ceil(count / c);
  return {
    width: (c + (rows > 1 ? 0.5 : 0)) * SQRT3 * r,
    height: 2 * r + (rows - 1) * 1.5 * r,
  };
}

/** Centers of `count` hexes in `cols` columns, with the block's top-left at the origin. */
export function blockCells(count: number, cols: number, r: number): HexCell[] {
  const c = Math.max(1, Math.min(cols, count));
  const w = SQRT3 * r;
  const cells: HexCell[] = [];
  for (let i = 0; i < count; i += 1) {
    const row = Math.floor(i / c);
    const col = i % c;
    cells.push({ cx: w / 2 + col * w + (row % 2 === 1 ? w / 2 : 0), cy: r + row * 1.5 * r });
  }
  return cells;
}

/** The radius and column count that make one block of `count` hexes as large as the box allows. */
export function bestSingle(
  count: number,
  width: number,
  height: number,
  maxR = Infinity,
): { r: number; cols: number } {
  let best = { r: 0, cols: 1 };
  for (let cols = 1; cols <= count; cols += 1) {
    const rows = Math.ceil(count / cols);
    const byWidth = width / ((cols + (rows > 1 ? 0.5 : 0)) * SQRT3);
    const byHeight = height / (2 + (rows - 1) * 1.5);
    const r = Math.min(byWidth, byHeight, maxR);
    if (r > best.r + 1e-9) best = { r, cols };
  }
  return best;
}

const SHAPES = [0.5, 0.8, 1.2, 1.8, 2.8, 4.5, 8];

interface Shelf {
  slots: { group: number; cols: number; x: number; width: number }[];
  height: number;
}

/** Shelf-packs groups at radius `r` with one shape factor, or returns undefined when they overflow. */
function shelfPack(
  groups: HexGroupInput[],
  width: number,
  height: number,
  r: number,
  shape: number,
  o: Required<PackOptions>,
): Shelf[] | undefined {
  const w = SQRT3 * r;
  const maxCols = Math.max(1, Math.floor((width - w / 2) / w));
  const shelves: Shelf[] = [];
  let current: Shelf = { slots: [], height: 0 };
  let x = 0;
  let used = 0;
  for (let g = 0; g < groups.length; g += 1) {
    const count = groups[g]!.count;
    const cols = Math.max(1, Math.min(count, maxCols, Math.ceil(Math.sqrt(count * shape))));
    const block = blockSize(count, cols, r);
    if (block.width > width + 1e-6) return undefined;
    const label = groups[g]!.name !== undefined ? o.labelHeight : 0;
    const slotW = Math.min(
      width,
      Math.max(block.width, groups[g]!.name !== undefined ? o.minSlotWidth : 0),
    );
    if (current.slots.length > 0 && x + o.gap + slotW > width + 1e-6) {
      shelves.push(current);
      used += current.height + o.gap;
      current = { slots: [], height: 0 };
      x = 0;
    }
    const sx = current.slots.length > 0 ? x + o.gap : 0;
    current.slots.push({ group: g, cols, x: sx, width: slotW });
    current.height = Math.max(current.height, label + block.height);
    x = sx + slotW;
  }
  shelves.push(current);
  used += current.height;
  return used <= height + 1e-6 ? shelves : undefined;
}

/**
 * Lays out groups of hexagons in a box at the largest common radius that
 * fits, each group a compact block under its label, flowed left to right.
 */
export function packHexes(
  groups: HexGroupInput[],
  width: number,
  height: number,
  options: PackOptions = {},
): HexLayout {
  const o: Required<PackOptions> = {
    labelHeight: options.labelHeight ?? 0,
    gap: options.gap ?? 0,
    maxR: options.maxR ?? Infinity,
    minR: options.minR ?? 2,
    minSlotWidth: options.minSlotWidth ?? 0,
  };
  const live = groups.filter((group) => group.count > 0);
  if (live.length === 0 || width <= 0 || height <= 0) {
    return { r: 0, groups: [], width: 0, height: 0 };
  }

  // One unnamed group: search the column count directly.
  if (live.length === 1 && live[0]!.name === undefined) {
    const { r, cols } = bestSingle(live[0]!.count, width, height, o.maxR);
    const size = blockSize(live[0]!.count, cols, r);
    return {
      r,
      groups: [
        {
          x: 0,
          y: 0,
          width: size.width,
          labelHeight: 0,
          cells: blockCells(live[0]!.count, cols, r),
        },
      ],
      width: size.width,
      height: size.height,
    };
  }

  const attempt = (r: number): Shelf[] | undefined => {
    for (const shape of SHAPES) {
      const shelves = shelfPack(live, width, height, r, shape, o);
      if (shelves) return shelves;
    }
    return undefined;
  };

  let lo = o.minR;
  let hi = Math.min(o.maxR, height / 2, width / SQRT3);
  let shelves = attempt(hi);
  let r = hi;
  if (!shelves) {
    for (let i = 0; i < 28; i += 1) {
      const mid = (lo + hi) / 2;
      if (attempt(mid)) lo = mid;
      else hi = mid;
    }
    r = lo;
    shelves = attempt(r) ?? shelfPack(live, width, Infinity, r, 1.2, o)!;
  }

  const out: HexGroupLayout[] = [];
  let y = 0;
  let extentW = 0;
  for (const shelf of shelves) {
    for (const slot of shelf.slots) {
      const group = live[slot.group]!;
      const label = group.name !== undefined ? o.labelHeight : 0;
      out.push({
        ...(group.name !== undefined ? { name: group.name } : {}),
        x: slot.x,
        y,
        width: slot.width,
        labelHeight: label,
        cells: blockCells(group.count, slot.cols, r).map((cell) => ({
          cx: cell.cx,
          cy: cell.cy + label,
        })),
      });
      extentW = Math.max(extentW, slot.x + slot.width);
    }
    y += shelf.height + o.gap;
  }
  return { r, groups: out, width: extentW, height: Math.max(0, y - o.gap) };
}

/** SVG points of a pointy-top hexagon. */
export function hexPoints(cx: number, cy: number, r: number): string {
  const points: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    points.push(
      `${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`,
    );
  }
  return points.join(' ');
}
