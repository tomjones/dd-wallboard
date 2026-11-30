// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { labelText, renderMarkdown, sanitizeHtml } from '../../src/web/widgets/other/markdown';

/** Parses HTML and returns the elements, so tests look at markup and not escaped text. */
function elements(html: string): Element[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return [...doc.body.querySelectorAll('*')];
}

function hasHandler(html: string): boolean {
  return elements(html).some((el) => [...el.attributes].some((a) => /^on/i.test(a.name)));
}

function scriptHref(html: string): boolean {
  return elements(html).some((el) => /^\s*javascript:/i.test(el.getAttribute('href') ?? ''));
}

describe('note markdown', () => {
  it('never lets a script tag through', () => {
    const html = renderMarkdown('Hello <script>alert(1)</script> **world**');
    expect(elements(html).some((el) => el.tagName === 'SCRIPT')).toBe(false);
    expect(html).toContain('<strong>world</strong>');
    // And if raw HTML ever reached the sanitizer, the script would still go.
    const raw = sanitizeHtml('<p>Hi</p><script>alert(1)</script>');
    expect(raw).not.toMatch(/<script/i);
    expect(raw).toContain('<p>Hi</p>');
  });

  it('drops a javascript: link', () => {
    const html = renderMarkdown('[click me](javascript:alert(1))');
    expect(scriptHref(html)).toBe(false);
    expect(elements(html).some((el) => el.tagName === 'A')).toBe(false);
    const raw = sanitizeHtml(
      '<a href="javascript:alert(1)">x</a><a href=" JaVaScRiPt:alert(1)">y</a>',
    );
    expect(scriptHref(raw)).toBe(false);
    expect(raw).toContain('x');
  });

  it('drops event handlers and raw HTML', () => {
    const html = renderMarkdown(
      '<img src=x onerror="alert(1)"> <a href="https://a.b" onclick="x()">a</a>',
    );
    expect(hasHandler(html)).toBe(false);
    expect(elements(html).some((el) => el.tagName === 'IMG')).toBe(false);
    const raw = sanitizeHtml(
      '<img src=x onerror="alert(1)"><a href="https://a.b" onclick="x()">a</a>',
    );
    expect(hasHandler(raw)).toBe(false);
  });

  it('keeps ordinary links, opening them in a new tab, and linkifies bare URLs', () => {
    const html = renderMarkdown('See [runbook](https://example.com/run) or https://example.com/x');
    expect(html).toContain('href="https://example.com/run"');
    expect(html).toContain('href="https://example.com/x"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('keeps images, including inline SVG data images', () => {
    const svg = 'data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E';
    expect(renderMarkdown(`![diagram](${svg})`)).toContain('<img');
    expect(renderMarkdown('![x](data:text/html;base64,PHNjcmlwdD4=)')).not.toContain('<img');
  });

  it('treats a single short line as a section label', () => {
    expect(labelText('## Requests')).toBe('Requests');
    expect(labelText('Deliveries')).toBe('Deliveries');
    expect(labelText('**Payments** [docs](https://x.y)')).toBe('Payments docs');
    expect(labelText('Line one\nLine two')).toBeUndefined();
    expect(labelText('- a list item')).toBeUndefined();
    expect(labelText('This note explains the board and is a sentence.')).toBeUndefined();
    expect(labelText('x'.repeat(80))).toBe('x'.repeat(80));
    expect(labelText('x'.repeat(81))).toBeUndefined();
  });
});
