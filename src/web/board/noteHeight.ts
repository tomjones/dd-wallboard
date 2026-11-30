/**
 * How tall a prose note's text is at a given width, estimated from its
 * Markdown, so the layout can give a row of notes the height its text needs
 * rather than a full stretched row. The note itself still shrinks its text to
 * fit, so a small misjudgment shows as slightly smaller type, never as text cut
 * off.
 */
import type { NoteWidget } from '../../shared/model';
import { textWidth } from '../charts/measure';

/** Line height and paragraph spacing of `.ow-note__flow` (other.css). */
const LINE = 1.45;
const PARAGRAPH = 0.55;
const HEADING_SCALE: Record<number, number> = { 1: 1.6, 2: 1.33, 3: 1.15 };
/** Wrapping wastes some of each line; measured widths are scaled up by this. */
const WRAP_SLACK = 1.08;

/** Whether the layout can estimate this note's text: no images, tables or code blocks. */
export function estimable(markdown: string): boolean {
  return !/!\[|^\s*\||^\s*```/m.test(markdown);
}

function plain(line: string): string {
  return line
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .trim();
}

/**
 * The height in pixels a note needs at `width` pixels, padding included, or
 * undefined when its content cannot be estimated.
 */
export function noteHeight(note: NoteWidget, width: number, rem: number): number | undefined {
  const { markdown, size, padded, swatch } = note.spec;
  if (!estimable(markdown)) return undefined;
  const tinted = !!swatch;
  const padX = tinted ? (padded ? rem : 0.5 * rem) : 0;
  const padY = tinted ? (padded ? 0.75 * rem : 0.5 * rem) : padded ? 0.5 * rem : 0;
  const inner = Math.max(rem, width - 2 * padX);
  const body = 1.125 * rem * Math.min(2.5, Math.max(0.75, size || 1));

  let total = 0;
  let gapAfter = 0;
  const lines = markdown
    .replace(/^\s*%%%\s*$/gm, '')
    .trim()
    .split('\n');
  for (const raw of lines) {
    if (raw.trim() === '') {
      gapAfter = PARAGRAPH * body;
      continue;
    }
    total += total > 0 ? gapAfter : 0;
    gapAfter = 0;
    const heading = /^(#{1,6})\s+/.exec(raw);
    const list = /^\s*([-*+]|\d+\.)\s+/.exec(raw);
    const px = heading ? body * (HEADING_SCALE[heading[1]!.length] ?? 1) : body;
    const indent = list ? 1.25 * body : 0;
    const text = plain(raw.replace(/^#{1,6}\s+/, '').replace(/^\s*([-*+]|\d+\.)\s+/, ''));
    const room = Math.max(rem, inner - indent);
    const count = Math.max(1, Math.ceil((textWidth(text, px, 450) * WRAP_SLACK) / room));
    total += count * px * LINE;
    if (heading) gapAfter = 0.3 * px;
  }
  return total + 2 * padY;
}
