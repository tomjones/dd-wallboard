import { formatValue } from '../../../shared/format';
import type { Palette, Unit } from '../../../shared/model';
import { rampColor, type Theme } from '../../theme/colors';

const STEPS = 5;

/** The low end of a scale: the figure alone, since the high end carries the unit. */
export function scaleMinText(min: number, unit?: Unit): string {
  const formatted = formatValue(min, unit);
  return formatted.unitFirst || formatted.unit === '%' ? formatted.text : formatted.number;
}

/** The ramp position of a value between `min` and `max`, reversed when `flip`. */
export function rampPosition(value: number, min: number, max: number, flip = false): number {
  const t = max > min ? (value - min) / (max - min) : 0.5;
  const clamped = Math.min(1, Math.max(0, t));
  return flip ? 1 - clamped : clamped;
}

interface ScaleLegendProps {
  min: number;
  max: number;
  unit?: Unit;
  palette: Palette;
  flip?: boolean;
  theme: Theme;
  /** Maps a 0..1 position to the ramp, when the caller compresses the low end. */
  position?: (share: number) => number;
}

/** A small min-to-max scale: the low figure, five ramp steps, the high figure. */
export function ScaleLegend({ min, max, unit, palette, flip, theme, position }: ScaleLegendProps) {
  const steps = Array.from({ length: STEPS }, (_, i) => {
    const share = i / (STEPS - 1);
    const t = position ? position(share) : share;
    return rampColor(theme, palette, flip ? 1 - t : t);
  });
  return (
    <div className="ow-scale" aria-label="Color scale">
      <span className="ow-scale__end tabular">{scaleMinText(min, unit)}</span>
      <span className="ow-scale__steps">
        {steps.map((color, i) => (
          <span key={i} className="ow-scale__step" style={{ background: color }} />
        ))}
      </span>
      <span className="ow-scale__end tabular">{formatValue(max, unit).text}</span>
    </div>
  );
}
