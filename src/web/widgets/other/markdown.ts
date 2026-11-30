/**
 * Datadog note Markdown to safe HTML. Raw HTML in the source is escaped by
 * markdown-it, and DOMPurify removes anything that still could run script.
 */
import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

// markdown-it's own rule, plus inline SVG images: an <img> never runs a script inside an SVG.
const BAD_PROTOCOL = /^(vbscript|javascript|file|data):/;
const GOOD_DATA = /^data:image\/(gif|png|jpeg|webp|svg\+xml)[;,]/;
md.validateLink = (url: string) => {
  const link = url.trim().toLowerCase();
  return !BAD_PROTOCOL.test(link) || GOOD_DATA.test(link);
};

// Datadog wraps some generated text in %%% fences; they mean nothing here.
const FENCE = /^\s*%%%\s*$/gm;

let hooked = false;
function purifier() {
  if (!hooked && typeof DOMPurify.addHook === 'function') {
    DOMPurify.addHook('afterSanitizeAttributes', (node) => {
      if (node.tagName === 'A' && node.getAttribute('href')) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
      if (node.tagName === 'IMG') {
        node.setAttribute('loading', 'lazy');
        node.setAttribute('decoding', 'async');
      }
    });
    hooked = true;
  }
  return DOMPurify;
}

/** Renders note Markdown to sanitized HTML. */
export function renderMarkdown(source: string): string {
  return sanitizeHtml(md.render(source.replace(FENCE, '')));
}

/** The second line of defense: strips scripts, handlers and script URLs from HTML. */
export function sanitizeHtml(html: string): string {
  return purifier().sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe'],
    FORBID_ATTR: ['style'],
    ADD_ATTR: ['target'],
  });
}

export { labelText, LABEL_MAX } from './noteLabel';
