import { useLayoutEffect, useMemo, useRef } from 'react';
import type { StreamLevel } from '../../../shared/model';
import type { WidgetProps } from '../types';
import { fitRowCount, newestFirst, planColumns, streamTime } from './streamLayout';
import { Empty, readDuration, textWidth, useFontsReady, useRem } from './util';

const ORIGIN_LABEL = {
  logs: 'Service',
  events: 'Source',
  rum: 'Service',
  other: 'Source',
} as const;

function levelOf(level: StreamLevel | undefined): 'error' | 'warn' | 'quiet' {
  return level === 'error' || level === 'warn' ? level : 'quiet';
}

/**
 * A log or event stream, newest first: time, a level bar, the message on one
 * line, and origin and extra columns as width allows. Rows that do not fit
 * are left off; new rows slide in at the top.
 */
export function StreamBody({ widget, data, width, height }: WidgetProps<'stream'>) {
  const rem = useRem();
  useFontsReady();
  const listRef = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const rows = useMemo(() => newestFirst(data.rows), [data.rows]);
  const now = Date.now();

  const labelPx = 0.875 * rem;
  const rowHeight = 2 * rem;
  const gap = 0.75 * rem;
  const bar = 3;

  const { columns: extraColumns, showMessage } = widget.spec;
  const times = rows.map((row) => streamTime(row.time, now));
  const timeW = Math.max(0, ...times.slice(0, 40).map((t) => textWidth(t, labelPx, 400))) + 2;
  const originW = Math.min(
    Math.max(7 * rem, 0.2 * width),
    12 * rem,
    Math.max(
      0,
      ...rows.slice(0, 40).map((row) => (row.origin ? textWidth(row.origin, labelPx, 400) : 0)),
    ),
  );
  const extraWidths = extraColumns.map((column) => {
    const widest = Math.max(
      textWidth(column.label, 0.75 * rem, 400),
      ...rows.slice(0, 40).map((row) => textWidth(row.fields?.[column.key] ?? '', labelPx, 400)),
    );
    return { key: column.key, width: Math.min(11 * rem, Math.max(3 * rem, widest + 2)) };
  });
  const plan = planColumns({
    width,
    gap,
    bar,
    time: timeW,
    origin: originW > 0 ? originW + 2 : 0,
    showMessage,
    messageMin: Math.min(18 * rem, 0.45 * width),
    extras: extraWidths,
  });
  const headed = plan.extras.length > 0 && height >= 6 * rem;
  const headerHeight = headed ? 1.5 * rem : 0;
  const count = fitRowCount(rows.length, height, rowHeight, headerHeight);
  const shown = rows.slice(0, count);
  const shownKey = shown.map((row) => row.id).join('|');

  // New rows push the list down from above; the rest follow over --t-data.
  useLayoutEffect(() => {
    const ids = shown.map((row) => row.id);
    const previous = seen.current;
    seen.current = new Set(ids);
    if (!previous || previous.size === 0) return;
    let fresh = 0;
    while (fresh < ids.length && !previous.has(ids[fresh]!)) fresh += 1;
    const el = listRef.current;
    const duration = readDuration('--t-data');
    if (!el || fresh === 0 || fresh === ids.length || duration <= 0 || !el.animate) return;
    el.animate(
      [{ transform: `translateY(${-fresh * rowHeight}px)` }, { transform: 'translateY(0)' }],
      { duration, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
    );
    el.querySelectorAll<HTMLElement>('[data-fresh]').forEach((row) =>
      row.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: 'ease-out' }),
    );
    // shownKey stands for `shown`, which is a new array on every render.
  }, [shownKey, rowHeight]);

  if (rows.length === 0) {
    return (
      <div style={{ width, height, position: 'relative' }}>
        <Empty>No events in this window</Empty>
      </div>
    );
  }

  const previous = seen.current;
  const extraLabel = new Map(extraColumns.map((column) => [column.key, column.label]));

  return (
    <div className="ow-stream" style={{ width, height }}>
      {headed && (
        <div
          className="ow-stream__row ow-stream__head"
          style={{ gridTemplateColumns: plan.template, columnGap: gap, height: headerHeight }}
        >
          <span />
          <span />
          {plan.showOrigin && <span>{ORIGIN_LABEL[widget.spec.source]}</span>}
          {showMessage && <span>Message</span>}
          {plan.extras.map((key) => (
            <span key={key}>{extraLabel.get(key)}</span>
          ))}
        </div>
      )}
      <div ref={listRef} className="ow-stream__list">
        {shown.map((row) => {
          const index = rows.indexOf(row);
          return (
            <div
              key={row.id}
              className="ow-stream__row"
              data-level={levelOf(row.level)}
              data-fresh={previous && previous.size > 0 && !previous.has(row.id) ? '' : undefined}
              style={{ gridTemplateColumns: plan.template, columnGap: gap, height: rowHeight }}
            >
              <span className="ow-stream__bar" />
              <span className="ow-stream__time tabular">{times[index]}</span>
              {plan.showOrigin && <span className="ow-stream__origin">{row.origin ?? ''}</span>}
              {showMessage && (
                <span className="ow-stream__message" title={row.message}>
                  {row.message}
                </span>
              )}
              {plan.extras.map((key) => (
                <span key={key} className="ow-stream__field">
                  {row.fields?.[key] ?? ''}
                </span>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
