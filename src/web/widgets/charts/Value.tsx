import { area, curveMonotoneX, line } from 'd3-shape';
import type { CSSProperties } from 'react';
import { formatValue } from '../../../shared/format';
import type { Tone, ValueData, ValueWidget } from '../../../shared/model';
import {
  barPath,
  FIGURE_WEIGHT,
  inkBox,
  stretchWidthPerPx,
  useFontsVersion,
  useRem,
  useTween,
} from '../../charts';
import { useSharedFigureSize } from '../../charts/harmony';
import { fitValue, type ValueFitInput } from '../../charts/valueFit';
import type { WidgetProps } from '../types';

interface FigureProps {
  /** The figure the fit is made for. */
  text: string;
  /** Shown instead of `text` while a number tweens. */
  display: string;
  unit: string;
  unitFirst: boolean;
  width: number;
  height: number;
  align: 'left' | 'center' | 'right';
  maxSize: number;
  minUnitPx: number;
  unitStyle: CSSProperties;
}

/**
 * The figure and its unit, fitted by `fitValue`: the figure keeps its natural
 * width while the unit gives way, and figures in neighboring tiles of the same
 * size share one size.
 */
function Figure(props: FigureProps) {
  useFontsVersion();
  const { text, unit, unitFirst, width, height, align } = props;
  const own = inkBox(text, FIGURE_WEIGHT);
  const digits = inkBox('0123456789', FIGURE_WEIGHT);
  const unitBox = unit ? inkBox(unit, 500) : { ascent: 0, descent: 0 };
  const input: ValueFitInput = {
    text,
    unit,
    unitFirst,
    width,
    height,
    maxSize: props.maxSize,
    minUnitPx: props.minUnitPx,
    figureWidth: (stretch) => stretchWidthPerPx(text, FIGURE_WEIGHT, stretch),
    unitWidth: unit ? stretchWidthPerPx(unit, 500, 100) : 0,
    ascent: Math.max(own.ascent, digits.ascent),
    descent: own.descent,
    unitAscent: unitBox.ascent,
    unitDescent: unitBox.descent,
  };
  const natural = fitValue(input);
  const shared = useSharedFigureSize(natural.size);
  const fit = shared < natural.size - 0.5 ? fitValue({ ...input, maxSize: shared }) : natural;
  if (width <= 0 || height <= 0 || fit.size <= 0) return null;

  const x = align === 'left' ? 0 : align === 'right' ? width : width / 2;
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
  const top = Math.max(0, (height - fit.inkHeight) / 2);
  const figureStyle: CSSProperties = {
    fontSize: fit.size,
    fontStretch: `${fit.stretch}%`,
    fontWeight: 'var(--fw-figure)',
    fill: 'currentColor',
  };
  const unitCss: CSSProperties = {
    fontSize: fit.unitSize,
    fontStretch: '100%',
    fontWeight: 500,
    ...props.unitStyle,
  };
  const label = unit ? (unitFirst ? unit + text : `${text} ${unit}`) : text;
  return (
    <svg width={width} height={height} role="img" aria-label={label}>
      {fit.stacked ? (
        <>
          <text x={x} y={top + fit.baseline} textAnchor={anchor} style={figureStyle}>
            {props.display}
          </text>
          <text x={x} y={top + fit.unitBaseline} textAnchor={anchor} style={unitCss}>
            {unit}
          </text>
        </>
      ) : (
        <text x={x} y={top + fit.baseline} textAnchor={anchor} style={figureStyle}>
          {unit && unitFirst && <tspan style={unitCss}>{unit}</tspan>}
          <tspan dx={unit && unitFirst ? fit.gap : undefined}>{props.display}</tspan>
          {unit && !unitFirst && (
            <tspan dx={fit.gap} style={unitCss}>
              {unit}
            </tspan>
          )}
        </text>
      )}
    </svg>
  );
}

/** The board fills the tile with the value's state. */
export function valueTone(_widget: ValueWidget, data: ValueData): Tone | undefined {
  return data.tone;
}

interface TrendProps {
  points: [number, number | null][];
  kind: 'line' | 'area' | 'bars';
  width: number;
  height: number;
  onFill: boolean;
}

/** The trend along the bottom of a value tile: no axis, in quiet ink. */
function Trend({ points, kind, width, height, onFill }: TrendProps) {
  const defined = points.filter(
    (p): p is [number, number] => p[1] !== null && Number.isFinite(p[1]),
  );
  if (defined.length < 2 || width <= 0 || height <= 0) return null;
  const t0 = points[0]![0];
  const t1 = points[points.length - 1]![0];
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, v] of defined) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (kind === 'bars') {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  if (hi === lo) {
    hi += 1;
    lo -= kind === 'bars' ? 0 : 1;
  }
  const pad = kind === 'bars' ? 0 : 2;
  const x = (t: number) => (t1 === t0 ? width / 2 : ((t - t0) / (t1 - t0)) * width);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - 2 * pad);
  const stroke = onFill ? 'currentColor' : 'var(--ink-3)';
  const style: CSSProperties = onFill ? { opacity: 0.55 } : { opacity: 0.9 };
  if (kind === 'bars') {
    const slot = width / points.length;
    const w = Math.max(1, Math.min(10, slot * 0.55));
    const base = y(0);
    return (
      <svg width={width} height={height} style={style} aria-hidden="true">
        {points.map(([t, v], i) =>
          v === null || v === 0 ? null : (
            <path
              key={i}
              d={barPath(slot * i + slot / 2, base, y(v), w, Math.min(2, w / 2))}
              fill={stroke}
              fillOpacity={0.6}
            />
          ),
        )}
      </svg>
    );
  }
  const shape = line<[number, number | null]>()
    .defined((p) => p[1] !== null)
    .x((p) => x(p[0]))
    .y((p) => y(p[1]!))
    .curve(curveMonotoneX);
  const fill = area<[number, number | null]>()
    .defined((p) => p[1] !== null)
    .x((p) => x(p[0]))
    .y0(height)
    .y1((p) => y(p[1]!))
    .curve(curveMonotoneX);
  return (
    <svg width={width} height={height} style={style} aria-hidden="true">
      {kind === 'area' && <path d={fill(points) ?? ''} fill={stroke} fillOpacity={0.14} />}
      <path
        d={shape(points) ?? ''}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * A single value: the figure is the hero, sized to the tile, with its unit
 * smaller beside it (or under it, when the unit is long and the tile tall)
 * and an optional quiet trend along the bottom.
 */
export function ValueBody({ widget, data, width, height, onFill }: WidgetProps<'value'>) {
  const rem = useRem();
  const shown = useTween(data.value);
  const spec = widget.spec;
  const options = {
    precision: spec.precision,
    autoscale: spec.autoscale,
    customUnit: spec.customUnit,
  };
  const target = formatValue(data.value, data.unit, options);
  const now = formatValue(shown, data.unit, options);
  // A true minus sign: the hyphen is too short beside figures this size.
  const minus = (t: string) => t.replace(/^-/, '\u2212');
  const text = data.text ?? minus(target.number);
  const unit = data.text ? '' : target.unit;
  const display = data.text ?? minus(now.unit === target.unit ? now.number : target.number);

  const trendPoints = data.trend ?? [];
  const hasTrend =
    spec.trend !== 'none' &&
    trendPoints.filter((p) => p[1] !== null).length >= 2 &&
    height >= 4.5 * rem;
  const trendHeight = hasTrend ? Math.min(5 * rem, Math.max(1.25 * rem, height * 0.24)) : 0;
  const trendGap = hasTrend ? Math.min(0.75 * rem, height * 0.06) : 0;
  const figureHeight = Math.max(0, height - trendHeight - trendGap);
  // Keep a little air above and below the inked figure.
  const inset = Math.min(0.375 * rem, figureHeight * 0.06);

  const tone = data.tone;
  const figureColor = onFill
    ? 'currentColor'
    : tone?.emphasis === 'text'
      ? `var(--${tone.level}-text)`
      : 'var(--ink)';
  const unitStyle: CSSProperties = onFill
    ? { fill: 'currentColor', fillOpacity: 0.78 }
    : { fill: 'var(--ink-2)' };

  return (
    <div
      className={onFill ? 'chart chart--on-fill' : 'chart'}
      style={{ width, height, color: figureColor }}
    >
      <div style={{ position: 'absolute', left: 0, top: inset }}>
        <Figure
          text={text}
          display={display}
          unit={unit}
          unitFirst={!!target.unitFirst}
          width={width}
          height={Math.max(0, figureHeight - 2 * inset)}
          align={spec.align}
          // A cap keeps a large tile on a sparse page from outshouting the rest of the wall.
          maxSize={10 * rem}
          minUnitPx={Math.min(0.875 * rem, figureHeight * 0.4)}
          unitStyle={unitStyle}
        />
      </div>
      {hasTrend && (
        <div style={{ position: 'absolute', left: 0, bottom: 0 }}>
          <Trend
            points={trendPoints}
            kind={spec.trend as 'line' | 'area' | 'bars'}
            width={width}
            height={trendHeight}
            onFill={onFill}
          />
        </div>
      )}
    </div>
  );
}
