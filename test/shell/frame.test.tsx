// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BoardWidget, ValueData } from '../../src/shared/model';
import { WidgetFrame } from '../../src/web/board/Frame';

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
afterEach(cleanup);

const widget = {
  id: 'v',
  type: 'value',
  sourceType: 'query_value',
  title: 'Error rate',
  pinnedTimeframe: '1w',
  rect: { x: 0, y: 0, w: 2, h: 2 },
  needsData: true,
  spec: { autoscale: true, align: 'left', trend: 'none' },
} as Extract<BoardWidget, { type: 'value' }>;

const data = (tone?: ValueData['tone']): ValueData => ({
  kind: 'value',
  value: 0.42,
  unit: { name: 'percent', short: '%' },
  tone,
});

const frame = (state: Parameters<typeof WidgetFrame>[0]['state']) =>
  render(
    <WidgetFrame widget={widget} state={state} width={300} height={160} rem={16} theme="dark" />,
  ).container;

describe('widget frame', () => {
  it('shows the title, the pinned timeframe and a still placeholder before data', () => {
    const el = frame(undefined);
    expect(el.querySelector('.widget__name')?.textContent).toBe('Error rate');
    expect(el.querySelector('.widget__pinned')?.textContent).toBe('1w');
    expect(el.querySelector('.widget__placeholder--figure')).not.toBeNull();
    expect(el.querySelector('.widget')?.getAttribute('aria-busy')).toBe('true');
  });

  it('says what failed when there is no data', () => {
    const el = frame({ error: { code: 'forbidden', message: 'The key cannot read metrics.' } });
    expect(el.querySelector('.widget__error')?.textContent).toBe('The key cannot read metrics.');
    expect(el.querySelector('.widget__placeholder')).toBeNull();
  });

  it('keeps showing data after a failed refresh, with a quiet mark', () => {
    const el = frame({ data: data(), error: { code: 'network', message: 'Datadog timed out.' } });
    expect(el.querySelector('.widget__error')).toBeNull();
    expect(el.querySelector('.widget__stale')).not.toBeNull();
    expect(el.querySelector('.widget__body')?.children.length).toBe(1);
  });

  it('fills the tile when the data carries a fill tone', () => {
    const el = frame({ data: data({ level: 'critical', emphasis: 'fill' }) });
    expect(el.querySelector('.widget')?.getAttribute('data-tone-fill')).toBe('critical');
    const plain = frame({ data: data({ level: 'critical', emphasis: 'text' }) });
    expect(plain.querySelector('.widget')?.hasAttribute('data-tone-fill')).toBe(false);
  });
});

describe('short filled value tiles', () => {
  const filled = data({ level: 'critical', emphasis: 'fill' });
  const draw = (height: number) =>
    render(
      <WidgetFrame
        widget={widget}
        state={{ data: filled }}
        width={400}
        height={height}
        rem={16}
        theme="dark"
      />,
    ).container;

  it('puts the title and the figure on one line when the tile is short', () => {
    const el = draw(70);
    expect(el.querySelector('.widget')?.classList.contains('widget--inline')).toBe(true);
    const svg = el.querySelector('.widget__body svg');
    // The figure gets the whole height inside the padding.
    expect(Number(svg?.getAttribute('height'))).toBeGreaterThan(70 - 2 * 16);
  });

  it('keeps the title above the figure in a taller tile', () => {
    expect(draw(160).querySelector('.widget--inline')).toBeNull();
  });
});
