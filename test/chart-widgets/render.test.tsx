// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { WidgetType } from '../../src/shared/model';
import { chartWidgets } from '../../src/web/widgets/charts';
import { chartFixtures } from '../../src/web/widgets/charts/fixtures';
import type { WidgetEntry, WidgetProps } from '../../src/web/widgets/types';

afterEach(cleanup);

describe('every chart fixture renders', () => {
  for (const item of chartFixtures) {
    for (const theme of ['dark', 'light'] as const) {
      it(`${item.name} (${theme})`, () => {
        const entry = chartWidgets[item.widget.type] as WidgetEntry<WidgetType>;
        const Component = entry.Component as ComponentType<WidgetProps<WidgetType>>;
        const { container } = render(
          <Component
            widget={item.widget}
            data={item.data as never}
            width={item.cols * 128}
            height={item.rows * 84}
            theme={theme}
            onFill={false}
          />,
        );
        expect(container.firstChild).not.toBeNull();
      });
    }
  }

  it('says when a chart has no data', () => {
    const item = chartFixtures.find((f) => f.name === 'timeseries, no data in the window')!;
    const Component = chartWidgets.timeseries!.Component as ComponentType<WidgetProps<WidgetType>>;
    const { getByText } = render(
      <Component
        widget={item.widget}
        data={item.data as never}
        width={500}
        height={200}
        theme="dark"
        onFill={false}
      />,
    );
    expect(getByText('No data in this window')).toBeTruthy();
  });
});

describe('new data', () => {
  it('crossfades the old render into the new one instead of blanking', () => {
    document.documentElement.style.setProperty('--t-data', '450ms');
    const item = chartFixtures.find((f) => f.name.startsWith('timeseries, three lines'))!;
    const Component = chartWidgets.timeseries!.Component as ComponentType<WidgetProps<WidgetType>>;
    const props = {
      widget: item.widget,
      width: 800,
      height: 200,
      theme: 'dark' as const,
      onFill: false,
    };
    const { container, rerender } = render(<Component {...props} data={item.data as never} />);
    expect(container.querySelectorAll('svg[role="img"]').length).toBe(1);
    const next = structuredClone(item.data);
    rerender(<Component {...props} data={next as never} />);
    expect(container.querySelectorAll('svg.chart__layer--out').length).toBe(1);
    expect(container.querySelectorAll('svg.chart__layer--in').length).toBe(1);
    document.documentElement.style.removeProperty('--t-data');
  });
});
