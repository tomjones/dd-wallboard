/**
 * Small helpers shared by the non-chart widget bodies. These widgets lay out
 * from the width and height they are given and measure text only to fit it.
 */
import { rgb } from 'd3-color';
import { useEffect, useState, type ReactNode } from 'react';

const hasDom = typeof document !== 'undefined';

export const FONT = "'IBM Plex Sans Variable', 'IBM Plex Sans', system-ui, sans-serif";

/** Pixels in one rem right now; 16 outside a browser. */
export function readRem(): number {
  if (!hasDom) return 16;
  const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}

/** The rem in pixels, updated on resize (it follows the screen height). */
export function useRem(): number {
  const [rem, setRem] = useState(readRem);
  useEffect(() => {
    const update = () => setRem(readRem());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return rem;
}

let fontsVersion = 0;
const fontListeners = new Set<() => void>();
const widthCache = new Map<string, number>();

if (hasDom && document.fonts) {
  const bump = () => {
    fontsVersion += 1;
    widthCache.clear();
    fontListeners.forEach((listener) => listener());
  };
  document.fonts.addEventListener?.('loadingdone', bump);
  void document.fonts.ready.then(bump);
}

/** Re-renders the caller once web fonts load, so measured text is fitted again. */
export function useFontsReady(): number {
  const [version, setVersion] = useState(fontsVersion);
  useEffect(() => {
    const listener = () => setVersion(fontsVersion);
    fontListeners.add(listener);
    if (version !== fontsVersion) listener();
    return () => {
      fontListeners.delete(listener);
    };
  }, [version]);
  return version;
}

/** Rough width of text in pixels, for tests and before a canvas exists. */
export function estimateWidth(text: string, sizePx: number, weight = 400): number {
  let em = 0;
  for (const ch of text) {
    if (/[0-9]/.test(ch)) em += 0.6;
    else if (/[.,:;'!|il ]/.test(ch)) em += 0.27;
    else if (/[A-Z%MWmw@]/.test(ch)) em += 0.68;
    else em += 0.5;
  }
  return em * sizePx * (weight >= 600 ? 1.05 : 1);
}

let context: CanvasRenderingContext2D | null | undefined;
function canvas(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  context = null;
  if (hasDom) {
    try {
      context = document.createElement('canvas').getContext('2d');
    } catch {
      context = null;
    }
  }
  return context;
}

/** Width of `text` in IBM Plex Sans at a size, weight and stretch (percent). */
export function textWidth(text: string, sizePx: number, weight = 400, stretch = 100): number {
  const key = `${weight}|${text}`;
  let perPx = widthCache.get(key);
  if (perPx === undefined) {
    const ctx = canvas();
    if (ctx) {
      ctx.font = `${weight} 100px ${FONT}`;
      perPx = ctx.measureText(text).width / 100;
    } else {
      perPx = estimateWidth(text, 1, weight);
    }
    widthCache.set(key, perPx);
  }
  // IBM Plex Sans stops narrowing at 75% stretch, where its glyphs are about 90% as wide.
  return perPx * sizePx * (0.63 + 0.37 * (Math.max(MIN_STRETCH, stretch) / 100));
}

/** The narrowest font-stretch IBM Plex Sans has, in percent. */
export const MIN_STRETCH = 75;

export interface Fit {
  size: number;
  stretch: number;
}

/**
 * The largest size, up to `max`, at which `text` fits `width` on one line and
 * `size * lineHeight` fits `height`; it narrows to 75% stretch before shrinking.
 */
export function fitLine(
  text: string,
  width: number,
  height: number,
  max: number,
  min: number,
  weight = 600,
  lineHeight = 1.15,
): Fit {
  let size = Math.max(min, Math.min(max, height / lineHeight));
  const natural = textWidth(text, size, weight, 100);
  if (natural <= width) return { size, stretch: 100 };
  for (const stretch of [92, 84, MIN_STRETCH]) {
    if (textWidth(text, size, weight, stretch) <= width) return { size, stretch };
  }
  const narrow = textWidth(text, size, weight, MIN_STRETCH);
  size = Math.max(min, (size * width) / Math.max(1, narrow));
  return { size, stretch: MIN_STRETCH };
}

/** WCAG relative luminance of a CSS color. */
export function luminance(color: string): number {
  const c = rgb(color);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Reads a custom property from the root element, for example "--hue-blue". */
export function readToken(name: string): string | undefined {
  if (!hasDom) return undefined;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || undefined;
}

/** The duration of a time token ("--t-data") in ms; 0 when motion is reduced. */
export function readDuration(name: string, fallback = 450): number {
  const raw = readToken(name);
  if (!raw) return fallback;
  const value = parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return raw.endsWith('ms') ? value : value * 1000;
}

/** A quiet message in tertiary ink, centered in the body. */
export function Empty({ children }: { children: ReactNode }) {
  return <div className="ow-empty">{children}</div>;
}
