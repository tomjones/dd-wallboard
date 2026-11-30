import { useEffect, useMemo, useState } from 'react';
import { formatValue } from '../../../shared/format';
import { rampColor } from '../../theme/colors';
import type { WidgetProps } from '../types';
import { countryName, normalizeAlpha2 } from './countries';
import { ScaleLegend, scaleMinText } from './ScaleLegend';
import { Empty, textWidth, useFontsReady, useRem } from './util';

type GeoModule = typeof import('./geoData');

let loading: Promise<GeoModule> | undefined;
function loadGeo(): Promise<GeoModule> {
  loading ??= import('./geoData');
  return loading;
}

/** The low end of the ramp is lifted so the smallest value still reads against the track. */
const FLOOR = 0.14;

/** Width over height of the Equal Earth world without Antarctica. */
const ASPECT = 2.15;

/** Ramp position for a value: square-root spread, since a few countries usually dominate. */
export function geoPosition(value: number, min: number, max: number, flip: boolean): number {
  const share = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 1;
  const t = FLOOR + (1 - FLOOR) * Math.sqrt(share);
  return flip ? 1 - t : t;
}

/**
 * A world choropleth: countries with data filled along the palette's ramp,
 * the rest in the track color, with a scale and the top three beside it.
 */
export function GeomapBody({ widget, data, width, height, theme }: WidgetProps<'geomap'>) {
  const rem = useRem();
  useFontsReady();
  const [geo, setGeo] = useState<GeoModule | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadGeo().then(
      (module) => live && setGeo(module),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);

  const { palette, flip, focus } = widget.spec;
  const regions = useMemo(() => {
    const byCode = new Map<string, number>();
    for (const region of data.regions) {
      if (!Number.isFinite(region.value)) continue;
      const code = normalizeAlpha2(region.code);
      byCode.set(code, (byCode.get(code) ?? 0) + region.value);
    }
    return byCode;
  }, [data.regions]);
  const values = [...regions.values()];
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const top = [...regions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const fillFor = (value: number) => rampColor(theme, palette, geoPosition(value, min, max, flip));

  // The scale and top three sit beside the map or below it, whichever leaves the larger map.
  const labelPx = 0.875 * rem;
  const microPx = 0.75 * rem;
  const valueText = (value: number) => formatValue(value, data.unit).text;
  const entryW = top.map(
    ([code, value]) =>
      // Swatch, two gaps and the value's margin, then the text.
      0.625 * rem +
      1.5 * rem +
      4 +
      textWidth(countryName(code), labelPx, 400) +
      textWidth(valueText(value), labelPx, 400),
  );
  const legendW =
    textWidth(scaleMinText(min, data.unit), microPx) +
    textWidth(valueText(max), microPx) +
    5 * rem +
    8 +
    rem;
  const panelW = Math.min(18 * rem, Math.max(legendW, ...entryW.map((w) => w + rem)));
  const gap = 1.5 * rem;
  const stripH = height >= 7 * rem ? 2 * rem : 0;
  const sideScale = Math.min((width - panelW - gap) / ASPECT, height);
  const belowScale = Math.min(width / ASPECT, height - stripH - 0.5 * rem);
  const side = panelW < width * 0.45 && sideScale >= belowScale;
  const mapW = side ? width - panelW - gap : width;
  const mapH = side ? height : height - stripH - (stripH ? 0.5 * rem : 0);
  // Countries beside the legend in the strip, as many as fit.
  let room = width - legendW - gap;
  const inlineCount = side
    ? 0
    : entryW.findIndex((w) => {
        room -= w + gap;
        return room < 0;
      });
  const stripTop = inlineCount === -1 ? top.length : inlineCount;

  const view = useMemo(
    () => (geo && mapW > 0 && mapH > 0 ? geo.worldShapes(mapW, mapH, focus) : undefined),
    [geo, mapW, mapH, focus],
  );

  if (regions.size === 0) {
    return (
      <div style={{ width, height, position: 'relative' }}>
        <Empty>No countries report in this window</Empty>
      </div>
    );
  }
  if (failed) {
    return (
      <div style={{ width, height, position: 'relative' }}>
        <Empty>The world map could not be loaded</Empty>
      </div>
    );
  }

  const legend = (
    <ScaleLegend
      min={min}
      max={max}
      unit={data.unit}
      palette={palette}
      flip={flip}
      theme={theme}
      position={(share) => FLOOR + (1 - FLOOR) * share}
    />
  );
  const topList = (count: number) => (
    <ol className="ow-geo__top">
      {top.slice(0, count).map(([code, value]) => (
        <li key={code} className="ow-geo__country">
          <span className="ow-swatch" style={{ background: fillFor(value) }} />
          <span className="ow-geo__name">{countryName(code)}</span>
          <span className="ow-geo__value tabular">{valueText(value)}</span>
        </li>
      ))}
    </ol>
  );

  const map = view ? (
    <svg
      width={view.box[2]}
      height={view.box[3]}
      viewBox={view.box.join(' ')}
      className="ow-geo__map"
      role="img"
      aria-label="World map"
    >
      {view.shapes.map((shape) => {
        const value = shape.code !== undefined ? regions.get(shape.code) : undefined;
        return (
          <path
            key={shape.key}
            d={shape.d}
            className="ow-geo__shape"
            style={{ fill: value === undefined ? 'var(--track)' : fillFor(value) }}
          >
            <title>{value === undefined ? shape.name : `${shape.name}: ${valueText(value)}`}</title>
          </path>
        );
      })}
    </svg>
  ) : null;

  if (side) {
    return (
      <div className="ow-geo ow-geo--side" style={{ width, height, columnGap: gap }}>
        <div className="ow-geo__area" style={{ width: mapW, height: mapH }}>
          {map}
        </div>
        <div className="ow-geo__panel" style={{ width: panelW }}>
          {topList(3)}
          {legend}
        </div>
      </div>
    );
  }
  return (
    <div className="ow-geo" style={{ width, height }}>
      <div className="ow-geo__stack">
        {map}
        {stripH > 0 && view && (
          <div
            className="ow-geo__strip"
            style={{
              height: stripH,
              width: Math.max(
                view.box[2],
                Math.min(
                  width,
                  legendW + entryW.slice(0, stripTop).reduce((a, w) => a + w + gap, 0),
                ),
              ),
            }}
          >
            {legend}
            {stripTop > 0 && topList(stripTop)}
          </div>
        )}
      </div>
    </div>
  );
}
