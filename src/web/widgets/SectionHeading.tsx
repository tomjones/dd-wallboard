import type { CSSProperties, ReactNode } from 'react';
import type { Hue } from '../../shared/model';

export interface SectionHeadingProps {
  title: string;
  /** The hue of the small mark before the title. No mark when absent. */
  hue?: Hue;
  /** Quiet text after the title, such as "continued". */
  after?: ReactNode;
}

/**
 * A section heading on the wall: a small swatch, the title at the section
 * size, and a hairline rule along the bottom of its box. Group headings and
 * notes used as headings both draw this, so the two always match.
 */
export function SectionHeading({ title, hue, after }: SectionHeadingProps) {
  const style = hue ? ({ ['--section-hue' as string]: `var(--hue-${hue})` } as CSSProperties) : {};
  return (
    <header className="section-heading" style={style}>
      {hue && <span className="section-heading__swatch" aria-hidden="true" />}
      <h2 className="section-heading__title" title={title}>
        {title}
      </h2>
      {after}
    </header>
  );
}
