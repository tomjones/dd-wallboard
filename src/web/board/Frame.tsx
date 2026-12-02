import { memo, useMemo, type ComponentType } from 'react';
import { stretchWidthPerPx, textWidth, useFontsVersion } from '../charts';
import { FigureSlotContext, type FigureSizes } from '../charts/harmony';
import type { BoardWidget, GroupWidget, WidgetType } from '../../shared/model';
import type { Theme } from '../theme/colors';
import { registry } from '../widgets/registry';
import { SectionHeading } from '../widgets/SectionHeading';
import type { WidgetEntry, WidgetProps } from '../widgets/types';
import type { HeadingFrame } from './layout';
import type { WidgetState } from './useBoardData';

/** The title line: 1rem type on a 1.25 line, and the 0.5rem under it (base.css). */
export const TITLE_REM = 1.75;
/** A filled value tile shorter than this many rem sets its title and figure on one line. */
export const INLINE_BELOW_REM = 5.5;
/** The padding of a state-filled tile, which a short or narrow tile reduces. */
const FILL_PAD_REM = { x: 1, y: 0.75 };

type Widget = Exclude<BoardWidget, GroupWidget>;

/** Widths tried for a title that overflows its line, widest first, before it is cut. */
export const TITLE_STRETCHES = [100, 94, 88, 82, 75] as const;
/** IBM Plex Sans weight of a widget title (`--fw-medium`). */
const TITLE_WEIGHT = 500;

/**
 * The font-stretch that fits a title in `room` pixels at `sizePx`: the widest
 * step that fits, or the narrowest, after which the line ends in an ellipsis.
 */
export function titleStretch(title: string, room: number, sizePx: number): number {
  for (const stretch of TITLE_STRETCHES) {
    if (stretchWidthPerPx(title, TITLE_WEIGHT, stretch) * sizePx <= room) return stretch;
  }
  return TITLE_STRETCHES[TITLE_STRETCHES.length - 1]!;
}

/** Which still placeholder a widget shows before its first data. */
function placeholderKind(type: WidgetType): 'figure' | 'list' | 'chart' {
  switch (type) {
    case 'value':
    case 'check':
      return 'figure';
    case 'toplist':
    case 'table':
    case 'change':
    case 'stream':
    case 'monitors':
    case 'slo':
      return 'list';
    default:
      return 'chart';
  }
}

export interface WidgetFrameProps {
  widget: Widget;
  state: WidgetState | undefined;
  width: number;
  height: number;
  rem: number;
  theme: Theme;
  /** Where value figures compare sizes with their neighbors (the wall's store), and this tile's group. */
  figureStore?: FigureSizes;
  figureGroup?: string;
}

/**
 * One widget on the wall: its title (with a pinned timeframe as a quiet
 * suffix), then its body from the registry at an exact pixel size. Before the
 * first data it holds a faint still shape; a failure with no data says so in
 * one quiet sentence.
 */
export const WidgetFrame = memo(function WidgetFrame({
  widget,
  state,
  width,
  height,
  rem,
  theme,
  figureStore,
  figureGroup,
}: WidgetFrameProps) {
  const entry = registry[widget.type] as WidgetEntry<WidgetType> | undefined;
  const data = state?.data;
  const ready = !widget.needsData || data !== undefined;
  const tone = ready && data !== undefined ? entry?.tone?.(widget, data as never) : undefined;
  const fill = tone?.emphasis === 'fill' ? tone.level : undefined;
  const titled = !!widget.title && !(ready && entry?.untitled);
  const padX = fill ? Math.min(FILL_PAD_REM.x * rem, Math.max(0.5 * rem, width * 0.05)) : 0;
  const padY = fill ? Math.min(FILL_PAD_REM.y * rem, Math.max(0.25 * rem, height * 0.07)) : 0;
  const stale = ready && widget.needsData && !!state?.error;
  // A short filled value tile puts its title and figure on one line, so the
  // figure can use the whole height.
  const inline =
    !!fill &&
    widget.type === 'value' &&
    titled &&
    height < INLINE_BELOW_REM * rem &&
    width >= 8 * rem;
  const inlineGap = 0.75 * rem;
  const titleRoom = inline
    ? Math.min(
        stretchWidthPerPx(widget.title!, TITLE_WEIGHT, 100) * rem + 1,
        0.5 * (width - 2 * padX - inlineGap),
      )
    : 0;
  const bodyWidth = Math.max(
    0,
    Math.floor(width - 2 * padX - (inline ? titleRoom + inlineGap : 0)),
  );
  const bodyHeight = Math.max(
    0,
    Math.floor(height - 2 * padY - (titled && !inline ? TITLE_REM * rem : 0)),
  );
  const shown = useMemo(
    () =>
      inline && widget.type === 'value'
        ? ({ ...widget, spec: { ...widget.spec, align: 'right' } } as Widget)
        : widget,
    [inline, widget],
  );
  const slot = useMemo(
    () =>
      figureStore && figureGroup ? { store: figureStore, group: figureGroup, id: widget.id } : null,
    [figureStore, figureGroup, widget.id],
  );
  const fonts = useFontsVersion();
  // A long title narrows before it is cut. Measured once per title and width.
  const stretch = useMemo(() => {
    if (!titled || !widget.title) return 100;
    const gap = 0.5 * rem;
    let room = inline ? titleRoom : width - 2 * padX;
    if (widget.pinnedTimeframe) room -= gap + textWidth(widget.pinnedTimeframe, rem, 400);
    if (stale) room -= gap + 0.5 * rem;
    return titleStretch(widget.title, room - 1, rem);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    titled,
    widget.title,
    widget.pinnedTimeframe,
    width,
    padX,
    rem,
    stale,
    fonts,
    inline,
    titleRoom,
  ]);
  const Component = entry?.Component as ComponentType<WidgetProps<WidgetType>> | undefined;

  let body;
  if (ready && Component) {
    body = (
      <Component
        widget={shown}
        data={data as never}
        width={bodyWidth}
        height={bodyHeight}
        theme={theme}
        range={state?.range}
        onFill={!!fill}
      />
    );
  } else if (ready) {
    const Unsupported = registry.unsupported?.Component;
    body = Unsupported ? (
      <Unsupported
        widget={{
          ...widget,
          type: 'unsupported',
          title: undefined,
          spec: { reason: 'The wall cannot draw this kind of widget yet.' },
        }}
        data={undefined as never}
        width={bodyWidth}
        height={bodyHeight}
        theme={theme}
        onFill={false}
      />
    ) : null;
  } else if (state?.error) {
    body = <p className="widget__error">{state.error.message}</p>;
  } else {
    body = (
      <div
        className={`widget__placeholder widget__placeholder--${placeholderKind(widget.type)}`}
        aria-hidden="true"
      >
        <span />
        <span />
        <span />
      </div>
    );
  }

  return (
    <section
      className={inline ? 'widget widget--inline' : 'widget'}
      data-tone-fill={fill}
      style={fill ? { padding: `${padY}px ${padX}px` } : undefined}
      data-type={widget.type}
      aria-label={widget.title || undefined}
      aria-busy={!ready && !state?.error ? true : undefined}
    >
      {titled && (
        <h3 className="widget__title" style={inline ? { width: titleRoom } : undefined}>
          <span
            className="widget__name"
            style={stretch < 100 ? { fontStretch: `${stretch}%` } : undefined}
          >
            {widget.title}
          </span>
          {widget.pinnedTimeframe && (
            <span className="widget__pinned">{widget.pinnedTimeframe}</span>
          )}
          {stale && (
            <span
              className="widget__stale"
              title={`The last refresh failed: ${state?.error?.message ?? ''}`}
              aria-label="The last refresh failed; showing earlier data."
              role="img"
            />
          )}
        </h3>
      )}
      <div className="widget__body">
        <FigureSlotContext.Provider value={slot}>{body}</FigureSlotContext.Provider>
      </div>
    </section>
  );
});

/** A group's heading: a small swatch in the group's hue, the title, and a hairline rule. */
export function GroupHeading({ frame }: { frame: HeadingFrame }) {
  return (
    <SectionHeading
      title={frame.group.title ?? ''}
      hue={frame.group.spec.swatch?.hue ?? 'gray'}
      after={frame.continued ? <span className="wb-heading__more">continued</span> : undefined}
    />
  );
}
