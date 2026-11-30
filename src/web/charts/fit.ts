/**
 * Sizing math for figures that fill their box.
 */

/** Font-stretch steps tried, widest first. Archivo goes down to 62%; the wall stops at 70%. */
export const STRETCH_STEPS = [100, 94, 88, 82, 76, 70] as const;

export interface FitInput {
  /** Box to fill, in pixels. */
  width: number;
  height: number;
  /** Width of the whole line per pixel of font size, at a stretch percentage. */
  widthPerPx: (stretch: number) => number;
  /** Inked height of the line per pixel of font size (ascent plus descent). */
  inkPerPx: number;
  /** Bounds on the font size. */
  minSize?: number;
  maxSize?: number;
  steps?: readonly number[];
}

export interface FitResult {
  /** Font size in pixels. */
  size: number;
  /** font-stretch, percent. */
  stretch: number;
  /** True when even the narrowest width at the smallest size overflows. */
  overflow: boolean;
}

/**
 * The largest size whose inked height fits `height`; if the line is too wide
 * at that size, narrow the width step by step to the last step before
 * reducing the size.
 */
export function fitFigure(input: FitInput): FitResult {
  const steps = input.steps ?? STRETCH_STEPS;
  const minSize = input.minSize ?? 8;
  const maxSize = input.maxSize ?? Infinity;
  const ink = Math.max(0.1, input.inkPerPx);
  const bySize = Math.max(0, Math.min(maxSize, input.height / ink));
  for (const stretch of steps) {
    const w = input.widthPerPx(stretch) * bySize;
    if (w <= input.width) return { size: bySize, stretch, overflow: false };
  }
  const last = steps[steps.length - 1] ?? 100;
  const perPx = input.widthPerPx(last);
  const byWidth = perPx > 0 ? input.width / perPx : bySize;
  const size = Math.min(bySize, byWidth);
  if (size < minSize) return { size: minSize, stretch: last, overflow: true };
  return { size, stretch: last, overflow: false };
}
