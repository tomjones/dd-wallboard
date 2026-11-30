import type { WidgetProps } from '../types';
import { fitLine, textWidth, useFontsReady, useRem } from './util';

const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

/** Splits text into at most `maxLines` lines that fit `width` at `size`. */
export function wrapLines(
  text: string,
  width: number,
  size: number,
  weight: number,
  stretch: number,
  maxLines: number,
): string[] | undefined {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, weight, stretch) <= width) line = next;
    else {
      if (line) lines.push(line);
      line = word;
      if (textWidth(word, size, weight, stretch) > width) return undefined;
    }
  }
  if (line) lines.push(line);
  return lines.length <= maxLines ? lines : undefined;
}

/**
 * Free text: a line or a few, in primary ink, as large as the author asked
 * and no larger than the box allows.
 */
export function TextBody({ widget, width, height }: WidgetProps<'text'>) {
  const rem = useRem();
  useFontsReady();
  const { text, size, align } = widget.spec;
  const content = text.trim();
  if (!content) return null;
  const scale = Math.min(4, Math.max(0.75, size || 1));
  const weight = 500;
  const want = 1.125 * rem * scale;
  const lineHeight = 1.2;

  // One line when it fits at the asked size. A box with room for more lines
  // wraps before it narrows; a one-line box narrows, then shrinks.
  let lines = [content];
  let fit = fitLine(content, width, height, want, 0.75 * rem, weight, lineHeight);
  const roomy = height >= 2 * want * lineHeight;
  if (fit.stretch < 100 && roomy) fit = { size: 0, stretch: 100 };
  if (fit.size < want * 0.8) {
    for (let px = want; px >= 0.75 * rem; px *= 0.92) {
      const maxLines = Math.max(1, Math.floor(height / (px * lineHeight)));
      const wrapped = wrapLines(content, width, px, weight, 100, maxLines);
      if (wrapped) {
        if (px > fit.size) {
          lines = wrapped;
          fit = { size: px, stretch: 100 };
        }
        break;
      }
    }
    if (fit.size === 0) fit = fitLine(content, width, height, want, 0.75 * rem, weight, lineHeight);
  }

  return (
    <div
      className="ow-text"
      style={{
        width,
        height,
        justifyContent: 'center',
        alignItems: JUSTIFY[align],
        textAlign: align,
        fontSize: fit.size,
        fontStretch: `${fit.stretch}%`,
        fontWeight: weight,
        lineHeight,
      }}
    >
      {lines.map((line, i) => (
        <span key={i} className="ow-text__line">
          {line}
        </span>
      ))}
    </div>
  );
}
