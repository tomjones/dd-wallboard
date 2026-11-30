import './other.css';
import type { WidgetRegistry } from '../types';
import { CheckBody, checkTone } from './Check';
import { GeomapBody } from './Geomap';
import { HostmapBody } from './Hostmap';
import { ImageBody } from './Image';
import { MonitorsBody } from './Monitors';
import { monitorsTone } from './monitorRules';
import { NoteBody } from './Note';
import { SloBody } from './Slo';
import { StreamBody } from './Stream';
import { TextBody } from './Text';
import { UnsupportedBody } from './Unsupported';

// note, text, image, stream, monitors, slo, check, hostmap, geomap, unsupported
export const otherWidgets: WidgetRegistry = {
  note: { Component: NoteBody, untitled: true },
  text: { Component: TextBody, untitled: true },
  image: { Component: ImageBody },
  stream: { Component: StreamBody },
  monitors: { Component: MonitorsBody, tone: monitorsTone },
  slo: { Component: SloBody },
  check: { Component: CheckBody, tone: checkTone },
  hostmap: { Component: HostmapBody },
  geomap: { Component: GeomapBody },
  unsupported: { Component: UnsupportedBody, untitled: true },
};
