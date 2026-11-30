import type { AxisSpec, Hue, Marker, Palette, Swatch, ToneLevel } from '../../shared/model';
import { isObject, num, str } from './raw';

const PALETTES: Record<string, Palette> = {
  dog_classic: 'categorical',
  datadog16: 'categorical',
  classic: 'categorical',
  dog_classic_area: 'categorical',
  cool: 'cool',
  warm: 'warm',
  purple: 'purple',
  purples: 'purple',
  orange: 'orange',
  oranges: 'orange',
  gray: 'gray',
  grey: 'gray',
  grays: 'gray',
  green: 'green',
  greens: 'green',
  blue: 'blue',
  blues: 'blue',
  hostmap_blues: 'blue',
  red: 'red',
  reds: 'red',
  semantic: 'semantic',
  green_to_orange: 'warm',
  yellow_to_green: 'green',
  yellow_to_red: 'warm',
  ylorrd: 'warm',
  ylgnbu: 'cool',
  bluered: 'semantic',
};

/** Maps a Datadog palette name to our palette intent. Unknown names fall back. */
export function palette(name: unknown, fallback: Palette = 'categorical'): Palette {
  const key = str(name)?.toLowerCase();
  if (!key) return fallback;
  return PALETTES[key] ?? fallback;
}

const HUES: Record<string, Hue> = {
  blue: 'blue',
  purple: 'purple',
  pink: 'pink',
  orange: 'orange',
  yellow: 'yellow',
  green: 'green',
  red: 'red',
  gray: 'gray',
  grey: 'gray',
};

/** Maps a Datadog background_color to a swatch. White, transparent and none give none. */
export function swatch(color: unknown): Swatch | undefined {
  const name = str(color)?.toLowerCase();
  if (!name) return undefined;
  const vivid = name.startsWith('vivid_');
  const hue = HUES[vivid ? name.slice('vivid_'.length) : name];
  return hue ? { hue, vivid } : undefined;
}

/** Datadog marker display types: "error dashed", "warning solid", "ok bold", "info". */
function markerLevel(displayType: string): ToneLevel {
  if (/\berror\b/.test(displayType)) return 'critical';
  if (/\bwarning\b/.test(displayType)) return 'warning';
  if (/\bok\b/.test(displayType)) return 'good';
  if (/\binfo\b/.test(displayType)) return 'info';
  return 'neutral';
}

const NUMBER = '(-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)';

/** Parses a marker value: "y = 500", "100 < y < 200", "y > 90", "0 <= y". */
export function parseMarkerValue(value: string): { value: number; to?: number } | undefined {
  const text = value.replace(/,/g, '').trim();
  let match = new RegExp(`^y\\s*=\\s*${NUMBER}$`, 'i').exec(text);
  if (match) return { value: Number(match[1]) };
  match = new RegExp(`^${NUMBER}\\s*<=?\\s*y\\s*<=?\\s*${NUMBER}$`, 'i').exec(text);
  if (match) {
    const a = Number(match[1]);
    const b = Number(match[2]);
    return { value: Math.min(a, b), to: Math.max(a, b) };
  }
  match = new RegExp(`^y\\s*[<>]=?\\s*${NUMBER}$`, 'i').exec(text);
  if (match) return { value: Number(match[1]) };
  match = new RegExp(`^${NUMBER}\\s*[<>]=?\\s*y$`, 'i').exec(text);
  if (match) return { value: Number(match[1]) };
  match = new RegExp(`^${NUMBER}$`).exec(text);
  if (match) return { value: Number(match[1]) };
  return undefined;
}

export function markers(raw: unknown): Marker[] {
  if (!Array.isArray(raw)) return [];
  const out: Marker[] = [];
  for (const item of raw) {
    if (!isObject(item)) continue;
    const parsed = parseMarkerValue(str(item.value) ?? String(item.value ?? ''));
    if (!parsed) continue;
    const displayType = (str(item.display_type) ?? '').toLowerCase();
    const label = str(item.label)?.trim();
    out.push({
      ...parsed,
      ...(label ? { label } : {}),
      level: markerLevel(displayType),
      dashed: /dashed|dotted/.test(displayType),
    });
  }
  return out;
}

export function axis(raw: unknown): AxisSpec {
  const yaxis = isObject(raw) ? raw : {};
  const scale = str(yaxis.scale);
  const label = str(yaxis.label)?.trim();
  const min = num(yaxis.min);
  const max = num(yaxis.max);
  return {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    scale: scale === 'log' || scale === 'sqrt' || scale === 'pow' ? scale : 'linear',
    includeZero: yaxis.include_zero === undefined ? true : yaxis.include_zero !== false,
    ...(label ? { label } : {}),
  };
}

/** Datadog font sizes in px to a relative size, where 14 or 16 is about 1. */
export function relativeSize(fontSize: unknown): number {
  const px = num(fontSize);
  if (px === undefined) return 1;
  if (px >= 13 && px <= 16) return 1;
  return Math.round((px / 15) * 100) / 100;
}

export function align(value: unknown, fallback: 'left' | 'center' | 'right' = 'left') {
  return value === 'left' || value === 'center' || value === 'right' ? value : fallback;
}

export function valign(value: unknown): 'top' | 'center' | 'bottom' {
  return value === 'center' || value === 'bottom' ? value : 'top';
}

/** Abbreviations Datadog attributes use, spelled out for a label. */
const WORDS: Record<string, string> = {
  usr: 'user',
  evt: 'event',
  msg: 'message',
  db: 'database',
  env: 'environment',
  id: 'ID',
  ip: 'IP',
  url: 'URL',
  http: 'HTTP',
  ms: 'ms',
  api: 'API',
  arn: 'ARN',
  aws: 'AWS',
  cpu: 'CPU',
  dns: 'DNS',
  iso: 'ISO',
  sku: 'SKU',
};

const GENERIC_SEGMENTS = new Set(['name', 'id', 'value', 'type', 'code', 'kind', 'key']);

/**
 * A readable label for a facet or column: "@http.status_code" is "Status code",
 * "@usr.name" is "User name", "service" is "Service", and a camel-cased
 * attribute such as "@detail.bucketName" is "Bucket name".
 */
export function fieldLabel(field: string): string {
  const parts = field
    .replace(/^@/, '')
    .split('.')
    .filter((part) => part !== '');
  if (parts.length === 0) return field;
  let chosen = parts.slice(-1);
  if (parts.length > 1 && GENERIC_SEGMENTS.has(chosen[0]!.toLowerCase())) chosen = parts.slice(-2);
  const words = chosen
    .join(' ')
    .replace(/[_-]+/g, ' ')
    // camelCase and PascalCase split into words: "recipientAccountId" -> "recipient Account Id".
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .filter(Boolean)
    .map((word, index) => {
      const known = WORDS[word.toLowerCase()];
      if (known) return known;
      // A capitalised word inside a label reads in sentence case; acronyms stay.
      return index > 0 && /^[A-Z][a-z]+$/.test(word) ? word.toLowerCase() : word;
    })
    .join(' ');
  if (!words) return field;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
