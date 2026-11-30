/**
 * World outlines for the geomap. This module is only loaded through a
 * dynamic import, so the atlas and d3-geo stay out of the main bundle.
 */
import { geoEqualEarth, geoPath } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import atlas from 'world-atlas/countries-110m.json';
import { ATLAS_NAME, alpha2ToNumeric, normalizeAlpha2, numericToAlpha2 } from './countries';

type Country = Feature<Geometry, { name: string }>;

const ANTARCTICA = '010';

const topology = atlas as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const all = feature(topology, topology.objects.countries) as FeatureCollection<
  Geometry,
  { name: string }
>;
const countries: Country[] = all.features.filter((country) => country.id !== ANTARCTICA);

/** The atlas feature for an alpha-2 code, if the atlas draws that country. */
function findCountry(code: string): Country | undefined {
  const alpha2 = normalizeAlpha2(code);
  const numeric = alpha2ToNumeric(alpha2);
  if (numeric) {
    const byId = countries.find((country) => country.id === numeric);
    if (byId) return byId;
  }
  const name = ATLAS_NAME[alpha2];
  return name ? countries.find((country) => country.properties.name === name) : undefined;
}

export interface CountryShape {
  /** The atlas id, or the name for countries without one. */
  key: string;
  /** ISO alpha-2 when the table knows the country. */
  code?: string;
  name: string;
  d: string;
}

const codeByKey = new Map<string, string>();
for (const [alpha2, name] of Object.entries(ATLAS_NAME)) codeByKey.set(name, alpha2);

export interface WorldView {
  shapes: CountryShape[];
  /** The part of the box the drawing covers: x, y, width, height. */
  box: [number, number, number, number];
}

/**
 * Country outlines in an Equal Earth projection fitted to the box, without
 * Antarctica. A focus code other than "WORLD" fits the view to that country.
 */
export function worldShapes(width: number, height: number, focus?: string): WorldView {
  const target = focus && !/^world$/i.test(focus) ? findCountry(focus) : undefined;
  const fitTo: FeatureCollection = {
    type: 'FeatureCollection',
    features: target ? [target] : countries,
  };
  const pad = target ? Math.min(width, height) * 0.06 : 0;
  const projection = geoEqualEarth().fitExtent(
    [
      [pad, pad],
      [width - pad, height - pad],
    ],
    fitTo,
  );
  const path = geoPath(projection);
  // A world view is cropped to the land it draws; a focused view keeps its neighbors.
  const [[x0, y0], [x1, y1]] = target
    ? [
        [0, 0],
        [width, height],
      ]
    : path.bounds(fitTo);
  const shapes = countries.map((country) => {
    const key = country.id !== undefined ? String(country.id) : country.properties.name;
    const code =
      country.id !== undefined ? numericToAlpha2(String(country.id)) : codeByKey.get(key);
    return {
      key,
      ...(code ? { code } : {}),
      name: country.properties.name,
      d: path(country) ?? '',
    };
  });
  return { shapes, box: [x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)] };
}
