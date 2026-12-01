import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Board, BoardTab, Session, ThemeSetting, TimeframeId } from '../../shared/model';
import {
  DEFAULT_TIMEFRAME,
  presetFor,
  resolveTimeframe,
  TIMEFRAMES,
} from '../../shared/timeframes';
import type { Theme } from '../theme/colors';
import { ApiFailure, describeFailure, getBoard } from '../lib/api';
import {
  DENSITY_SCALE,
  MIN_REM,
  ONE_PAGE_MIN_REM,
  remFor,
  uiRemFor,
  useBurnInShift,
  useFullScreen,
  useKeepAwake,
  useViewport,
} from '../lib/device';
import {
  DEFAULT_ROTATE,
  formatRoute,
  type BoardParams,
  type Density,
  type Fit,
  type Lists,
  type RotateSeconds,
} from '../lib/route';
import { forgetShown, loadBoardPrefs, rememberShown, saveBoardPrefs } from '../lib/storage';
import { nextTheme } from '../lib/theme';
import { FigureSizes } from '../charts/harmony';
import { ListModeContext } from '../charts/rows';
import { Controls, KeyList } from './Controls';
import { GroupHeading, WidgetFrame } from './Frame';
import { layoutBoard, metricsFor, onePagePerTab, onePageScale, type Page } from './layout';
import { useBoardData, type WidgetState } from './useBoardData';
import { usePaging } from './usePaging';

export interface WallProps {
  id: string;
  params: BoardParams;
  session: Session;
  theme: Theme;
  themeSetting: ThemeSetting;
  onTheme(setting: ThemeSetting): void;
  onBack(): void;
}

/** Loads the board, then hands it to the wall. */
export function Wall(props: WallProps) {
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState<{ message: string; missing: boolean }>();

  useEffect(() => {
    const controller = new AbortController();
    setBoard(undefined);
    setError(undefined);
    getBoard(props.id, controller.signal)
      .then((b) => {
        setBoard(b);
        rememberShown(b.id);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        const missing = e instanceof ApiFailure && e.status === 404;
        if (missing) forgetShown(props.id);
        setError({ message: describeFailure(e), missing });
      });
    return () => controller.abort();
  }, [props.id]);

  useKeepAwake(!!board);

  useEffect(() => {
    if (!board && !error) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !board) props.onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [board, error, props]);

  if (error) {
    return (
      <main className="wb-message">
        <h1>{error.missing ? 'This dashboard is gone' : 'The dashboard did not open'}</h1>
        <p>{error.message}</p>
        <button type="button" className="app-btn app-btn--primary" onClick={props.onBack}>
          Choose a dashboard
        </button>
      </main>
    );
  }
  if (!board) {
    return (
      <main className="wb-message wb-message--quiet" aria-busy="true">
        <p className="wb-message__wait">Opening the dashboard</p>
      </main>
    );
  }
  return <WallBoard {...props} board={board} />;
}

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/** Shows the controls on any pointer, key or touch, and hides them after a few idle seconds. */
function useAwake(holdRef: React.RefObject<boolean>): boolean {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let timer = 0;
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      const sleep = () => {
        if (holdRef.current) timer = window.setTimeout(sleep, 3000);
        else setAwake(false);
      };
      timer = window.setTimeout(sleep, 3000);
    };
    const events = ['pointermove', 'pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, wake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, wake);
    };
  }, [holdRef]);
  return awake;
}

/** The tab shown: an index into `board.tabs`, or every tab in turn. */
export type TabChoice = number | 'all';

/** Reads a tab from the address or saved settings: a name (any case), a 1-based position, or "all". */
export function parseTab(raw: string | undefined, tabs: BoardTab[]): TabChoice | undefined {
  const text = raw?.trim();
  if (!text || tabs.length === 0) return undefined;
  if (text.toLowerCase() === 'all') return 'all';
  const byName = tabs.findIndex((t) => t.name.trim().toLowerCase() === text.toLowerCase());
  if (byName >= 0) return byName;
  if (/^\d+$/.test(text)) {
    const index = Number(text) - 1;
    if (index >= 0 && index < tabs.length) return index;
  }
  return undefined;
}

/**
 * The timeframe a board opens on: the address, then what was chosen for this
 * board before, then a startup option, then the dashboard's own default. A
 * default as long as a preset selects that preset.
 */
export function initialTimeframe(
  chosen: TimeframeId | undefined,
  boardDefault: Board['defaultTimeframe'],
): TimeframeId {
  const id = chosen ?? (boardDefault ? 'default' : DEFAULT_TIMEFRAME);
  if (id !== 'default') return id;
  return boardDefault ? (presetFor(boardDefault) ?? 'default') : DEFAULT_TIMEFRAME;
}

function sameValues(a: string[] | undefined, b: string[]): boolean {
  if (!a) return false;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function WallBoard({
  board,
  params,
  session,
  theme,
  themeSetting,
  onTheme,
  onBack,
}: WallProps & { board: Board }) {
  // Settings: the URL wins, then what was chosen for this board before, then startup options.
  const saved = useMemo(() => loadBoardPrefs(board.id), [board.id]);
  const [timeframe, setTimeframeState] = useState<TimeframeId>(() =>
    initialTimeframe(
      params.timeframe ?? saved.timeframe ?? session.launch?.timeframe,
      board.defaultTimeframe,
    ),
  );
  // Whether the person picked this timeframe; until then the board follows its own default.
  const [timeframeChosen, setTimeframeChosen] = useState(
    params.timeframe !== undefined || saved.timeframe !== undefined,
  );
  const setTimeframe = useCallback((id: TimeframeId) => {
    setTimeframeState(id);
    setTimeframeChosen(true);
  }, []);
  const tabs = useMemo(() => board.tabs ?? [], [board.tabs]);
  const [tab, setTab] = useState<TabChoice>(
    () => parseTab(params.tab, tabs) ?? parseTab(saved.tab, tabs) ?? 0,
  );
  const tabParam = tabs.length === 0 ? undefined : tab === 'all' ? 'all' : tabs[tab]?.name;
  const [values, setValues] = useState<Record<string, string[]>>(() => {
    const out: Record<string, string[]> = {};
    for (const v of board.templateVariables) {
      const chosen = params.variables[v.name] ?? saved.variables?.[v.name];
      if (chosen && chosen.length > 0) out[v.name] = chosen;
    }
    return out;
  });
  const [rotate, setRotate] = useState<RotateSeconds>(
    params.rotate ?? saved.rotate ?? DEFAULT_ROTATE,
  );
  const [density, setDensity] = useState<Density>(params.density ?? saved.density ?? 'comfortable');
  const [fit, setFit] = useState<Fit>(params.fit ?? saved.fit ?? 'auto');
  const [lists, setLists] = useState<Lists>(params.lists ?? saved.lists ?? 'all');

  // Remember the choices, and keep the address in step so a reload or a copied link shows the same wall.
  useEffect(() => {
    saveBoardPrefs(board.id, {
      timeframe: timeframeChosen ? timeframe : undefined,
      tab: tabParam,
      variables: values,
      rotate,
      density,
      fit,
      lists,
    });
    const url = formatRoute({
      name: 'board',
      id: board.id,
      params: {
        ...params,
        timeframe: timeframeChosen ? timeframe : undefined,
        tab: tab === 0 ? undefined : tabParam,
        rotate: rotate === DEFAULT_ROTATE ? undefined : rotate,
        density: density === 'comfortable' ? undefined : density,
        fit: fit === 'auto' ? undefined : fit,
        lists: lists === 'all' ? undefined : lists,
        variables: values,
        page: undefined,
      },
    });
    if (location.hash !== url) history.replaceState(history.state, '', url);
  }, [
    board.id,
    timeframe,
    timeframeChosen,
    tab,
    tabParam,
    values,
    rotate,
    density,
    fit,
    lists,
    params,
  ]);

  const viewport = useViewport();
  // The wall's sizes for a rem scale: the margin, the header band, and the room left for a page.
  const frameAt = useCallback(
    (scale: number) => {
      const rem = remFor(viewport.height, scale, fit === 'one' ? ONE_PAGE_MIN_REM : MIN_REM);
      const margin = 2.25 * rem;
      const headerHeight = 2.5 * rem;
      const headerGap = 1.5 * rem;
      return {
        rem,
        margin,
        headerHeight,
        headerGap,
        metrics: metricsFor(rem, density),
        area: {
          width: Math.max(0, viewport.width - 2 * margin),
          height: Math.max(0, viewport.height - 2 * margin - headerHeight - headerGap),
        },
      };
    },
    [viewport.width, viewport.height, density, fit],
  );
  // Density scales the rem. A grid dashboard held to one page shrinks the rem
  // further, until each tab that is showing fits.
  const scale = useMemo(() => {
    const most = DENSITY_SCALE[density];
    if (fit !== 'one' || board.layout === 'free' || viewport.height <= 0) return most;
    const least = (ONE_PAGE_MIN_REM * 67.5) / viewport.height;
    const only = tabs.length > 0 && tab !== 'all' ? tab : undefined;
    return onePageScale(most, least, (s) => {
      const at = frameAt(s);
      return onePagePerTab(layoutBoard(board, at.area, at.metrics), only);
    });
  }, [board, density, fit, tab, tabs.length, viewport.height, frameAt]);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--density', String(scale));
    if (fit === 'one') root.style.setProperty('--rem-min', `${ONE_PAGE_MIN_REM}px`);
    window.dispatchEvent(new Event('resize'));
    return () => {
      root.style.removeProperty('--density');
      root.style.removeProperty('--rem-min');
      window.dispatchEvent(new Event('resize'));
    };
  }, [scale, fit]);

  const { rem, margin, headerHeight, headerGap, metrics, area } = useMemo(
    () => frameAt(scale),
    [frameAt, scale],
  );
  const layout = useMemo(() => layoutBoard(board, area, metrics, fit), [board, area, metrics, fit]);
  // A tabbed board shows one tab's pages, or every tab's in turn.
  const pages = useMemo(
    () =>
      tabs.length === 0 || tab === 'all'
        ? layout.pages
        : layout.pages.filter((page) => page.tab === tab),
    [layout.pages, tabs.length, tab],
  );

  const paging = usePaging(pages.length, rotate * 1000, (params.page ?? 1) - 1);
  const current = pages[paging.page];
  const nextPage = pages.length > 1 ? pages[(paging.page + 1) % pages.length] : undefined;

  // A new tab starts on its first page.
  const shownTab = useRef(tab);
  useEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    paging.go(0);
  }, [tab, paging]);

  /** Moves to the next (1) or previous (-1) tab. With every tab shown, jumps to that tab's first page. */
  const stepTab = (step: 1 | -1) => {
    if (tabs.length < 2) return;
    if (tab !== 'all') {
      setTab((tab + step + tabs.length) % tabs.length);
      return;
    }
    const at = current?.tab ?? 0;
    for (let k = 1; k <= tabs.length; k++) {
      const target = (at + step * k + tabs.length * k) % tabs.length;
      const index = pages.findIndex((page) => page.tab === target);
      if (index >= 0) {
        paging.go(index);
        return;
      }
    }
  };

  const activeIds = useMemo(() => {
    const ids = [...(current?.dataIds ?? [])];
    if (paging.nearTurn && nextPage) ids.push(...nextPage.dataIds);
    return ids;
  }, [current, nextPage, paging.nearTurn]);

  const { widgets, problem } = useBoardData({
    dashboardId: board.id,
    timeframe,
    variables: values,
    activeIds,
  });

  // The page that is leaving, kept for the length of the crossfade.
  const pageKey = `${tab}|${paging.page}`;
  const [leaving, setLeaving] = useState<{ page: Page; key: string }>();
  const lastPage = useRef<{ page: Page | undefined; key: string }>({ page: current, key: pageKey });
  useEffect(() => {
    const last = lastPage.current;
    lastPage.current = { page: current, key: pageKey };
    if (last.key === pageKey || !last.page) return;
    setLeaving({ page: last.page, key: last.key });
    const duration =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t-page')) || 0;
    const timer = window.setTimeout(() => setLeaving(undefined), duration + 50);
    return () => window.clearTimeout(timer);
  }, [pageKey, current]);

  const figureSizes = useMemo(() => new FigureSizes(), []);
  const holdRef = useRef(false);
  const awake = useAwake(holdRef);
  const [showKeys, setShowKeys] = useState(false);
  const fullScreen = useFullScreen();
  const shift = useBurnInShift(true);
  const clock = useClock();

  const changeTheme = onTheme;
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  keyHandler.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    const inMenu = !!target?.closest('[role="menu"], [role="radiogroup"]');
    const key = event.key;
    if (key === '?') {
      setShowKeys((v) => !v);
    } else if (key === 'Escape') {
      if (showKeys) setShowKeys(false);
      else onBack();
    } else if (key === 'f' || key === 'F') {
      fullScreen.toggle();
    } else if (key === 't' || key === 'T') {
      changeTheme(nextTheme(themeSetting));
    } else if (key === 'p' || key === 'P') {
      setFit(fit === 'one' ? 'auto' : 'one');
    } else if (/^[1-8]$/.test(key)) {
      setTimeframe(TIMEFRAMES[Number(key) - 1]!.id);
    } else if (key === 'ArrowRight' && !inMenu) {
      paging.next();
    } else if (key === 'ArrowLeft' && !inMenu) {
      paging.prev();
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && !inMenu && tabs.length > 1) {
      stepTab(key === 'ArrowDown' ? 1 : -1);
    } else if (key === ' ' && !target?.closest('button')) {
      if (rotate) paging.setPaused(!paging.paused);
    } else {
      return;
    }
    event.preventDefault();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const tf = resolveTimeframe(timeframe, board.defaultTimeframe);
  const tabName =
    tabs.length > 0 && current?.tab !== undefined ? tabs[current.tab]?.name : undefined;
  const emptyText =
    tabs.length > 0 && tab !== 'all' && layout.pages.length > 0
      ? 'This tab has no widgets to show.'
      : 'This dashboard has no widgets to show.';
  // A free board often sets its own title in large type; the header then leaves it out.
  const titleOnBoard =
    board.layout === 'free' &&
    board.widgets.some(
      (w) =>
        (w.type === 'text' && w.spec.text.trim() === board.title.trim()) ||
        (w.type === 'note' && w.spec.markdown.replace(/^#+\s*/, '').trim() === board.title.trim()),
    );
  const changedVariables = board.templateVariables
    .map((v) => ({ v, chosen: values[v.name] }))
    .filter(({ v, chosen }) => chosen && !sameValues(chosen, v.defaults));

  // The controls keep their own size whatever the wall's rem is.
  const uiRem = uiRemFor(viewport.height);
  const uiZoom = rem > 0 ? uiRem / rem : 1;
  const style = {
    '--wb-margin': `${margin}px`,
    '--wb-header': `${headerHeight}px`,
    '--wb-header-gap': `${headerGap}px`,
    '--wb-dwell': `${rotate}s`,
    '--ui-zoom': uiZoom,
    '--ui-bottom': `${1.5 * uiRem}px`,
    transform: `translate(${shift[0]}px, ${shift[1]}px)`,
  } as CSSProperties;

  const renderPage = (page: Page, key: string, role: 'in' | 'out') => (
    <div
      key={`${key}-${role}`}
      className={`wb-page wb-page--${role}`}
      data-direction={paging.direction}
      aria-hidden={role === 'out' || undefined}
      style={{ height: page.height }}
    >
      {page.frames.map((frame) => (
        <div
          key={frame.key}
          className={frame.kind === 'heading' ? 'wb-slot wb-slot--heading' : 'wb-slot'}
          style={{ left: frame.x, top: frame.y, width: frame.w, height: frame.h }}
        >
          {frame.kind === 'heading' ? (
            <GroupHeading frame={frame} />
          ) : (
            <WidgetFrame
              widget={frame.widget}
              state={widgets[frame.widget.id] as WidgetState | undefined}
              width={frame.w}
              height={frame.h}
              rem={rem}
              theme={theme}
              figureStore={frame.widget.type === 'value' ? figureSizes : undefined}
              figureGroup={
                frame.widget.type === 'value'
                  ? `${key}|${Math.round(frame.y)}|${Math.round(frame.w)}x${Math.round(frame.h)}`
                  : undefined
              }
            />
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="wb-wall" data-awake={awake || undefined} style={style}>
      <header className="wb-header">
        <div className="wb-header__lead">
          <h1 className={titleOnBoard ? 'wb-header__title wb-hidden' : 'wb-header__title'}>
            {board.title}
          </h1>
          {tabName && <p className="wb-header__tab">{tabName}</p>}
        </div>
        <div className="wb-header__meta">
          {problem && <span className="wb-header__problem">{problem}</span>}
          {changedVariables.map(({ v, chosen }) => (
            <span key={v.name} className="wb-header__var">
              {v.name} {chosen!.includes('*') ? 'all' : chosen!.join(', ')}
            </span>
          ))}
          <span>{tf.label}</span>
          <time className="tabular" dateTime={clock.toISOString()}>
            {clock.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </time>
        </div>
      </header>

      <main className="wb-stage" aria-label={board.title}>
        <ListModeContext.Provider value={lists}>
          {pages.length === 0 && <p className="wb-empty">{emptyText}</p>}
          {leaving && leaving.key !== pageKey ? renderPage(leaving.page, leaving.key, 'out') : null}
          {current && renderPage(current, pageKey, 'in')}
        </ListModeContext.Provider>
      </main>

      {pages.length > 1 && (
        <div
          className="wb-progress"
          role="progressbar"
          aria-label="Page"
          aria-valuemin={1}
          aria-valuemax={pages.length}
          aria-valuenow={paging.page + 1}
          data-paused={paging.paused || undefined}
          data-off={rotate === 0 || undefined}
        >
          {pages.map((_, index) => (
            <span
              key={index}
              className="wb-progress__seg"
              data-state={index < paging.page ? 'done' : index === paging.page ? 'now' : undefined}
            >
              {index === paging.page && <span key={paging.turn} className="wb-progress__fill" />}
            </span>
          ))}
        </div>
      )}

      <Controls
        visible={awake || showKeys}
        timeframe={timeframe}
        onTimeframe={setTimeframe}
        boardDefault={board.defaultTimeframe}
        tabs={tabs}
        tab={tab}
        onTab={setTab}
        theme={themeSetting}
        onTheme={changeTheme}
        variables={board.templateVariables}
        values={values}
        onVariable={(name, next) => setValues((prev) => ({ ...prev, [name]: next }))}
        page={paging.page}
        pageCount={pages.length}
        paused={paging.paused}
        onPause={() => paging.setPaused(!paging.paused)}
        onPrev={paging.prev}
        onNext={paging.next}
        rotate={rotate}
        onRotate={(seconds) => {
          setRotate(seconds);
          paging.setPaused(false);
        }}
        density={density}
        onDensity={setDensity}
        fit={fit}
        onFit={setFit}
        lists={lists}
        onLists={setLists}
        fullScreen={fullScreen}
        onBack={onBack}
        onKeys={() => setShowKeys(true)}
        onHold={(hold) => {
          holdRef.current = hold;
        }}
        zoom={uiZoom}
        room={Math.max(0, viewport.width - 3 * uiRem)}
      />
      {showKeys && <KeyList tabs={tabs.length > 1} onClose={() => setShowKeys(false)} />}
    </div>
  );
}
