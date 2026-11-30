import '../../charts/charts.css';
import './charts.css';
import type { WidgetRegistry } from '../types';
import { ChangeBody } from './Change';
import { DistributionBody } from './Distribution';
import { HeatmapBody } from './Heatmap';
import { PieBody } from './Pie';
import { TableBody } from './Table';
import { TimeseriesBody } from './Timeseries';
import { ToplistBody } from './Toplist';
import { TreemapBody } from './Treemap';
import { ValueBody, valueTone } from './Value';

// timeseries, heatmap, distribution, value, toplist, table, change, pie, treemap
export const chartWidgets: WidgetRegistry = {
  timeseries: { Component: TimeseriesBody },
  heatmap: { Component: HeatmapBody },
  distribution: { Component: DistributionBody },
  value: { Component: ValueBody, tone: valueTone },
  toplist: { Component: ToplistBody },
  table: { Component: TableBody },
  change: { Component: ChangeBody },
  pie: { Component: PieBody },
  treemap: { Component: TreemapBody },
};
