import { useState } from 'react';
import { formatValue } from '../../../shared/format';
import {
  barPath,
  Empty,
  gridlineCount,
  niceTicks,
  singleColor,
  textWidth,
  Tooltip,
  useFontsVersion,
  useRem,
  ValueAxis,
  valueAxisWidth,
  valueScale,
} from '../../charts';
import type { WidgetProps } from '../types';

export interface Histogram {
  /** Bin edges: bin i covers [edges[i], edges[i + 1]). */
  edges: number[];
  counts: number[];
}

/** A histogram of `values` in about `bins` round-edged bins. */
export function histogram(values: number[], bins: number): Histogram {
  if (values.length === 0) return { edges: [0, 1], counts: [0] };
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.05 || 0.5;
    lo -= pad;
    hi += pad;
  }
  const nice = niceTicks(lo, hi, Math.max(2, bins + 1));
  const edges = nice.ticks;
  if (edges[edges.length - 1]! <= hi) edges.push(edges[edges.length - 1]! + nice.step);
  const counts = new Array<number>(edges.length - 1).fill(0);
  for (const v of values) {
    let i = Math.floor((v - edges[0]!) / nice.step);
    i = Math.max(0, Math.min(counts.length - 1, i));
    counts[i]! += 1;
  }
  return { edges, counts };
}

/** A histogram of every value in the window, with a value axis along the bottom. */
export function DistributionBody({
  widget,
  data,
  width,
  height,
  theme,
  onFill,
}: WidgetProps<'distribution'>) {
  const rem = useRem();
  useFontsVersion();
  const [hover, setHover] = useState<number | null>(null);
  const values: number[] = [];
  for (const s of data.series)
    for (const [, v] of s.points) if (v !== null && Number.isFinite(v)) values.push(v);
  if (values.length === 0 || width < 3 * rem || height < 2 * rem) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  const unit = data.series.find((s) => s.unit)?.unit;
  const showY = height >= 5.5 * rem && width >= 14 * rem;
  const showX = height >= 5 * rem;
  const top = showY ? 0.5 * rem : 0.25 * rem;
  const bottom = height - (showX ? 1.5 * rem : 0);

  const leftGuess = showY ? valueAxisWidth(['000'], rem) : 0;
  const bins = Math.max(4, Math.min(40, Math.floor((width - leftGuess) / (1.75 * rem))));
  const hist = histogram(values, bins);
  const maxCount = Math.max(...hist.counts);
  const y = valueScale(
    0,
    maxCount,
    { scale: 'linear', includeZero: true },
    bottom,
    top,
    gridlineCount(bottom - top, rem),
  );
  const labels = y.ticks.map((t) => (Number.isInteger(t) ? t.toLocaleString('en-US') : ''));
  const left = showY ? valueAxisWidth(labels, rem) : 0;
  const right = width;
  const e0 = hist.edges[0]!;
  const e1 = hist.edges[hist.edges.length - 1]!;
  const x = (v: number) => left + ((v - e0) / (e1 - e0)) * (right - left);
  const binPx = (right - left) / hist.counts.length;
  const barWidth = Math.max(1, Math.min(24, binPx - 2));
  const color = singleColor(theme, widget.spec.palette);

  // Value ticks along the bottom, thinned so labels never touch.
  const microPx = 0.75 * rem;
  const xTicks: { v: number; label: string; x: number }[] = [];
  let lastEnd = -Infinity;
  const every = Math.max(
    1,
    Math.ceil(hist.edges.length / Math.max(2, Math.floor((right - left) / (5 * rem)))),
  );
  hist.edges.forEach((v, i) => {
    if (i % every !== 0) return;
    const label = formatValue(v, unit).text;
    const w = textWidth(label, microPx, 400, true);
    let px = x(v) - w / 2;
    px = Math.max(left, Math.min(right - w, px));
    if (px < lastEnd + 0.75 * rem) return;
    lastEnd = px + w;
    xTicks.push({ v, label, x: px });
  });

  return (
    <div
      className={`chart${onFill ? ' chart--on-fill' : ''}`}
      style={{ width, height, overflow: 'visible' }}
    >
      <svg width={width} height={height} role="img" aria-label={widget.title ?? 'Distribution'}>
        <ValueAxis
          scale={y}
          labels={labels}
          left={left}
          right={right}
          baseline={0}
          showLabels={showY}
          rem={rem}
        />
        {hist.counts.map((n, i) => {
          if (n === 0) return null;
          const cx = x(hist.edges[i]!) + binPx / 2;
          return (
            <path
              key={i}
              d={barPath(cx, y(0), y(n), barWidth, barWidth >= 6 ? 4 : barWidth / 2)}
              fill={color}
              opacity={hover === null || hover === i ? 1 : 0.6}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          );
        })}
        {showX &&
          xTicks.map((t) => (
            <text key={t.v} className="chart__tick" x={t.x} y={bottom + 1.25 * rem}>
              {t.label}
            </text>
          ))}
      </svg>
      {hover !== null && (
        <Tooltip
          x={x(hist.edges[hover]!) + binPx / 2}
          y={y(hist.counts[hover]!)}
          width={width}
          height={height}
          rows={[
            {
              key: 'bin',
              label: `${formatValue(hist.edges[hover]!, unit).text} to ${formatValue(hist.edges[hover + 1]!, unit).text}`,
              value: hist.counts[hover]!.toLocaleString('en-US'),
            },
          ]}
        />
      )}
    </div>
  );
}
