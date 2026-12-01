import { formatAgo } from '../../../shared/format';
import type { MonitorItem, MonitorState, MonitorsData } from '../../../shared/model';
import type { WidgetProps } from '../types';
import {
  STATE_LABEL,
  STATE_LEVEL,
  allOk,
  countEntries,
  totalCount,
  worstFirst,
} from './monitorRules';
import { fitRows, FLOOR_ROW_REM, rowType, useListMode } from '../../charts/rows';
import { fitListRows } from './streamLayout';
import { Empty, estimateWidth, fitLine, useFontsReady, useRem } from './util';

function Mark({ state }: { state: MonitorState }) {
  return <span className="ow-mark" data-level={STATE_LEVEL[state]} data-state={state} />;
}

function plural(n: number, unit: 'monitors' | 'groups'): string {
  if (unit === 'groups') return n === 1 ? 'group' : 'groups';
  return n === 1 ? 'monitor' : 'monitors';
}

interface CountsProps {
  data: MonitorsData;
  hideOk: boolean;
  unit: 'monitors' | 'groups';
  width: number;
  height: number;
  rem: number;
}

/** One figure per state that has any, worst first, or a calm all-OK line. */
function Counts({ data, hideOk, unit, width, height, rem }: CountsProps) {
  const total = totalCount(data);
  const ok = allOk(data);
  const entries = ok
    ? [{ state: 'ok' as const, count: data.counts.ok }]
    : countEntries(data, hideOk);
  const anyWrong = !ok;
  const labelH = 1.5 * rem;
  const gap = 1.5 * rem;

  // Short tiles set the counts on one line.
  if (height < 4.25 * rem) {
    const size = Math.min(1.75 * rem, Math.max(rem, height * 0.6));
    return (
      <div className="ow-counts ow-counts--inline" style={{ width, height, fontSize: size }}>
        {ok ? (
          <span className="ow-counts__item" data-state="ok" data-calm="">
            <Mark state="ok" />
            <span className="ow-counts__sentence">
              All {total} {plural(total, unit)} OK
            </span>
          </span>
        ) : (
          entries.map((entry) => (
            <span
              key={entry.state}
              className="ow-counts__item"
              data-state={entry.state}
              data-quiet={entry.state === 'ok' ? '' : undefined}
            >
              <Mark state={entry.state} />
              <span className="ow-counts__figure tabular">
                {entry.count.toLocaleString('en-US')}
              </span>
              <span className="ow-counts__label">{STATE_LABEL[entry.state]}</span>
            </span>
          ))
        )}
      </div>
    );
  }

  const n = entries.length;
  const cellW = (width - gap * (n - 1)) / n;
  const figH = Math.min(height - labelH - 0.25 * rem, 9 * rem);
  // OK steps back while anything is wrong; a calm all-OK figure stays modest.
  const scaleOf = (state: MonitorState) => (ok ? 0.8 : state === 'ok' && anyWrong ? 0.62 : 1);
  const fits = entries.map((entry) => {
    const own = figH * scaleOf(entry.state);
    const fit = fitLine(
      entry.count.toLocaleString('en-US'),
      cellW,
      own,
      own,
      1.25 * rem,
      600,
      1.05,
    );
    return { ...fit, size: fit.size / scaleOf(entry.state) };
  });
  // One scale for every figure, so they read as a set.
  const size = Math.min(...fits.map((f) => f.size));
  const stretch = Math.min(...fits.map((f) => f.stretch));
  // Narrow cells set the state labels narrower before they would clip ("No data").
  const labelRoom = cellW - 1.25 * rem;
  const labelWide = Math.max(
    ...entries.map((entry) => estimateWidth(STATE_LABEL[entry.state], 0.875 * rem)),
  );
  const labelStretch = ok || labelWide <= labelRoom ? undefined : '72%';

  return (
    <div className="ow-counts" style={{ width, height, columnGap: gap }}>
      {entries.map((entry) => (
        <div
          key={entry.state}
          className="ow-counts__cell"
          data-state={entry.state}
          data-quiet={entry.state === 'ok' && anyWrong ? '' : undefined}
          data-calm={ok ? '' : undefined}
        >
          <span
            className="ow-counts__figure tabular"
            style={{ fontSize: size * scaleOf(entry.state), fontStretch: `${stretch}%` }}
          >
            {entry.count.toLocaleString('en-US')}
          </span>
          <span className="ow-counts__label" style={{ height: labelH, fontStretch: labelStretch }}>
            <Mark state={entry.state} />
            {ok ? `All ${plural(total, unit)} OK` : STATE_LABEL[entry.state]}
          </span>
        </div>
      ))}
    </div>
  );
}

interface ListProps {
  items: MonitorItem[];
  width: number;
  height: number;
  rem: number;
  quietOk: boolean;
}

/** Monitor rows, worst first: mark, name, scope and how long in that state. */
function List({ items, width, height, rem, quietOk }: ListProps) {
  const mode = useListMode();
  const fit =
    mode === 'all'
      ? fitRows(items.length, height, 2 * rem, 2 * rem, 1.5 * rem, FLOOR_ROW_REM * rem)
      : { ...fitListRows(items.length, height, 2 * rem, 1.5 * rem), rowHeight: 2 * rem };
  const rowH = fit.rowHeight;
  const shown = items.slice(0, fit.visible);
  const showScope = width >= 22 * rem && items.some((item) => item.scope);
  const now = Date.now();
  const template = showScope
    ? `0.625rem minmax(0, 1fr) minmax(0, ${width >= 40 * rem ? '0.6fr' : '0.45fr'}) 2.5rem`
    : '0.625rem minmax(0, 1fr) 2.5rem';
  return (
    <div className="ow-mlist" style={{ width, height, fontSize: rowType(rowH, 0.875 * rem, rem) }}>
      {shown.map((item) => (
        <div
          key={`${item.id}|${item.scope ?? ''}`}
          className="ow-mlist__row"
          data-state={item.state}
          data-quiet={quietOk && (item.state === 'ok' || item.state === 'muted') ? '' : undefined}
          style={{ height: rowH, gridTemplateColumns: template }}
        >
          <Mark state={item.state} />
          <span className="ow-mlist__name" title={item.name}>
            {item.name}
          </span>
          {showScope && <span className="ow-mlist__scope">{item.scope ?? ''}</span>}
          <span className="ow-mlist__since tabular">
            {item.since ? formatAgo(item.since, now) : ''}
          </span>
        </div>
      ))}
      {fit.hidden > 0 && (
        <div className="ow-more" style={{ height: 1.5 * rem }}>
          {fit.hidden} more
        </div>
      )}
    </div>
  );
}

/** Monitor summary: counts by state, a worst-first list, or both. */
export function MonitorsBody({ widget, data, width, height }: WidgetProps<'monitors'>) {
  const rem = useRem();
  useFontsReady();
  const { display, hideOk, unit } = widget.spec;
  const total = totalCount(data);
  if (total === 0 && data.items.length === 0) {
    return (
      <div style={{ width, height, position: 'relative' }}>
        <Empty>No monitors match</Empty>
      </div>
    );
  }
  const ok = allOk(data);
  const items = worstFirst(data.items).filter(
    (item) => !(hideOk && (item.state === 'ok' || item.state === 'muted')),
  );

  if (
    display === 'counts' ||
    (display === 'list' && items.length === 0) ||
    (display === 'both' && items.length === 0)
  ) {
    return (
      <Counts data={data} hideOk={hideOk} unit={unit} width={width} height={height} rem={rem} />
    );
  }
  if (display === 'list') {
    return <List items={items} width={width} height={height} rem={rem} quietOk={!ok} />;
  }
  const countsH = Math.min(7.5 * rem, Math.max(4.5 * rem, height * 0.38));
  const listH = height - countsH - rem;
  if (listH < 2 * rem) {
    return (
      <Counts data={data} hideOk={hideOk} unit={unit} width={width} height={height} rem={rem} />
    );
  }
  return (
    <div className="ow-both" style={{ width, height }}>
      <Counts data={data} hideOk={hideOk} unit={unit} width={width} height={countsH} rem={rem} />
      <List items={items} width={width} height={listH} rem={rem} quietOk={!ok} />
    </div>
  );
}
