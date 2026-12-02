/**
 * Fitting a value tile's figure and unit. The figure is the hero: it keeps
 * its natural width for as long as it can, and the unit gives way first.
 *
 *   1. The figure at the size the height allows, at natural width, with the
 *      unit at 36% of the figure's size beside it.
 *   2. Too wide: shrink the unit toward 26%.
 *   3. Still too wide: a long unit ("orders/min") may move to its own line
 *      under the figure, when that leaves the figure at least as large.
 *   4. Narrow the figure's width step by step to 75%.
 *   5. Only then make the figure smaller.
 */

/** Unit sizes tried, as a share of the figure's size. */
export const UNIT_RATIOS = [0.36, 0.33, 0.3, 0.28, 0.26] as const;
/** Figure widths tried once the unit is as small as it gets. */
export const FIGURE_STRETCHES = [94, 88, 82, 75] as const;
/** Units longer than this may sit on their own line. */
export const STACK_UNIT_CHARS = 6;
/** Room between the figure and a unit on the line below, as a share of the figure's size. */
const STACK_GAP = 0.14;

export interface ValueFitInput {
  text: string;
  unit: string;
  unitFirst: boolean;
  width: number;
  height: number;
  maxSize: number;
  /** Smallest unit size in pixels. */
  minUnitPx: number;
  /** Width of the figure per pixel of size, at a font-stretch percentage. */
  figureWidth(stretch: number): number;
  /** Width of the unit per pixel of its own size. */
  unitWidth: number;
  /** Inked height of the figure above and below its baseline, per pixel of size. */
  ascent: number;
  descent: number;
  /** Inked height of the unit, per pixel of its own size. */
  unitAscent: number;
  unitDescent: number;
}

export interface ValueFit {
  size: number;
  stretch: number;
  unitSize: number;
  /** Space between figure and unit on one line, in pixels. */
  gap: number;
  /** True when the unit sits on its own line under the figure. */
  stacked: boolean;
  /** Inked height of the whole block, and where the figure's baseline sits in it. */
  inkHeight: number;
  baseline: number;
  /** The unit's baseline, from the top of the block, when stacked. */
  unitBaseline: number;
}

function gapEm(unit: string, unitFirst: boolean): number {
  if (!unit) return 0;
  if (unitFirst) return 0.04;
  return unit === '%' ? 0.03 : 0.14;
}

function inline(o: ValueFitInput, size: number, stretch: number, ratio: number): ValueFit {
  const unitSize = o.unit ? Math.max(size * ratio, Math.min(o.minUnitPx, size)) : 0;
  const ascent = Math.max(o.ascent * size, o.unit ? o.unitAscent * unitSize : 0);
  const descent = Math.max(o.descent * size, o.unit ? o.unitDescent * unitSize : 0);
  return {
    size,
    stretch,
    unitSize,
    gap: gapEm(o.unit, o.unitFirst) * size,
    stacked: false,
    inkHeight: ascent + descent,
    baseline: ascent,
    unitBaseline: ascent,
  };
}

function inlineWidth(o: ValueFitInput, f: ValueFit): number {
  return f.size * o.figureWidth(f.stretch) + (o.unit ? f.unitSize * o.unitWidth + f.gap : 0);
}

/** The figure and unit on one line, following steps 1, 2, 4 and 5. */
function fitInline(o: ValueFitInput, sizeH: number): ValueFit {
  for (const ratio of UNIT_RATIOS) {
    const f = inline(o, sizeH, 100, ratio);
    if (inlineWidth(o, f) <= o.width) return f;
  }
  const smallest = UNIT_RATIOS[UNIT_RATIOS.length - 1]!;
  for (const stretch of FIGURE_STRETCHES) {
    const f = inline(o, sizeH, stretch, smallest);
    if (inlineWidth(o, f) <= o.width) return f;
  }
  const narrowest = FIGURE_STRETCHES[FIGURE_STRETCHES.length - 1]!;
  // Shrink: the unit has a floor size, so the width is not proportional to the
  // size. Halve the range to the largest size that fits.
  let fits = 0;
  let over = sizeH;
  for (let pass = 0; pass < 24; pass += 1) {
    const size = (fits + over) / 2;
    if (inlineWidth(o, inline(o, size, narrowest, smallest)) <= o.width) fits = size;
    else over = size;
  }
  return inline(o, Math.max(1, fits), narrowest, smallest);
}

/** The unit on a line of its own, the figure at natural width when it can be. */
function fitStacked(o: ValueFitInput, maxSize: number): ValueFit {
  const ratio = UNIT_RATIOS[0];
  const perPx = o.ascent + o.descent + STACK_GAP + ratio * (o.unitAscent + o.unitDescent);
  let size = Math.min(maxSize, o.height / perPx);
  let stretch = 100;
  if (size * o.figureWidth(100) > o.width) {
    stretch = FIGURE_STRETCHES.find((s) => size * o.figureWidth(s) <= o.width) ?? 0;
    if (!stretch) {
      stretch = FIGURE_STRETCHES[FIGURE_STRETCHES.length - 1]!;
      size = o.width / o.figureWidth(stretch);
    }
  }
  let unitSize = Math.max(size * ratio, Math.min(o.minUnitPx, size));
  if (unitSize * o.unitWidth > o.width) unitSize = o.width / o.unitWidth;
  const figureInk = (o.ascent + o.descent) * size;
  const unitBaseline = figureInk + STACK_GAP * size + o.unitAscent * unitSize;
  return {
    size,
    stretch,
    unitSize,
    gap: 0,
    stacked: true,
    inkHeight: unitBaseline + o.unitDescent * unitSize,
    baseline: o.ascent * size,
    unitBaseline,
  };
}

/** How large a figure reads: its size, with a narrowed figure counting for a little less. */
function presence(f: ValueFit): number {
  return f.size * Math.sqrt(f.stretch / 100);
}

export function fitValue(o: ValueFitInput): ValueFit {
  const sizeH = Math.max(0, Math.min(o.maxSize, o.height / Math.max(0.1, o.ascent + o.descent)));
  const one = fitInline(o, sizeH);
  if (one.stretch === 100 || !o.unit || o.unitFirst || o.unit.length <= STACK_UNIT_CHARS) {
    return one;
  }
  // The tile may be tall enough for the unit to go under the figure.
  const two = fitStacked(o, sizeH);
  return presence(two) > presence(one) && two.inkHeight <= o.height + 0.5 ? two : one;
}
