import { useState, type PointerEvent } from 'react';
import { formatClock, formatValue } from '../../../shared/format';
import {
  alignSeries,
  Empty,
  gridlineCount,
  tickBase,
  TimeAxis,
  timeTicks,
  Tooltip,
  useFontsVersion,
  useRem,
  valueAxisWidth,
  valueScale,
  valueTickLabel,
  type ValueScale,
} from '../../charts';
import { rampColor } from '../../theme/colors';
import type { WidgetProps } from '../types';
import { drawable } from './Timeseries';

export interface HeatGrid {
  /** counts[column][bucket], bucket 0 at the bottom. */
  counts: number[][];
  max: number;
  /** Time at the start of each column. */
  columnTimes: number[];
}

/**
 * Buckets every value into a grid: columns of time, rows of value. `bucketOf`
 * maps a value to its row (or -1 when it falls outside).
 */
export function heatGrid(
  times: number[],
  values: (number | null)[][],
  columns: number,
  buckets: number,
  bucketOf: (v: number) => number,
): HeatGrid {
  const cols = Math.max(1, Math.min(columns, times.length));
  const counts = Array.from({ length: cols }, () => new Array<number>(buckets).fill(0));
  const columnTimes: number[] = [];
  for (let c = 0; c < cols; c += 1) columnTimes.push(times[Math.floor((c * times.length) / cols)]!);
  let max = 0;
  for (let i = 0; i < times.length; i += 1) {
    const c = Math.min(cols - 1, Math.floor((i * cols) / times.length));
    for (const row of values) {
      const v = row[i];
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      const b = bucketOf(v);
      if (b < 0 || b >= buckets) continue;
      const column = counts[c]!;
      const n = (column[b] ?? 0) + 1;
      column[b] = n;
      if (n > max) max = n;
    }
  }
  return { counts, max, columnTimes };
}

/**
 * A heatmap: time across, value buckets up, each cell colored by how many
 * series fell in it.
 */
export function HeatmapBody({
  widget,
  data,
  width,
  height,
  theme,
  range,
  onFill,
}: WidgetProps<'heatmap'>) {
  const rem = useRem();
  useFontsVersion();
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const series = drawable(data);
  if (series.length === 0 || width < 3 * rem || height < 2 * rem) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  const { times, values } = alignSeries(series);
  const unit = series.find((s) => s.unit)?.unit;
  let lo = Infinity;
  let hi = -Infinity;
  for (const row of values)
    for (const v of row) {
      if (v === null || !Number.isFinite(v)) continue;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }

  const showY = height >= 5.5 * rem && width >= 14 * rem;
  const showX = height >= 6.5 * rem && width >= 12 * rem;
  const top = showY ? 0.5 * rem : 0;
  const bottom = height - (showX ? 1.5 * rem : 0);
  const plotH = Math.max(1, bottom - top);
  const y: ValueScale = valueScale(
    lo,
    hi,
    widget.spec.yAxis,
    bottom,
    top,
    gridlineCount(plotH, rem),
    tickBase(unit, Math.max(Math.abs(lo), Math.abs(hi))),
  );
  const labels = y.ticks.map((t) => valueTickLabel(t, unit));
  const left = showY ? valueAxisWidth(labels, rem) : 0;
  const right = width;
  const plotW = Math.max(1, right - left);

  const bucketPx = Math.max(0.5 * rem, plotH / 28);
  const buckets = Math.max(3, Math.round(plotH / bucketPx));
  const cellH = plotH / buckets;
  const columns = Math.max(1, Math.min(times.length, Math.floor(plotW / Math.max(4, 0.375 * rem))));
  const cellW = plotW / columns;
  const grid = heatGrid(times, values, columns, buckets, (v) =>
    Math.floor((bottom - y(v)) / cellH - 1e-9),
  );
  const gap = cellW >= 5 && cellH >= 5 ? 1 : 0;

  const tStart = range?.from ?? times[0]!;
  const tEnd = range?.to ?? times[times.length - 1]!;
  const x = (t: number) => left + ((t - tStart) / Math.max(1, tEnd - tStart)) * plotW;
  const ticks = showX
    ? timeTicks(
        tStart,
        tEnd,
        plotW,
        6.5 * rem,
        Math.max(3, Math.min(8, Math.floor(plotW / (8 * rem)))),
      )
    : [];

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover({ x: e.clientX - box.left, y: e.clientY - box.top });
  };
  let tip = null;
  if (hover && hover.x >= left && hover.y >= top && hover.y <= bottom) {
    const c = Math.min(columns - 1, Math.floor((hover.x - left) / cellW));
    const b = Math.min(buckets - 1, Math.floor((bottom - hover.y) / cellH));
    const count = grid.counts[c]?.[b] ?? 0;
    const v0 = invert(y, bottom - b * cellH, top, bottom);
    const v1 = invert(y, bottom - (b + 1) * cellH, top, bottom);
    tip = (
      <Tooltip
        x={hover.x}
        y={hover.y}
        width={width}
        height={height}
        title={formatClock(grid.columnTimes[c]!)}
        rows={[
          {
            key: 'cell',
            label: `${formatValue(v0, unit).text} to ${formatValue(v1, unit).text}`,
            value: `${count} series`,
          },
        ]}
      />
    );
  }

  return (
    <div
      className={`chart${onFill ? ' chart--on-fill' : ''}`}
      style={{ width, height, overflow: 'visible' }}
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
    >
      <svg width={width} height={height} role="img" aria-label={widget.title ?? 'Heatmap'}>
        {grid.counts.map((col, c) =>
          col.map((n, b) =>
            n === 0 ? null : (
              <rect
                key={`${c}-${b}`}
                x={left + c * cellW}
                y={bottom - (b + 1) * cellH + gap}
                width={Math.max(0.5, cellW - gap)}
                height={Math.max(0.5, cellH - gap)}
                fill={rampColor(theme, widget.spec.palette, 0.12 + 0.88 * Math.sqrt(n / grid.max))}
              />
            ),
          ),
        )}
        {showY &&
          y.ticks.map((t, i) => (
            <text
              key={t}
              className="chart__tick"
              x={left - 0.5 * rem}
              y={y(t)}
              textAnchor="end"
              dominantBaseline="central"
            >
              {labels[i]}
            </text>
          ))}
        <line
          className="chart__baseline"
          x1={left}
          x2={right}
          y1={Math.round(bottom) + 0.5}
          y2={Math.round(bottom) + 0.5}
        />
        {showX && (
          <TimeAxis
            ticks={ticks}
            x={x}
            y={bottom + 1.25 * rem}
            left={left}
            right={right}
            rem={rem}
          />
        )}
      </svg>
      {tip}
    </div>
  );
}

/** The value at pixel `py` of a scale, by bisection (works for every scale kind). */
function invert(scale: ValueScale, py: number, top: number, bottom: number): number {
  let [a, b] = scale.domain;
  if (py >= bottom) return a;
  if (py <= top) return b;
  for (let i = 0; i < 40; i += 1) {
    const mid = (a + b) / 2;
    if (scale(mid) > py) a = mid;
    else b = mid;
  }
  return (a + b) / 2;
}
