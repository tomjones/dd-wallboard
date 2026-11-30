// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { StreamData, WidgetType } from '../../src/shared/model';
import { otherFixtures } from '../../src/web/widgets/other/fixtures';
import { otherWidgets } from '../../src/web/widgets/other';
import type { WidgetEntry, WidgetProps } from '../../src/web/widgets/types';

beforeAll(() => {
  // jsdom has no canvas; the widgets fall back to estimated text widths.
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
afterEach(cleanup);

const COL = 128;
const ROW = 84;
const GAP = 28;

function body(type: WidgetType) {
  const entry = otherWidgets[type] as WidgetEntry<WidgetType> | undefined;
  return entry?.Component as ComponentType<WidgetProps<WidgetType>>;
}

describe('every other-widget fixture renders', () => {
  for (const theme of ['dark', 'light'] as const) {
    for (const item of otherFixtures) {
      it(`${item.name} (${theme})`, () => {
        const Component = body(item.widget.type);
        expect(Component).toBeTruthy();
        const width = item.cols * COL + (item.cols - 1) * GAP;
        const height = item.rows * ROW + (item.rows - 1) * GAP;
        const { container } = render(
          <Component
            widget={item.widget}
            data={item.data as never}
            width={width}
            height={height}
            theme={theme}
            onFill={false}
          />,
        );
        expect(container.innerHTML.length).toBeGreaterThan(0);
      });
    }
  }
});

describe('stream refresh', () => {
  it('puts new rows on top and keeps the row count within the box', () => {
    const item = otherFixtures.find((f) => f.widget.type === 'stream' && f.rows === 3)!;
    const Component = body('stream');
    const data = item.data as StreamData;
    const props = {
      widget: item.widget,
      width: 600,
      height: 200,
      theme: 'dark' as const,
      onFill: false,
    };
    const { container, rerender } = render(<Component {...props} data={data as never} />);
    const before = container.querySelectorAll('.ow-stream__row').length;
    const newest = Math.max(...data.rows.map((row) => row.time));
    const next: StreamData = {
      kind: 'stream',
      rows: [
        { id: 'fresh', time: newest + 1000, level: 'error', message: 'Fresh row' },
        ...data.rows,
      ],
    };
    act(() => rerender(<Component {...props} data={next as never} />));
    const rows = container.querySelectorAll('.ow-stream__row');
    expect(rows.length).toBe(before);
    expect(rows[0]!.textContent).toContain('Fresh row');
    expect(rows[0]!.getAttribute('data-level')).toBe('error');
    expect(rows[0]!.hasAttribute('data-fresh')).toBe(true);
  });
});

describe('image failure', () => {
  it('shows the placeholder after a load error and tries again for a new URL', () => {
    const item = otherFixtures.find((f) => f.widget.type === 'image')!;
    const Component = body('image');
    const widget = (url: string) =>
      ({ ...item.widget, spec: { url, fit: 'contain' } }) as typeof item.widget;
    const props = { width: 400, height: 200, theme: 'light' as const, onFill: false };
    const { container, rerender } = render(
      <Component
        widget={widget('data:image/png;base64,AAAA')}
        data={undefined as never}
        {...props}
      />,
    );
    act(() => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('Image could not be loaded');

    rerender(<Component widget={widget('/logo.png')} data={undefined as never} {...props} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/logo.png');
  });
});

describe('check counts', () => {
  it('keeps the worst states and leaves out counts that do not fit', () => {
    const item = otherFixtures.find((f) => f.widget.type === 'check')!;
    const Component = body('check');
    const data = {
      kind: 'check' as const,
      state: 'warn' as const,
      counts: { ok: 45, warn: 2, critical: 0, unknown: 1 },
    };
    const props = { theme: 'dark' as const, onFill: true, data: data as never };
    const narrow = render(<Component widget={item.widget} width={200} height={300} {...props} />);
    const narrowCounts = [...narrow.container.querySelectorAll('.ow-check__count')];
    expect(narrowCounts.length).toBeGreaterThan(0);
    expect(narrowCounts.length).toBeLessThan(3);
    expect(narrowCounts[0]!.textContent).toContain('warning');
    cleanup();

    const wide = render(<Component widget={item.widget} width={900} height={300} {...props} />);
    expect(wide.container.querySelectorAll('.ow-check__count')).toHaveLength(3);
  });
});

describe('notes', () => {
  const Note = () => body('note');
  const draw = (markdown: string, swatch?: { hue: 'blue'; vivid: boolean }) =>
    render(
      (() => {
        const Component = Note();
        return (
          <Component
            widget={{
              id: 'n',
              type: 'note',
              sourceType: 'note',
              rect: { x: 0, y: 0, w: 6, h: 1 },
              needsData: false,
              spec: {
                markdown,
                ...(swatch ? { swatch } : {}),
                size: 1,
                align: 'left',
                valign: 'top',
                padded: true,
              },
            }}
            data={undefined as never}
            width={600}
            height={80}
            theme="dark"
            onFill={false}
          />
        );
      })(),
    ).container;

  it('draws a one-line note as a section heading, with a mark only when it has a color', () => {
    const vivid = draw('Alerts and pages', { hue: 'blue', vivid: true });
    expect(vivid.querySelector('.section-heading__title')?.textContent).toBe('Alerts and pages');
    expect(vivid.querySelector('.section-heading__swatch')).not.toBeNull();
    expect(vivid.querySelector('.ow-note--tint')).toBeNull();
    const plain = draw('## Requests');
    expect(plain.querySelector('.section-heading__title')?.textContent).toBe('Requests');
    expect(plain.querySelector('.section-heading__swatch')).toBeNull();
  });

  it('tints any other note with a color, vivid or not', () => {
    const el = draw('**Peak week.** Depots stay open late.\n\nSee the rota.', {
      hue: 'blue',
      vivid: true,
    });
    expect(el.querySelector('.ow-note--tint')).not.toBeNull();
    expect(el.querySelector('.section-heading')).toBeNull();
  });
});
