/**
 * Shared chart primitives. Components take their size in pixels and lay out
 * from it; they measure text only to fit it.
 */
import './charts.css';

export {
  niceTicks,
  logTicks,
  valueScale,
  gridlineCount,
  type NiceTicks,
  type ValueScale,
} from './scale';
export {
  timeTicks,
  pickTimeStep,
  timeLabel,
  TIME_STEPS,
  type TimeTick,
  type TimeStep,
} from './timeAxis';
export { stackSeries, alignSeries, barPath, type StackSegment, type StackResult } from './stack';
export {
  assignSlots,
  assignSeriesColors,
  useSeriesColors,
  singleColor,
  isOverflow,
  type SlotMemory,
} from './seriesColors';
export { fitFigure, STRETCH_STEPS, type FitResult } from './fit';
export { fitColumn, flowLegend, legendPlacement, type LegendPlacement } from './legendLayout';
export {
  Legend,
  Swatch,
  layoutLegend,
  legendColumnWidth,
  moreText,
  type LegendEntry,
  type LegendLayout,
} from './Legend';
export { Tooltip, Empty, type TooltipRow } from './Tooltip';
export { FitText, layoutFitText, FIGURE_WEIGHT, type FitTextProps } from './FitText';
export {
  ValueAxis,
  TimeAxis,
  valueAxisWidth,
  valueTickLabel,
  tickBase,
  minusSign,
  valueText,
} from './axes';
export { useTween, useCrossfade, tweenAt, easeOut, dataDuration, type Layer } from './motion';
export {
  useRem,
  readRem,
  useFontsVersion,
  textWidth,
  truncate,
  inkBox,
  stretchWidthPerPx,
} from './measure';
export { inkOn, lift, luminance } from './ink';
export {
  ListModeContext,
  useListMode,
  fitRows,
  fitColumns,
  rowType,
  FLOOR_ROW_REM,
  FLOOR_TYPE_REM,
  type ListMode,
  type RowFit,
  type ColumnFit,
} from './rows';
