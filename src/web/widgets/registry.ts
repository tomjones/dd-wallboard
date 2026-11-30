import { chartWidgets } from './charts';
import { otherWidgets } from './other';
import type { WidgetRegistry } from './types';

/** Every widget body the wall can draw, by normalized widget type. */
export const registry: WidgetRegistry = { ...chartWidgets, ...otherWidgets };
