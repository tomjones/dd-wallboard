import { arc, pie, type PieArcDatum } from 'd3-shape';
import { useState } from 'react';
import { formatValue } from '../../../shared/format';
import type { Palette, RankedRow } from '../../../shared/model';
import {
  Empty,
  FitText,
  layoutLegend,
  Legend,
  legendColumnWidth,
  Tooltip,
  useFontsVersion,
  useRem,
  useSeriesColors,
  type LegendEntry,
} from '../../charts';
import { SERIES_OVERFLOW } from '../../theme/colors';
import type { WidgetProps } from '../types';

export interface Slice {
  key: string;
  label: string;
  value: number;
  other: boolean;
}

export const OTHER_KEY = '__other__';

/**
 * At most `max` slices in the given order; the rest fold into "Other". Rows
 * without a positive value draw nothing.
 */
export function slicesOf(rows: RankedRow[], max = 8): Slice[] {
  const positive = rows.filter(
    (r): r is RankedRow & { value: number } => r.value !== null && r.value > 0,
  );
  if (positive.length <= max)
    return positive.map((r) => ({ key: r.key, label: r.label, value: r.value, other: false }));
  const head = positive
    .slice(0, max)
    .map((r) => ({ key: r.key, label: r.label, value: r.value, other: false }));
  const rest = positive.slice(max).reduce((s, r) => s + r.value, 0);
  return [
    ...head,
    { key: OTHER_KEY, label: `Other (${positive.length - max})`, value: rest, other: true },
  ];
}

export function shareText(value: number, total: number): string {
  if (total <= 0) return '';
  const p = (value / total) * 100;
  if (p > 0 && p < 1) return '<1%';
  return `${Math.round(p)}%`;
}

/**
 * A donut with the total in the middle, 2px gaps between slices, at most eight
 * slices plus "Other", and a legend with each slice's value and share.
 */
export function PieBody({ widget, data, width, height, theme, onFill }: WidgetProps<'pie'>) {
  const rem = useRem();
  useFontsVersion();
  const [hover, setHover] = useState<number | null>(null);
  const slices = slicesOf(data.rows);
  const palette: Palette = widget.spec.palette === 'semantic' ? 'semantic' : 'categorical';
  const colors = useSeriesColors(
    theme,
    slices
      .filter((s) => !s.other)
      .map((s) => ({
        key: s.key,
        label: s.label,
        palette: widget.spec.palette ?? palette,
        group: 0,
      })),
  );
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (slices.length === 0 || total <= 0) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  const colorOf = (s: Slice) => (s.other ? SERIES_OVERFLOW[theme] : colors.get(s.key)!);
  const entries: LegendEntry[] = slices.map((s) => ({
    key: s.key,
    label: s.label,
    color: colorOf(s),
    mark: 'square',
    value: formatValue(s.value, data.unit).text,
    share: shareText(s.value, total),
  }));

  const showLegend = widget.spec.showLegend !== false;
  const gap = 1.5 * rem;
  let legend: { x: number; y: number; layout: ReturnType<typeof layoutLegend> } | null = null;
  let diameter = Math.min(width, height);
  let cx = width / 2;
  let cy = height / 2;
  if (showLegend) {
    const column = legendColumnWidth(entries, rem, Math.min(width * 0.55, 22 * rem));
    const rightDiameter = Math.min(height, width - column - gap);
    if (width >= height * 1.3 && rightDiameter >= 5 * rem) {
      diameter = rightDiameter;
      const layout = layoutLegend(entries, 'right', column, height, rem);
      const blockWidth = diameter + gap + column;
      const x0 = Math.max(0, (width - blockWidth) / 2);
      cx = x0 + diameter / 2;
      legend = { x: x0 + diameter + gap, y: (height - layout.height) / 2, layout };
    } else {
      // A column under the donut, so values and shares line up.
      const layout = layoutLegend(entries, 'right', width, height * 0.45, rem);
      diameter = Math.min(width, height - layout.height - 0.75 * rem);
      cy = diameter / 2;
      legend = { x: 0, y: diameter + 0.75 * rem, layout };
      if (diameter < 4 * rem) {
        legend = null;
        diameter = Math.min(width, height);
        cy = height / 2;
      }
    }
  }
  const outer = Math.max(4, diameter / 2);
  const inner = outer * 0.64;
  const arcs = pie<Slice>()
    .sort(null)
    .value((s) => s.value)(slices);
  const shape = arc<PieArcDatum<Slice>>()
    .innerRadius(inner)
    .outerRadius(outer)
    .padRadius(outer)
    .padAngle(Math.min(0.2, 2 / outer));

  const totalText = formatValue(total, data.unit);
  const boxW = inner * 1.45;
  const boxH = inner * 0.5;
  const caption = inner >= 2.5 * rem;
  const hovered = hover !== null ? slices[hover] : undefined;

  return (
    <div className={`chart${onFill ? ' chart--on-fill' : ''}`} style={{ width, height }}>
      <svg
        width={width}
        height={height}
        style={{ position: 'absolute', inset: 0 }}
        role="img"
        aria-label={widget.title ?? 'Pie chart'}
      >
        <g transform={`translate(${cx},${cy})`}>
          {arcs.map((a, i) => (
            <path
              key={a.data.key}
              d={shape(a) ?? ''}
              fill={colorOf(a.data)}
              opacity={hover === null || hover === i ? 1 : 0.55}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          ))}
          {caption && (
            <text
              y={-boxH / 2 - 0.35 * rem}
              textAnchor="middle"
              className="chart__tick"
              style={{ fontSize: 'var(--fs-label)', fill: 'var(--ink-3)' }}
            >
              Total
            </text>
          )}
        </g>
      </svg>
      <div
        style={{
          position: 'absolute',
          left: cx - boxW / 2,
          top: cy - boxH / 2 + (caption ? 0.25 * rem : 0),
          color: 'var(--ink)',
        }}
      >
        <FitText
          text={totalText.number}
          unit={totalText.unit}
          unitFirst={totalText.unitFirst}
          width={boxW}
          height={boxH}
          unitStyle={{ fill: 'var(--ink-2)' }}
        />
      </div>
      {legend && <Legend entries={entries} layout={legend.layout} x={legend.x} y={legend.y} />}
      {hovered && (
        <Tooltip
          x={cx}
          y={cy}
          width={width}
          height={height}
          rows={[
            {
              key: hovered.key,
              color: colorOf(hovered),
              mark: 'square',
              label: hovered.label,
              value: `${formatValue(hovered.value, data.unit).text} · ${shareText(hovered.value, total)}`,
            },
          ]}
        />
      )}
    </div>
  );
}
