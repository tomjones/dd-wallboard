import { hsl, rgb } from 'd3-color';
import { INK, type Theme } from '../theme/colors';

/** WCAG relative luminance of a color. */
export function luminance(color: string): number {
  const c = rgb(color);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/**
 * The ink for a label set inside a filled mark (a treemap tile, a filled
 * cell): light ink on the series and status fills, dark ink on the bright
 * ones (yellow, warning, the pale light-theme hues). The pair is the same in
 * both themes.
 */
export function inkOn(fill: string): string {
  return luminance(fill) > 0.32 ? INK.light.primary : INK.dark.primary;
}

/** A slightly lighter or darker step of a fill, for a hovered mark. */
export function lift(fill: string, theme: Theme): string {
  const c = hsl(fill);
  c.l = Math.min(1, Math.max(0, c.l + (theme === 'dark' ? 0.08 : -0.06)));
  return c.formatHex();
}
