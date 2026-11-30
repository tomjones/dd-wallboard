import type { Tone } from '../../shared/model';
import type { RawConditionalFormat } from './raw';

const PALETTE_TONES: Record<string, Tone> = {
  white_on_red: { level: 'critical', emphasis: 'fill' },
  white_on_yellow: { level: 'warning', emphasis: 'fill' },
  white_on_green: { level: 'good', emphasis: 'fill' },
  white_on_gray: { level: 'neutral', emphasis: 'fill' },
  black_on_light_red: { level: 'critical', emphasis: 'fill' },
  black_on_light_yellow: { level: 'warning', emphasis: 'fill' },
  black_on_light_green: { level: 'good', emphasis: 'fill' },
  red_on_white: { level: 'critical', emphasis: 'text' },
  yellow_on_white: { level: 'warning', emphasis: 'text' },
  green_on_white: { level: 'good', emphasis: 'text' },
  gray_on_white: { level: 'neutral', emphasis: 'text' },
  red: { level: 'critical', emphasis: 'text' },
  yellow: { level: 'warning', emphasis: 'text' },
  green: { level: 'good', emphasis: 'text' },
  blue: { level: 'info', emphasis: 'text' },
};

function compare(value: number, comparator: string | undefined, threshold: number): boolean {
  switch (comparator) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
    case '=':
    case '==':
      return value === threshold;
    case '!=':
      return value !== threshold;
    default:
      return false;
  }
}

export interface ToneResult {
  tone?: Tone;
  /** Text a custom_text format supplies in place of the figure. */
  text?: string;
}

/** The tone of the first conditional format that matches, as Datadog applies them. */
export function toneFor(
  value: number | null | undefined,
  formats: RawConditionalFormat[] | undefined,
): ToneResult {
  if (value === null || value === undefined || !Number.isFinite(value) || !formats?.length) {
    return {};
  }
  for (const format of formats) {
    if (typeof format.value !== 'number') continue;
    if (!compare(value, format.comparator, format.value)) continue;
    const palette = (format.palette ?? '').toLowerCase();
    // Datadog's custom_text and custom_bg palettes carry an author's hex color and
    // no meaning, and the wall never paints text in a data color. A replacement
    // string, when a definition carries one, still shows.
    const replacement = typeof format.custom_text === 'string' ? format.custom_text.trim() : '';
    if (palette.startsWith('custom_')) return replacement ? { text: replacement } : {};
    const tone = PALETTE_TONES[palette];
    return tone ? { tone: { ...tone } } : {};
  }
  return {};
}
