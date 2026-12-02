/**
 * Text measurement for fitting. Layout comes from the width and height a
 * component is given; these helpers only answer "how wide is this text".
 */
import { useEffect, useState } from 'react';

export const FONT_FAMILY = "'IBM Plex Sans Variable', 'IBM Plex Sans', system-ui, sans-serif";

const hasDom = typeof document !== 'undefined';

/** Pixels in one rem right now. 16 outside a browser. */
export function readRem(): number {
  if (!hasDom) return 16;
  const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}

/** The rem in pixels, updated when the window resizes (the rem follows screen height). */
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

if (hasDom && document.fonts) {
  const bump = () => {
    fontsVersion += 1;
    widthCache.clear();
    stretchCache.clear();
    boxCache.clear();
    fontListeners.forEach((listener) => listener());
  };
  document.fonts.addEventListener?.('loadingdone', bump);
  void document.fonts.ready.then(bump);
}

/** Re-renders the caller when web fonts finish loading, so measured text is re-fitted. */
export function useFontsVersion(): number {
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

const widthCache = new Map<string, number>();

/** Rough width when no canvas is available (tests). IBM Plex Sans averages about 0.53 em. */
export function estimateWidth(text: string, sizePx: number): number {
  let em = 0;
  for (const ch of text) {
    if (/[0-9]/.test(ch)) em += 0.6;
    else if (/[.,:;'!|il ]/.test(ch)) em += 0.28;
    else if (/[A-Z%MWmw]/.test(ch)) em += 0.68;
    else em += 0.5;
  }
  return em * sizePx;
}

/** Width in pixels of `text` at `sizePx` and `weight`, normal width. */
export function textWidth(text: string, sizePx: number, weight = 400, tabular = false): number {
  const key = `${weight}|${tabular ? 't' : 'p'}|${text}`;
  let at100 = widthCache.get(key);
  if (at100 === undefined) {
    const ctx = canvas();
    if (ctx) {
      ctx.font = `${weight} 100px ${FONT_FAMILY}`;
      // Tabular figures are as wide as a zero.
      at100 = tabular
        ? ctx.measureText(text.replace(/[0-9]/g, '0')).width
        : ctx.measureText(text).width;
    } else {
      at100 = estimateWidth(text, 100);
    }
    widthCache.set(key, at100);
  }
  return (at100 * sizePx) / 100;
}

const stretchCache = new Map<string, number>();
let probe: HTMLSpanElement | null = null;

/**
 * Width of `text` per pixel of font size, at a font-stretch percentage. Canvas
 * takes only stretch keywords, so this measures a hidden span.
 */
export function stretchWidthPerPx(text: string, weight: number, stretch: number): number {
  const key = `${weight}|${stretch}|${text}`;
  const cached = stretchCache.get(key);
  if (cached !== undefined) return cached;
  let width: number;
  if (hasDom && document.body) {
    if (!probe) {
      probe = document.createElement('span');
      probe.setAttribute('aria-hidden', 'true');
      Object.assign(probe.style, {
        position: 'absolute',
        left: '-10000px',
        top: '0',
        visibility: 'hidden',
        whiteSpace: 'pre',
        fontFamily: FONT_FAMILY,
        fontSize: '100px',
        lineHeight: '1',
      });
      document.body.appendChild(probe);
    }
    probe.style.fontWeight = String(weight);
    probe.style.fontStretch = `${stretch}%`;
    probe.textContent = text;
    width = probe.getBoundingClientRect().width / 100;
  } else {
    width = (estimateWidth(text, 100) * (stretch / 100)) / 100;
  }
  stretchCache.set(key, width);
  return width;
}

const boxCache = new Map<string, { ascent: number; descent: number }>();

/**
 * How far the inked glyphs of `text` rise above and fall below the baseline,
 * per pixel of font size. Figures have no descent; "Degraded" does.
 */
export function inkBox(text: string, weight: number): { ascent: number; descent: number } {
  const key = `${weight}|${text}`;
  const cached = boxCache.get(key);
  if (cached) return cached;
  const ctx = canvas();
  let box = { ascent: 0.72, descent: /[gjpqy,]/.test(text) ? 0.2 : 0 };
  if (ctx) {
    ctx.font = `${weight} 100px ${FONT_FAMILY}`;
    const m = ctx.measureText(text || '0');
    if (m.actualBoundingBoxAscent > 0) {
      box = {
        ascent: m.actualBoundingBoxAscent / 100,
        descent: Math.max(0, m.actualBoundingBoxDescent / 100),
      };
    }
  }
  boxCache.set(key, box);
  return box;
}

/** Cuts `text` to fit `maxWidth`, ending in an ellipsis. */
export function truncate(
  text: string,
  maxWidth: number,
  sizePx: number,
  weight = 400,
  measure: (t: string) => number = (t) => textWidth(t, sizePx, weight),
): string {
  if (measure(text) <= maxWidth) return text;
  if (maxWidth <= measure('…')) return '';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(text.slice(0, mid).trimEnd() + '…') <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? '' : text.slice(0, lo).trimEnd() + '…';
}
