import type { CSSProperties } from 'react';
import type { SloItem } from '../../../shared/model';
import type { WidgetProps } from '../types';
import {
  SLO_LEVEL,
  budgetShare,
  budgetText,
  formatAchieved,
  formatTarget,
  windowLabel,
} from './sloRules';
import { fitRows, FLOOR_ROW_REM, rowType, useListMode } from '../../charts/rows';
import { fitListRows } from './streamLayout';
import { Empty, fitLine, useFontsReady, useRem } from './util';

/** A thin error-budget meter on a lighter step of its own color. */
function Meter({ item, width }: { item: SloItem; width?: number | string }) {
  const share = budgetShare(item.budgetRemaining);
  const over = item.budgetRemaining !== null && item.budgetRemaining < 0;
  return (
    <span
      className="ow-meter"
      data-level={over ? 'critical' : SLO_LEVEL[item.state]}
      style={{ width } as CSSProperties}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={item.budgetRemaining ?? undefined}
      aria-label="Error budget left"
    >
      <span className="ow-meter__fill" style={{ width: `${share * 100}%` }} />
    </span>
  );
}

function One({
  item,
  width,
  height,
  rem,
}: {
  item: SloItem;
  width: number;
  height: number;
  rem: number;
}) {
  const hasValue = item.value !== null;
  // Without data the figure gives way to a quiet "No data" at heading size.
  const achieved = hasValue ? formatAchieved(item.value, item.target) : 'No data';
  const figureText = hasValue ? `${achieved}%` : achieved;
  const cap = hasValue ? Infinity : 2 * rem;
  const detailsH = 3.75 * rem;
  const compact = height - detailsH < 2.25 * rem;

  if (compact) {
    // Short tiles: the figure beside its target and meter.
    const figW = Math.min(width * 0.45, 10 * rem);
    const fit = fitLine(
      figureText,
      figW,
      height,
      Math.min(height * 0.9, 2.5 * rem, cap),
      rem,
      600,
      1.05,
    );
    return (
      <div className="ow-slo ow-slo--compact" style={{ width, height }} data-state={item.state}>
        <span
          className="ow-slo__figure tabular"
          style={{ fontSize: fit.size, fontStretch: `${fit.stretch}%` }}
        >
          {achieved}
          {hasValue && <span className="ow-slo__unit">%</span>}
        </span>
        <span className="ow-slo__side">
          <span className="ow-slo__meta">
            Target {formatTarget(item.target)}% · {windowLabel(item.window)}
          </span>
          <Meter item={item} />
          <span className="ow-slo__budget">{budgetText(item.budgetRemaining)}</span>
        </span>
      </div>
    );
  }

  const figH = Math.min(height - detailsH, 8 * rem, cap);
  const fit = fitLine(figureText, width, figH, figH, 1.5 * rem, 600, 1.02);
  return (
    <div className="ow-slo" style={{ width, height }} data-state={item.state}>
      <span
        className="ow-slo__figure tabular"
        style={{ fontSize: fit.size, fontStretch: `${fit.stretch}%` }}
      >
        {achieved}
        {hasValue && <span className="ow-slo__unit">%</span>}
      </span>
      <span className="ow-slo__meta">
        Target {formatTarget(item.target)}% · {windowLabel(item.window)}
      </span>
      <Meter item={item} />
      <span className="ow-slo__budget">{budgetText(item.budgetRemaining)}</span>
    </div>
  );
}

function List({
  items,
  width,
  height,
  rem,
}: {
  items: SloItem[];
  width: number;
  height: number;
  rem: number;
}) {
  const showTarget = width >= 26 * rem;
  const showMeter = width >= 19 * rem;
  const headH = height >= 7 * rem ? 1.5 * rem : 0;
  const mode = useListMode();
  const fit =
    mode === 'all'
      ? fitRows(
          items.length,
          height - headH,
          2.25 * rem,
          2.25 * rem,
          1.5 * rem,
          FLOOR_ROW_REM * rem,
        )
      : {
          ...fitListRows(items.length, height - headH, 2.25 * rem, 1.5 * rem),
          rowHeight: 2.25 * rem,
        };
  const rowH = fit.rowHeight;
  const cols = ['minmax(0, 1fr)', '4.75rem'];
  if (showTarget) cols.push('4.25rem');
  if (showMeter) cols.push(width >= 34 * rem ? '10rem' : '7.5rem');
  const template = cols.join(' ');
  return (
    <div
      className="ow-slolist"
      style={{ width, height, fontSize: rowType(rowH, 0.875 * rem, rem) }}
    >
      {headH > 0 && (
        <div
          className="ow-slolist__row ow-slolist__head"
          style={{ height: headH, gridTemplateColumns: template }}
        >
          <span />
          <span className="ow-num">Achieved</span>
          {showTarget && <span className="ow-num">Target</span>}
          {showMeter && <span>Error budget</span>}
        </div>
      )}
      {items.slice(0, fit.visible).map((item) => (
        <div
          key={item.id}
          className="ow-slolist__row"
          data-state={item.state}
          style={{ height: rowH, gridTemplateColumns: template }}
        >
          <span className="ow-slolist__name" title={item.name}>
            {item.name}
            <span className="ow-slolist__window"> · {item.window}</span>
          </span>
          <span className="ow-slolist__achieved ow-num tabular">
            {formatAchieved(item.value, item.target)}
            {item.value !== null ? '%' : ''}
          </span>
          {showTarget && (
            <span className="ow-slolist__target ow-num tabular">{formatTarget(item.target)}%</span>
          )}
          {showMeter && (
            <span className="ow-slolist__budget">
              <Meter item={item} />
              <span className="tabular">{budgetText(item.budgetRemaining, true)}</span>
            </span>
          )}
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

/** One objective as a figure with its target and budget, or a list of them. */
export function SloBody({ widget, data, width, height }: WidgetProps<'slo'>) {
  const rem = useRem();
  useFontsReady();
  if (data.items.length === 0) {
    return (
      <div style={{ width, height, position: 'relative' }}>
        <Empty>No objectives match</Empty>
      </div>
    );
  }
  if (!widget.spec.list && data.items.length === 1) {
    return <One item={data.items[0]!} width={width} height={height} rem={rem} />;
  }
  return <List items={data.items} width={width} height={height} rem={rem} />;
}
