import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { SectionHeading } from '../SectionHeading';
import type { WidgetProps } from '../types';
import { labelText, renderMarkdown } from './markdown';
import { useFontsReady, useRem } from './util';

const VALIGN = { top: 'flex-start', center: 'center', bottom: 'flex-end' } as const;

/** Font-size steps tried, largest first, until the Markdown fits its box. */
const SHRINK = [1, 0.92, 0.85, 0.78, 0.72, 0.66];

/**
 * A note. A one-line note is a section label and is drawn exactly as a group
 * heading, at the bottom of its box so it sits over the widgets it names. Any
 * other note is Markdown; a note with a color, vivid or not, gets a light tint
 * of its hue, because solid color on the wall means state.
 */
export function NoteBody({ widget, width, height, onFill }: WidgetProps<'note'>) {
  const rem = useRem();
  const fonts = useFontsReady();
  const { markdown, swatch, size, align, valign, padded } = widget.spec;
  const label = useMemo(() => labelText(markdown), [markdown]);
  const html = useMemo(() => (label ? '' : renderMarkdown(markdown)), [label, markdown]);
  const flowRef = useRef<HTMLDivElement>(null);

  const tinted = !!swatch && !onFill;
  const padX = tinted ? (padded ? rem : 0.5 * rem) : 0;
  const padY = tinted ? (padded ? 0.75 * rem : 0.5 * rem) : padded ? 0.5 * rem : 0;
  const innerW = Math.max(0, width - 2 * padX);
  const innerH = Math.max(0, height - 2 * padY);
  const scale = Math.min(2.5, Math.max(0.75, size || 1));
  const bodyPx = 1.125 * rem * scale;

  // Shrink long Markdown in steps until it fits, measured after layout.
  useLayoutEffect(() => {
    const el = flowRef.current;
    if (!el) return;
    for (const step of SHRINK) {
      const px = Math.max(0.75 * rem, bodyPx * step);
      el.style.fontSize = `${px}px`;
      if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) break;
    }
  }, [html, bodyPx, rem, innerW, innerH, fonts]);

  if (label) {
    return (
      <div className="ow-note ow-note--heading" style={{ width, height }}>
        <SectionHeading title={label} hue={swatch?.hue} />
      </div>
    );
  }

  const style: CSSProperties = {
    width,
    height,
    padding: `${padY}px ${padX}px`,
    textAlign: align,
    justifyContent: VALIGN[valign],
    ['--ow-hue' as string]: swatch ? `var(--hue-${swatch.hue})` : undefined,
    ['--ow-note-h' as string]: `${innerH}px`,
  };

  return (
    <div className={tinted ? 'ow-note ow-note--tint' : 'ow-note'} style={style}>
      <div
        ref={flowRef}
        className="ow-note__flow"
        style={{ maxHeight: innerH }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
