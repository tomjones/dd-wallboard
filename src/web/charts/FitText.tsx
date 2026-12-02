import type { CSSProperties } from 'react';
import { fitFigure, type FitResult } from './fit';
import { inkBox, stretchWidthPerPx, useFontsVersion } from './measure';

/** IBM Plex Sans weight of `--fw-figure`. Measurement needs the number; rendering uses the token. */
export const FIGURE_WEIGHT = 600;

export interface FitTextOptions {
  /** The figure, or text that replaces it. */
  text: string;
  /** Unit text set smaller on the same baseline. */
  unit?: string;
  /** Write the unit before the figure (money). */
  unitFirst?: boolean;
  width: number;
  height: number;
  weight?: number;
  /** Unit size as a share of the figure size. */
  unitRatio?: number;
  /** Smallest unit size in pixels, so a unit stays legible beside a small figure. */
  minUnitPx?: number;
  maxSize?: number;
}

export interface FitTextLayout extends FitResult {
  unitSize: number;
  /** Gap between figure and unit, in pixels. */
  gap: number;
  /** Inked height above and below the baseline at the fitted size, in pixels. */
  ascent: number;
  descent: number;
}

function unitGapEm(unit: string, unitFirst: boolean): number {
  if (unitFirst) return 0.04;
  return unit === '%' ? 0.03 : 0.14;
}

/** Fits a figure and its unit into a box. */
export function layoutFitText(o: FitTextOptions): FitTextLayout {
  const weight = o.weight ?? FIGURE_WEIGHT;
  const unit = o.unit ?? '';
  // Size by the figures' height at least, so a dash or "ok" sits at the size a number would.
  const own = inkBox(o.text, weight);
  const digits = inkBox('0123456789', weight);
  const box = { ascent: Math.max(own.ascent, digits.ascent), descent: own.descent };
  const baseRatio = o.unitRatio ?? 0.42;
  const minUnit = o.minUnitPx ?? 0;
  const gapEm = unit ? unitGapEm(unit, !!o.unitFirst) : 0;
  let ratio = baseRatio;
  let result: FitResult = { size: 0, stretch: 100, overflow: false };
  // The unit has a floor size, which changes its share of the line; two passes settle it.
  for (let pass = 0; pass < 2; pass += 1) {
    const r = ratio;
    result = fitFigure({
      width: o.width,
      height: o.height,
      inkPerPx: box.ascent + box.descent,
      maxSize: o.maxSize,
      widthPerPx: (stretch) =>
        stretchWidthPerPx(o.text, weight, stretch) +
        (unit ? r * stretchWidthPerPx(unit, 500, stretch) + gapEm : 0),
    });
    if (!unit || result.size <= 0) break;
    const next = Math.min(1, Math.max(baseRatio, minUnit / result.size));
    if (Math.abs(next - ratio) < 0.01) break;
    ratio = next;
  }
  return {
    ...result,
    unitSize: result.size * ratio,
    gap: result.size * gapEm,
    ascent: box.ascent * result.size,
    descent: box.descent * result.size,
  };
}

export interface FitTextProps extends FitTextOptions {
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'center' | 'bottom';
  /** Shown instead of `text` while a number tweens; the fit stays with `text`. */
  display?: string;
  figureStyle?: CSSProperties;
  unitStyle?: CSSProperties;
  className?: string;
}

/**
 * A figure that fills its box: the largest size that fits the height, narrowed
 * by font-stretch down to 75% before it shrinks when the text is too wide.
 */
export function FitText(props: FitTextProps) {
  useFontsVersion();
  const { width, height, align = 'center', valign = 'center' } = props;
  const layout = layoutFitText(props);
  if (width <= 0 || height <= 0 || layout.size <= 0) return null;
  const x = align === 'left' ? 0 : align === 'right' ? width : width / 2;
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
  const ink = layout.ascent + layout.descent;
  const top = valign === 'top' ? 0 : valign === 'bottom' ? height - ink : (height - ink) / 2;
  const baseline = top + layout.ascent;
  const unit = props.unit ?? '';
  const figure = (
    <tspan key="f" style={props.figureStyle}>
      {props.display ?? props.text}
    </tspan>
  );
  const unitSpan = unit ? (
    <tspan
      key="u"
      dx={props.unitFirst ? 0 : layout.gap}
      style={{ fontSize: layout.unitSize, fontWeight: 500, ...props.unitStyle }}
    >
      {unit}
    </tspan>
  ) : null;
  const figureAfterUnit =
    unit && props.unitFirst ? (
      <tspan key="f" dx={layout.gap} style={props.figureStyle}>
        {props.display ?? props.text}
      </tspan>
    ) : null;
  return (
    <svg
      width={width}
      height={height}
      className={props.className}
      role="img"
      aria-label={
        unit ? (props.unitFirst ? unit + props.text : `${props.text} ${unit}`) : props.text
      }
    >
      <text
        x={x}
        y={baseline}
        textAnchor={anchor}
        style={{
          fontSize: layout.size,
          fontStretch: `${layout.stretch}%`,
          fontWeight: 'var(--fw-figure)',
          fill: 'currentColor',
        }}
      >
        {props.unitFirst && unit ? [unitSpan, figureAfterUnit] : [figure, unitSpan]}
      </text>
    </svg>
  );
}
