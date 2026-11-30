import type { CSSProperties, ReactNode } from 'react';
import { Swatch } from './Legend';

export interface TooltipRow {
  key: string;
  color?: string;
  mark?: 'line' | 'square';
  label: string;
  value: string;
}

export interface TooltipProps {
  /** Anchor point inside the chart box, in pixels. */
  x: number;
  y: number;
  /** The chart box, so the tooltip flips to stay inside it. */
  width: number;
  height: number;
  title?: ReactNode;
  rows: TooltipRow[];
  /** Rows beyond this collapse into "and N more". */
  maxRows?: number;
}

/**
 * The hover readout. The value leads in strong ink and the label follows in
 * secondary ink. Labels are rendered as text nodes.
 */
export function Tooltip({ x, y, width, height, title, rows, maxRows = 10 }: TooltipProps) {
  const shown = rows.slice(0, maxRows);
  const left = x > width * 0.55;
  const vertical = y < height * 0.3 ? '0' : y > height * 0.7 ? '-100%' : '-50%';
  const style: CSSProperties = {
    left: left ? undefined : x + 14,
    right: left ? width - x + 14 : undefined,
    top: y,
    transform: `translateY(${vertical})`,
  };
  return (
    <div className="chart-tooltip" style={style} role="status">
      {title !== undefined && <div className="chart-tooltip__title">{title}</div>}
      {shown.map((row) => (
        <div key={row.key} className="chart-tooltip__row">
          {row.color && <Swatch color={row.color} mark={row.mark ?? 'line'} />}
          <span className="chart-tooltip__value">{row.value}</span>
          <span className="chart-tooltip__label">{row.label}</span>
        </div>
      ))}
      {rows.length > shown.length && (
        <div className="chart-tooltip__more">and {rows.length - shown.length} more</div>
      )}
    </div>
  );
}

/** The quiet state of a chart with nothing to draw. */
export function Empty({ message = 'No data in this window' }: { message?: string }) {
  return <div className="chart-empty">{message}</div>;
}
