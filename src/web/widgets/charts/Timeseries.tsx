import { area, curveMonotoneX, line } from 'd3-shape';
import { useMemo, useState, type PointerEvent } from 'react';
import { formatClock, formatValue } from '../../../shared/format';
import type { Marker, Series, TimeseriesData, TimeseriesWidget } from '../../../shared/model';
import {
  alignSeries,
  barPath,
  Empty,
  gridlineCount,
  isOverflow,
  layoutLegend,
  Legend,
  legendColumnWidth,
  legendPlacement,
  stackSeries,
  tickBase,
  TimeAxis,
  timeTicks,
  Tooltip,
  truncate,
  textWidth,
  useCrossfade,
  useFontsVersion,
  useRem,
  useSeriesColors,
  ValueAxis,
  valueAxisWidth,
  valueScale,
  valueTickLabel,
  valueText,
  type LegendEntry,
  type LegendLayout,
  type TimeTick,
  type ValueScale,
} from '../../charts';
import { statusColor, type Theme } from '../../theme/colors';
import type { WidgetProps } from '../types';

const LINE_WIDTH = { thin: 1.5, normal: 2, thick: 3 } as const;
/** Fill of a band in stacked areas: stronger than a lone area's wash, so the bands read as parts. */
const STACKED_AREA_OPACITY = 0.3;
/** The wall-colored gap between a band's fill and the line of the band below it. */
const STACK_GAP_PX = 3;
const DASH = { solid: undefined, dashed: '6 4', dotted: '0.5 4' } as const;

/** The last value of a series that is not a gap. */
export function latestValue(points: [number, number | null][]): number | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const v = points[i]![1];
    if (v !== null && Number.isFinite(v)) return v;
  }
  return null;
}

function latestPoint(points: [number, number | null][]): [number, number] | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const p = points[i]!;
    if (p[1] !== null && Number.isFinite(p[1])) return p as [number, number];
  }
  return null;
}

/** The smallest step between neighboring times: one bucket, even when empty buckets are left out. */
function smallestStep(times: number[]): number {
  let best = Infinity;
  for (let i = 1; i < times.length; i += 1) {
    const step = times[i]! - times[i - 1]!;
    if (step >= 1000 && step < best) best = step;
  }
  return Number.isFinite(best) ? best : 60_000;
}

/**
 * How wide bars may be drawn: the bucket width, less the 2px gap, but never
 * wider than the closest pair of neighboring bars allows, so bars never overlap
 * even when the reported bucket is wider than the data's own.
 */
export function barWidthFor(xs: number[], bucketPx: number): number {
  let closest = Math.abs(bucketPx);
  for (let i = 1; i < xs.length; i += 1) {
    const d = Math.abs(xs[i]! - xs[i - 1]!);
    if (d > 0 && d < closest) closest = d;
  }
  return Math.max(1, Math.min(24, closest - 2));
}

/** Series with at least one value to draw. */
export function drawable(data: TimeseriesData): Series[] {
  return data.series.filter((s) => s.points.some(([, v]) => v !== null && Number.isFinite(v)));
}

/** The last time and drawn value of a series, where it has one. */
function latestPlotted(times: number[], row: (number | null)[]): [number, number] | null {
  for (let k = row.length - 1; k >= 0; k -= 1) {
    const v = row[k];
    if (v !== null && v !== undefined && Number.isFinite(v)) return [times[k]!, v];
  }
  return null;
}

/**
 * Area series of one request stack, as Datadog draws them: positive values
 * pile up from zero and negative ones down, in series order. A lone area, and
 * every line or bar series, is drawn at its own value.
 */
export function stackAreas(
  series: Series[],
  values: (number | null)[][],
): { plotted: (number | null)[][]; floors: ((number | null)[] | undefined)[] } {
  const plotted = values.map((row) => [...row]);
  const floors: ((number | null)[] | undefined)[] = series.map(() => undefined);
  const byGroup = new Map<number, number[]>();
  series.forEach((s, i) => {
    if (s.display !== 'area') return;
    byGroup.set(s.group, [...(byGroup.get(s.group) ?? []), i]);
  });
  for (const members of byGroup.values()) {
    if (members.length < 2) continue;
    const slots = values[members[0]!]!.length;
    const up = new Array<number>(slots).fill(0);
    const down = new Array<number>(slots).fill(0);
    for (const i of members) {
      const floor: (number | null)[] = new Array(slots).fill(null);
      const top: (number | null)[] = new Array(slots).fill(null);
      for (let k = 0; k < slots; k += 1) {
        const v = values[i]![k];
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const pile = v >= 0 ? up : down;
        floor[k] = pile[k]!;
        top[k] = pile[k]! + v;
        pile[k] = top[k]!;
      }
      floors[i] = floor;
      plotted[i] = top;
    }
  }
  return { plotted, floors };
}

interface EndLabel {
  key: string;
  text: string;
  y: number;
}

interface ChartModel {
  series: Series[];
  times: number[];
  values: (number | null)[][];
  /** Where each series is drawn: its value, or the top of its band when areas stack. */
  plotted: (number | null)[][];
  /** The bottom of each stacked area band; undefined for a series that does not stack. */
  floors: ((number | null)[] | undefined)[];
  interval: number;
  plot: { left: number; right: number; top: number; bottom: number };
  x: (t: number) => number;
  y: ValueScale;
  tickLabels: string[];
  showYLabels: boolean;
  timeTicks: TimeTick[];
  showX: boolean;
  legend?: { layout: LegendLayout; entries: LegendEntry[]; x: number; y: number };
  endLabels: EndLabel[];
  endDots: boolean;
}

/** Lays out a timeseries chart from its data and its box. */
function buildModel(
  data: TimeseriesData,
  widget: TimeseriesWidget,
  width: number,
  height: number,
  rem: number,
  colors: Map<string, string>,
  range: { from: number; to: number } | undefined,
): ChartModel | null {
  const series = drawable(data);
  if (series.length === 0 || width < 2 * rem || height < 1.5 * rem) return null;
  const { times, values } = alignSeries(series);
  const { plotted, floors } = stackAreas(series, values);
  const interval = Math.min(data.interval ?? Infinity, smallestStep(times));
  const unit = series.find((s) => s.unit)?.unit;
  const format = (v: number | null) => valueText(v, unit);
  const hasBars = series.some((s) => s.display === 'bars');

  const showYLabels = height >= 5.5 * rem && width >= 14 * rem;
  const showX = height >= 6.5 * rem && width >= 12 * rem;
  const xBand = showX ? 1.5 * rem : 0;
  const top = showYLabels ? 0.5 * rem : 0.25 * rem;

  // Legend: none for one series; right when the chart is wide, else below.
  let legend: ChartModel['legend'];
  const wantLegend = widget.spec.showLegend !== false && series.length >= 2 && height >= 6 * rem;
  let legendRight = 0;
  let legendBelow = 0;
  if (wantLegend) {
    const entries: LegendEntry[] = series.map((s) => ({
      key: s.key,
      label: s.label,
      color: colors.get(s.key)!,
      mark: s.display === 'line' ? 'line' : 'square',
      value: format(latestValue(s.points)),
    }));
    const columnWidth = legendColumnWidth(entries, rem, Math.min(width * 0.34, 22 * rem));
    const placement = legendPlacement(entries.length, width, height, columnWidth, rem);
    if (placement === 'right') {
      const layout = layoutLegend(entries, 'right', columnWidth, height - top - xBand, rem);
      legend = { layout, entries, x: width - columnWidth, y: top - 0.25 * rem };
      legendRight = columnWidth + 1.5 * rem;
    } else {
      const maxLines = height >= 16 * rem ? 3 : height >= 10 * rem ? 2 : 1;
      const layout = layoutLegend(entries, 'below', width, height * 0.3, rem, maxLines);
      legend = { layout, entries, x: 0, y: height - layout.height };
      legendBelow = layout.height + 0.5 * rem;
    }
  }

  const bottom = height - xBand - legendBelow;
  const plotHeight = Math.max(1, bottom - top);

  // Value domain: stacked bars plus every line and area value.
  const barIdx = series.map((s, i) => (s.display === 'bars' ? i : -1)).filter((i) => i >= 0);
  const stack = stackSeries(barIdx.map((i) => values[i]!));
  let lo = hasBars ? stack.min : Infinity;
  let hi = hasBars ? stack.max : -Infinity;
  series.forEach((s, i) => {
    if (s.display === 'bars') return;
    for (const v of [...plotted[i]!, ...(floors[i] ?? [])]) {
      if (v === null || !Number.isFinite(v)) continue;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  });
  const axis = { ...widget.spec.yAxis };
  if (hasBars || floors.some(Boolean)) axis.includeZero = true;
  const base = tickBase(unit, Math.max(Math.abs(lo), Math.abs(hi)));
  const y = valueScale(lo, hi, axis, bottom, top, gridlineCount(plotHeight, rem), base);
  const tickLabels = y.ticks.map((t) => valueTickLabel(t, unit));
  const left = showYLabels ? valueAxisWidth(tickLabels, rem) : 0;

  // Direct labels at line ends: the value for one series, names for two to four.
  const lineLike = series.every((s) => s.display !== 'bars');
  const endLabels: EndLabel[] = [];
  let endWidth = 0;
  if (lineLike && series.length <= 4 && showYLabels) {
    const labelPx = 0.875 * rem;
    const maxText = Math.min(9 * rem, width * 0.22);
    for (const [i, s] of series.entries()) {
      const p = latestPoint(s.points);
      const top = latestPlotted(times, plotted[i]!);
      if (!p || !top) continue;
      const raw = series.length === 1 ? format(p[1]) : s.label;
      const text = truncate(raw, maxText, labelPx, 500);
      if (!text) continue;
      endLabels.push({ key: s.key, text, y: y(top[1]) });
      endWidth = Math.max(endWidth, textWidth(text, labelPx, 500, true));
    }
    const sorted = [...endLabels].sort((a, b) => a.y - b.y);
    const collide = sorted.some((l, i) => i > 0 && l.y - sorted[i - 1]!.y < 1.15 * labelPx);
    const truncated = endLabels.some((l) => l.text.endsWith('…'));
    if (collide || (series.length > 1 && truncated && endLabels.length > 1)) endLabels.length = 0;
    const room = width - legendRight;
    if (room - left - endWidth - 1 * rem < 0.6 * room) endLabels.length = 0;
  }
  const endDots = lineLike && series.length <= 4;
  const right =
    width - legendRight - (endLabels.length ? endWidth + 0.875 * rem : endDots ? 0.375 * rem : 0);

  const tStart = range && range.to > range.from ? range.from : times[0]!;
  const tEnd = range && range.to > range.from ? range.to : times[times.length - 1]!;
  const pad = hasBars ? interval / 2 : 0;
  const d0 = tStart - pad;
  const d1 = Math.max(tEnd + pad, d0 + 1);
  const x = (t: number) => left + ((t - d0) / (d1 - d0)) * (right - left);
  const maxTimeTicks = Math.max(3, Math.min(8, Math.floor((right - left) / (8 * rem))));
  const ticks = showX ? timeTicks(tStart, tEnd, right - left, 6.5 * rem, maxTimeTicks) : [];

  return {
    series,
    times,
    values,
    plotted,
    floors,
    interval,
    plot: { left, right, top, bottom },
    x,
    y,
    tickLabels,
    showYLabels,
    timeTicks: ticks,
    showX,
    legend,
    endLabels,
    endDots,
  };
}

function markerColor(theme: Theme, marker: Marker): string {
  return marker.level === 'neutral' ? 'var(--ink-3)' : statusColor(theme, marker.level).fill;
}

/** A halo in the wall color behind marker text, so a data line passing behind it stays readable. */
const HALO = {
  paintOrder: 'stroke',
  stroke: 'var(--wall)',
  strokeWidth: 4,
  strokeLinejoin: 'round',
} as const;

/** The latest drawn point of each line or area, in pixels. */
function latestPixels(m: ChartModel): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  m.series.forEach((s, i) => {
    if (s.display === 'bars') return;
    const p = latestPlotted(m.times, m.plotted[i]!);
    if (p) out.push({ x: m.x(p[0]), y: m.y(p[1]) });
  });
  return out;
}

/**
 * Threshold markers: the lines go under the data and the labels over it. A
 * label sits above its line, or below it when the latest data point would
 * sit under the label.
 */
function Markers({
  markers,
  m,
  theme,
  rem,
  part,
}: {
  markers: Marker[];
  m: ChartModel;
  theme: Theme;
  rem: number;
  part: 'lines' | 'labels';
}) {
  const { left, right, top, bottom } = m.plot;
  const [d0, d1] = m.y.domain;
  const lo = Math.min(d0, d1);
  const hi = Math.max(d0, d1);
  const fontPx = 0.75 * rem;
  const latest = part === 'labels' ? latestPixels(m) : [];
  const hits = (x0: number, x1: number, y0: number, y1: number) =>
    latest.some((p) => p.x >= x0 - 4 && p.x <= x1 + 4 && p.y >= y0 - 4 && p.y <= y1 + 4);
  return (
    <g>
      {markers.map((marker, i) => {
        const color = markerColor(theme, marker);
        const textColor =
          marker.level === 'neutral' ? 'var(--ink-2)' : `var(--${marker.level}-text)`;
        const textStyle = {
          fill: textColor,
          fontSize: 'var(--fs-micro)',
          fontWeight: 500,
          ...HALO,
        };
        if (marker.to !== undefined) {
          const a = Math.max(lo, Math.min(marker.value, marker.to));
          const b = Math.min(hi, Math.max(marker.value, marker.to));
          if (a >= b) return null;
          const y0 = m.y(b);
          const y1 = m.y(a);
          if (part === 'lines') {
            return (
              <rect
                key={i}
                x={left}
                width={right - left}
                y={y0}
                height={y1 - y0}
                fill={color}
                fillOpacity={0.1}
              />
            );
          }
          return marker.label ? (
            <text
              key={i}
              x={right - 0.25 * rem}
              y={y0 + 0.25 * rem}
              textAnchor="end"
              dominantBaseline="hanging"
              style={textStyle}
            >
              {marker.label}
            </text>
          ) : null;
        }
        if (marker.value < lo || marker.value > hi) return null;
        const y = Math.round(m.y(marker.value)) + 0.5;
        if (part === 'lines') {
          return (
            <line
              key={i}
              x1={left}
              x2={right}
              y1={y}
              y2={y}
              stroke={color}
              strokeWidth={1.5}
              strokeDasharray={marker.dashed ? '5 4' : undefined}
            />
          );
        }
        if (!marker.label) return null;
        const textRight = right - 0.25 * rem;
        const textLeft = textRight - textWidth(marker.label, fontPx, 500);
        const gap = 0.3 * rem;
        const roomAbove = y - top > 1.2 * rem;
        const roomBelow = bottom - y > 1.2 * rem;
        const blockedAbove = hits(textLeft, textRight, y - gap - fontPx, y);
        const blockedBelow = hits(textLeft, textRight, y, y + gap + fontPx);
        const above = roomAbove && (!blockedAbove || blockedBelow || !roomBelow);
        return (
          <text
            key={i}
            x={textRight}
            y={above ? y - gap : Math.min(bottom - 0.2 * rem, y + gap)}
            textAnchor="end"
            dominantBaseline={above ? 'auto' : 'hanging'}
            style={textStyle}
          >
            {marker.label}
          </text>
        );
      })}
    </g>
  );
}

function Marks({ m, colors, theme }: { m: ChartModel; colors: Map<string, string>; theme: Theme }) {
  const { series, times, values, x, y } = m;
  const slotPx = Math.abs(x(times[0]! + m.interval) - x(times[0]!));
  const barTimes = times.filter((_, k) =>
    series.some((s, i) => s.display === 'bars' && values[i]![k] !== null && values[i]![k] !== 0),
  );
  const barWidth = barWidthFor(barTimes.map(x), slotPx);
  const barRadius = barWidth >= 6 ? 4 : barWidth / 2;
  const baseY = y(Math.max(Math.min(0, Math.max(...y.domain)), Math.min(...y.domain)));

  const barIdx = series.map((s, i) => (s.display === 'bars' ? i : -1)).filter((i) => i >= 0);
  const stack = stackSeries(barIdx.map((i) => values[i]!));

  // Overflow-colored series go underneath the eight that keep their colors.
  const order = series
    .map((s, i) => i)
    .sort((a, b) => {
      const oa = isOverflow(theme, colors.get(series[a]!.key)!) ? 0 : 1;
      const ob = isOverflow(theme, colors.get(series[b]!.key)!) ? 0 : 1;
      return oa - ob || a - b;
    });

  return (
    <g>
      {stack.segments.map((seg) => {
        const s = series[barIdx[seg.series]!]!;
        const color = colors.get(s.key)!;
        const cx = x(times[seg.slot]!);
        const up = seg.y1 > seg.y0;
        let base = y(seg.y0);
        const end = y(seg.y1);
        // A 2px gap in the wall color between stacked segments.
        if (seg.y0 !== 0) base += up ? -2 : 2;
        if (up ? base - end < 0.75 : end - base < 0.75) return null;
        if (seg.y0 === 0) base = baseY;
        return (
          <path
            key={`${s.key}|${seg.slot}`}
            d={barPath(cx, base, end, barWidth, seg.outer ? barRadius : 0)}
            fill={color}
          />
        );
      })}
      {order.map((i) => {
        const s = series[i]!;
        if (s.display === 'bars') return null;
        const color = colors.get(s.key)!;
        const floor = m.floors[i];
        const pts = times.map((t, k) => [t, m.plotted[i]![k]!] as [number, number | null]);
        const defined = (p: [number, number | null]) => p[1] !== null && Number.isFinite(p[1]);
        const path = line<[number, number | null]>()
          .defined(defined)
          .x((p) => x(p[0]))
          .y((p) => y(p[1]!))
          .curve(curveMonotoneX)(pts);
        // A stacked band starts a 2px gap in the wall color above the line of the band below.
        const bottomOf = (k: number, top: number) => {
          const lo = floor?.[k];
          if (lo === null || lo === undefined) return baseY;
          if (lo === 0) return baseY;
          const edge = y(lo) + (top >= lo ? -STACK_GAP_PX : STACK_GAP_PX);
          return top >= lo ? Math.max(edge, y(top)) : Math.min(edge, y(top));
        };
        const fill =
          s.display === 'area'
            ? area<[number, number | null]>()
                .defined(defined)
                .x((p) => x(p[0]))
                .y0((p, k) => (floor ? bottomOf(k, p[1]!) : baseY))
                .y1((p) => y(p[1]!))
                .curve(curveMonotoneX)(pts)
            : null;
        // A lone point between gaps draws no line, so give it a dot.
        const lone = pts.filter(
          (p, k) =>
            defined(p) &&
            !(pts[k - 1] && defined(pts[k - 1]!)) &&
            !(pts[k + 1] && defined(pts[k + 1]!)),
        );
        return (
          <g key={s.key}>
            {fill && (
              <path d={fill} fill={color} fillOpacity={floor ? STACKED_AREA_OPACITY : 0.1} />
            )}
            <path
              d={path ?? ''}
              fill="none"
              stroke={color}
              strokeWidth={LINE_WIDTH[s.lineWidth] ?? 2}
              strokeDasharray={DASH[s.lineStyle]}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {lone.map((p) => (
              <circle key={p[0]} cx={x(p[0])} cy={y(p[1]!)} r={2} fill={color} />
            ))}
          </g>
        );
      })}
      {m.endDots &&
        series.map((s, i) => {
          const p = latestPlotted(times, m.plotted[i]!);
          if (!p) return null;
          return (
            <circle
              key={`dot|${s.key}`}
              className="chart__dot-ring"
              cx={x(p[0])}
              cy={y(p[1])}
              r={4}
              fill={colors.get(s.key)}
            />
          );
        })}
    </g>
  );
}

function Plot({
  m,
  widget,
  colors,
  theme,
  rem,
}: {
  m: ChartModel;
  widget: TimeseriesWidget;
  colors: Map<string, string>;
  theme: Theme;
  rem: number;
}) {
  const { left, right, bottom } = m.plot;
  const clipId = useMemo(() => `ts-clip-${Math.random().toString(36).slice(2)}`, []);
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect
            x={left - 6}
            y={m.plot.top - 6}
            width={right - left + 12}
            height={bottom - m.plot.top + 12}
          />
        </clipPath>
      </defs>
      <ValueAxis
        scale={m.y}
        labels={m.tickLabels}
        left={left}
        right={right}
        baseline={0}
        showLabels={m.showYLabels}
        rem={rem}
      />
      <Markers markers={widget.spec.markers} m={m} theme={theme} rem={rem} part="lines" />
      <g clipPath={`url(#${clipId})`}>
        <Marks m={m} colors={colors} theme={theme} />
      </g>
      <Markers markers={widget.spec.markers} m={m} theme={theme} rem={rem} part="labels" />
      {m.endLabels.map((l) => (
        <text
          key={l.key}
          className="chart__end-label"
          x={right + 0.625 * rem}
          y={l.y}
          dominantBaseline="central"
        >
          {l.text}
        </text>
      ))}
      {m.showX && (
        <TimeAxis
          ticks={m.timeTicks}
          x={m.x}
          y={bottom + 1.25 * rem}
          left={left}
          right={right}
          rem={rem}
        />
      )}
    </>
  );
}

/**
 * Lines, areas and bars over time, with bars of several series stacked. One
 * baseline, a few gridlines, value ticks on the left and time along the bottom.
 */
export function TimeseriesBody({
  widget,
  data,
  width,
  height,
  theme,
  range,
  onFill,
}: WidgetProps<'timeseries'>) {
  const rem = useRem();
  useFontsVersion();
  const layers = useCrossfade(data);
  const allSeries = useMemo(() => {
    const seen = new Map<string, Series>();
    for (const layer of layers)
      for (const s of drawable(layer.value)) if (!seen.has(s.key)) seen.set(s.key, s);
    // Current series first, so they claim slots in their own order.
    const current = drawable(data);
    return [...current, ...[...seen.values()].filter((s) => !current.some((c) => c.key === s.key))];
  }, [layers, data]);
  const colors = useSeriesColors(theme, allSeries);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);

  const models = layers.map((layer) => ({
    layer,
    model: buildModel(layer.value, widget, width, height, rem, colors, range),
  }));
  const current = models[models.length - 1]!.model;
  if (!current) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover({ x: e.clientX - box.left, y: e.clientY - box.top });
  };

  let hoverView = null;
  if (hover && hover.x >= current.plot.left - 8 && hover.x <= current.plot.right + 8) {
    const m = current;
    let best = 0;
    let bestDist = Infinity;
    m.times.forEach((t, i) => {
      const d = Math.abs(m.x(t) - hover.x);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    const t = m.times[best]!;
    const cx = Math.round(m.x(t)) + 0.5;
    const unit = m.series.find((s) => s.unit)?.unit;
    const rows = m.series
      .map((s, i) => ({ s, v: m.values[i]![best] ?? null }))
      .filter((r) => r.v !== null)
      .sort((a, b) => b.v! - a.v!)
      .map(({ s, v }) => ({
        key: s.key,
        color: colors.get(s.key),
        mark: (s.display === 'line' ? 'line' : 'square') as 'line' | 'square',
        label: s.label,
        value: valueText(v, s.unit ?? unit),
      }));
    hoverView = (
      <>
        <svg
          width={width}
          height={height}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <line className="chart__crosshair" x1={cx} x2={cx} y1={m.plot.top} y2={m.plot.bottom} />
          {m.series.map((s, i) => {
            const v = m.plotted[i]![best];
            if (v === null || v === undefined || s.display === 'bars') return null;
            return (
              <circle
                key={s.key}
                className="chart__dot-ring"
                cx={cx}
                cy={m.y(v)}
                r={4}
                fill={colors.get(s.key)}
              />
            );
          })}
        </svg>
        <Tooltip
          x={cx}
          y={hover.y}
          width={width}
          height={height}
          title={formatClock(t)}
          rows={rows}
        />
      </>
    );
  }

  return (
    <div
      className={onFill ? 'chart chart--on-fill' : 'chart'}
      style={{ width, height, overflow: 'visible' }}
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
    >
      {models.map(({ layer, model }) =>
        model ? (
          <svg
            key={layer.id}
            width={width}
            height={height}
            className={layer.phase === 'still' ? undefined : `chart__layer--${layer.phase}`}
            style={{ position: 'absolute', inset: 0 }}
            role="img"
            aria-label={widget.title ?? 'Timeseries chart'}
          >
            <Plot m={model} widget={widget} colors={colors} theme={theme} rem={rem} />
          </svg>
        ) : null,
      )}
      {current.legend && (
        <Legend
          entries={current.legend.entries}
          layout={current.legend.layout}
          x={current.legend.x}
          y={current.legend.y}
        />
      )}
      {hoverView}
    </div>
  );
}
