import { hierarchy, treemap, treemapSquarify } from 'd3-hierarchy';
import { useState } from 'react';
import { formatValue } from '../../../shared/format';
import type { Palette } from '../../../shared/model';
import {
  Empty,
  inkOn,
  lift,
  textWidth,
  Tooltip,
  truncate,
  useFontsVersion,
  useRem,
} from '../../charts';
import { rampColor, SERIES_OVERFLOW } from '../../theme/colors';
import type { WidgetProps } from '../types';
import { shareText, slicesOf, type Slice } from './Pie';

interface Node {
  children?: Node[];
  slice?: Slice;
}

const ONE_HUE = new Set<Palette>(['blue', 'orange', 'green', 'purple', 'red', 'gray']);

/** The hue a treemap shades its cells in: the author's one-hue palette, or blue. */
export function treemapHue(palette: Palette): Palette {
  return ONE_HUE.has(palette) ? palette : 'blue';
}

/**
 * Where a cell sits on the ramp: 0.2 for the smallest share, 0.62 for the
 * largest cell. The ramp's far end is the palest step on the dark wall, and a
 * treemap is one large block, so it stops short of that end.
 */
export function treemapShade(value: number, max: number): number {
  return max > 0 ? 0.2 + 0.42 * Math.max(0, Math.min(1, value / max)) : 0.2;
}

/**
 * Squarified rectangles sized by value with 2px gaps, shaded along one hue by
 * value: a treemap shows magnitude, so a larger cell is a deeper color. Each
 * tile carries its label and value inside only where they fit, in ink chosen
 * by the cell's luminance.
 */
export function TreemapBody({
  widget,
  data,
  width,
  height,
  theme,
  onFill,
}: WidgetProps<'treemap'>) {
  const rem = useRem();
  useFontsVersion();
  const [hover, setHover] = useState<string | null>(null);
  const slices = slicesOf(data.rows, 40);
  const hue = treemapHue(widget.spec.palette);
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (slices.length === 0 || total <= 0 || width < 8 || height < 8) {
    return (
      <div className="chart" style={{ width, height }}>
        <Empty />
      </div>
    );
  }
  const max = Math.max(...slices.map((s) => s.value));
  const colorOf = (s: Slice) =>
    s.other ? SERIES_OVERFLOW[theme] : rampColor(theme, hue, treemapShade(s.value, max));

  const root = hierarchy<Node>({ children: slices.map((slice) => ({ slice })) })
    .sum((d) => d.slice?.value ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const leaves = treemap<Node>()
    .size([width, height])
    .tile(treemapSquarify.ratio(1.4))
    .paddingInner(2)
    .round(true)(root)
    .leaves();

  const labelPx = 0.875 * rem;
  const valuePx = 0.75 * rem;
  const pad = 0.5 * rem;
  const hovered = leaves.find((l) => l.data.slice?.key === hover);

  return (
    <div className={`chart${onFill ? ' chart--on-fill' : ''}`} style={{ width, height }}>
      <svg width={width} height={height} role="img" aria-label={widget.title ?? 'Treemap'}>
        {leaves.map((leaf) => {
          const s = leaf.data.slice!;
          const w = leaf.x1 - leaf.x0;
          const h = leaf.y1 - leaf.y0;
          if (w <= 0 || h <= 0) return null;
          const fill = colorOf(s);
          const ink = inkOn(fill);
          const value = formatValue(s.value, data.unit).text;
          const room = w - 2 * pad;
          const label =
            room > 2 * rem && h >= labelPx + 2 * pad ? truncate(s.label, room, labelPx, 500) : '';
          const showLabel = label === s.label || label.length >= 7;
          const showValue =
            showLabel &&
            h >= labelPx + valuePx + 2 * pad + 0.25 * rem &&
            textWidth(value, valuePx, 400, true) <= room;
          return (
            <g
              key={s.key}
              onPointerEnter={() => setHover(s.key)}
              onPointerLeave={() => setHover(null)}
            >
              <rect
                x={leaf.x0}
                y={leaf.y0}
                width={w}
                height={h}
                rx={Math.min(3, w / 2, h / 2)}
                fill={hover === s.key ? lift(fill, theme) : fill}
              />
              {showLabel && (
                <text
                  x={leaf.x0 + pad}
                  y={leaf.y0 + pad}
                  dominantBaseline="hanging"
                  style={{ fill: ink, fontSize: 'var(--fs-label)', fontWeight: 500 }}
                >
                  {label}
                </text>
              )}
              {showValue && (
                <text
                  x={leaf.x0 + pad}
                  y={leaf.y0 + pad + labelPx * 1.3}
                  dominantBaseline="hanging"
                  style={{
                    fill: ink,
                    fillOpacity: 0.82,
                    fontSize: 'var(--fs-micro)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {value}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hovered?.data.slice && (
        <Tooltip
          x={(hovered.x0 + hovered.x1) / 2}
          y={(hovered.y0 + hovered.y1) / 2}
          width={width}
          height={height}
          rows={[
            {
              key: hovered.data.slice.key,
              color: colorOf(hovered.data.slice),
              mark: 'square',
              label: hovered.data.slice.label,
              value: `${formatValue(hovered.data.slice.value, data.unit).text} · ${shareText(hovered.data.slice.value, total)}`,
            },
          ]}
        />
      )}
    </div>
  );
}
