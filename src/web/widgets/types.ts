import type { ComponentType } from 'react';
import type { DataOf, TimeRange, Tone, WidgetOf, WidgetType } from '../../shared/model';
import type { Theme } from '../theme/colors';

/**
 * What a widget body receives. The board draws the title, the loading state
 * and the error state around it, so a body is only rendered once it has data
 * (or, for widgets that need none, straight away).
 */
export interface WidgetProps<T extends WidgetType> {
  widget: WidgetOf<T>;
  /** The latest good data. `undefined` only for widget types that need none. */
  data: DataOf<T>;
  /** The body box in CSS pixels. Lay out from these; do not measure the DOM. */
  width: number;
  height: number;
  theme: Theme;
  /** The window the data covers. */
  range?: TimeRange;
  /** True when the tile behind this body is filled with a state color. */
  onFill: boolean;
}

export interface WidgetEntry<T extends WidgetType> {
  Component: ComponentType<WidgetProps<T>>;
  /**
   * The state this widget's data puts the whole tile in. When it returns a
   * tone with `emphasis: 'fill'`, the board fills the tile with that color.
   */
  tone?: (widget: WidgetOf<T>, data: DataOf<T>) => Tone | undefined;
  /** True when the body draws its own heading and the board should draw no title. */
  untitled?: boolean;
}

export type WidgetRegistry = { [T in WidgetType]?: WidgetEntry<T> };

/** One entry of the development gallery (gallery.html). */
export interface GalleryItem<T extends WidgetType = WidgetType> {
  /** Shown above the tile: "timeseries, stacked bars, 6 series". */
  name: string;
  widget: WidgetOf<T>;
  data: DataOf<T>;
  /** Size in grid units of a 12-column wall. The gallery turns these into pixels. */
  cols: number;
  rows: number;
}
