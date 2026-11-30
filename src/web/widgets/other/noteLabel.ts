/**
 * Which notes are section labels. Kept apart from the Markdown renderer so the
 * wall's layout engine can ask without loading it.
 */

// Datadog wraps some generated text in %%% fences; they mean nothing here.
const FENCE = /^\s*%%%\s*$/gm;

/** The longest label, in characters. A longer line is prose. */
export const LABEL_MAX = 80;

/**
 * The text of a note when it is a single short line, such as "## Requests" or
 * "Payments": a section label rather than prose. Undefined otherwise.
 */
export function labelText(source: string): string | undefined {
  const text = source.replace(FENCE, '').trim();
  if (!text || text.includes('\n')) return undefined;
  // Images, lists, quotes, tables and code are content, not labels.
  if (/!\[|^[-*+]\s|^[>|]|^```|^\d+\.\s/.test(text)) return undefined;
  const plain = text
    .replace(/^#{1,6}\s+/, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .trim();
  if (!plain || plain.length > LABEL_MAX) return undefined;
  // A full sentence is prose even when short.
  if (/[.!?]$/.test(plain) && plain.split(/\s+/).length > 5) return undefined;
  return plain;
}
