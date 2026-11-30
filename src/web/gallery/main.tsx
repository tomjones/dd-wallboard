/**
 * Development gallery: every widget body at a few sizes, with fixture data.
 *
 *   gallery.html?theme=light        light theme
 *   gallery.html?only=timeseries    one widget type
 *   gallery.html?set=charts         one fixture file (charts | other)
 *   gallery.html?set=demo&board=demo-platform&timeframe=1h
 *                                   a demo board's widgets with data from /api
 *                                   (needs the API: npm run dev -- --demo)
 *
 * Every tile is drawn in the wall's own widget frame (src/web/board/Frame.tsx).
 */
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '../styles/base.css';
import { registry } from '../widgets/registry';
import { chartFixtures } from '../widgets/charts/fixtures';
import { otherFixtures } from '../widgets/other/fixtures';
import type { GalleryItem } from '../widgets/types';
import { WidgetFrame } from '../board/Frame';
import type { Theme } from '../theme/colors';
import type { Board, BoardWidget, DataLine, TimeRange, WidgetResult } from '../../shared/model';

const params = new URLSearchParams(location.search);
const theme: Theme = params.get('theme') === 'light' ? 'light' : 'dark';
const only = params.get('only');
const set = params.get('set');
document.documentElement.dataset.theme = theme;
document.body.style.overflow = 'auto';

const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
const GAP = 1.75 * rem;
const MARGIN = 2.25 * rem;
const COL = (window.innerWidth - 2 * MARGIN - 11 * GAP) / 12;
const ROW = 5.25 * rem;

function Tile({ item, range }: { item: GalleryItem; range?: TimeRange }) {
  const width = item.cols * COL + (item.cols - 1) * GAP;
  const height = item.rows * ROW + (item.rows - 1) * GAP;
  const known = !!registry[item.widget.type];
  return (
    <figure style={{ margin: 0, width }}>
      <figcaption
        style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-micro)', marginBottom: '0.5rem' }}
      >
        {item.name} ({item.cols}×{item.rows})
        {!known && `, no component registered for ${item.widget.type}`}
      </figcaption>
      <div style={{ width, height }}>
        {item.widget.type !== 'group' && (
          <WidgetFrame
            widget={item.widget}
            state={item.data === undefined ? undefined : { data: item.data as never, range }}
            width={width}
            height={height}
            rem={rem}
            theme={theme}
          />
        )}
      </div>
    </figure>
  );
}

/** Widgets of a board, groups flattened, with sizes on a 12-column wall. */
function boardItems(board: Board): BoardWidget[] {
  const out: BoardWidget[] = [];
  const walk = (list: BoardWidget[]) => {
    for (const w of list) {
      if (w.type === 'group') walk(w.children);
      else out.push(w);
    }
  };
  walk(board.widgets);
  return out;
}

function cellsOf(widget: BoardWidget, board: Board): { cols: number; rows: number } {
  if (board.layout === 'ordered') return { cols: widget.rect.w, rows: widget.rect.h };
  // Free layouts: scale the board's width onto 12 columns, keeping the aspect ratio.
  const unit = board.columns / 12;
  return {
    cols: Math.max(1, Math.round(widget.rect.w / unit)),
    rows: Math.max(1, Math.round((widget.rect.h / unit) * (COL / ROW))),
  };
}

function DemoGallery() {
  const boardId = params.get('board') ?? 'demo-storefront';
  const timeframe = params.get('timeframe') ?? '1h';
  const [state, setState] = useState<{
    board?: Board;
    results: Record<string, WidgetResult>;
    error?: string;
  }>({ results: {} });

  useEffect(() => {
    const json = { 'Content-Type': 'application/json' };
    (async () => {
      const session = await fetch('/api/session').then((r) => r.json());
      if (!session.demo) await fetch('/api/session/demo', { method: 'POST', headers: json });
      const res = await fetch(`/api/dashboards/${encodeURIComponent(boardId)}`);
      if (!res.ok) throw new Error((await res.json()).error?.message ?? res.statusText);
      const board = (await res.json()) as Board;
      setState({ board, results: {} });
      const ids = boardItems(board)
        .filter((w) => w.needsData)
        .map((w) => w.id);
      const data = await fetch('/api/data', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ dashboardId: boardId, timeframe, variables: {}, widgetIds: ids }),
      });
      const results: Record<string, WidgetResult> = {};
      for (const line of (await data.text()).split('\n').filter(Boolean)) {
        const parsed = JSON.parse(line) as DataLine;
        results[parsed.widgetId] = parsed.result;
      }
      setState({ board, results });
    })().catch((error: unknown) =>
      setState({ results: {}, error: error instanceof Error ? error.message : String(error) }),
    );
  }, [boardId, timeframe]);

  if (state.error) return <p style={{ color: 'var(--ink-2)', padding: MARGIN }}>{state.error}</p>;
  if (!state.board) return null;
  const board = state.board;
  return (
    <main
      style={{
        padding: MARGIN,
        display: 'flex',
        flexWrap: 'wrap',
        gap: `${2.5 * rem}px ${GAP}px`,
        alignItems: 'flex-start',
      }}
    >
      {boardItems(board).map((widget) => {
        const result = state.results[widget.id];
        if (widget.needsData && !result) return null;
        if (result && !result.ok) {
          return (
            <figure key={widget.id} style={{ margin: 0, color: 'var(--ink-3)' }}>
              {widget.id}: {result.error.message}
            </figure>
          );
        }
        const item: GalleryItem = {
          name: `${widget.id}, ${widget.type}`,
          widget,
          data: (result?.ok ? result.data : undefined) as never,
          ...cellsOf(widget, board),
        };
        return <Tile key={widget.id} item={item} range={result?.ok ? result.range : undefined} />;
      })}
    </main>
  );
}

function Gallery() {
  const all = [
    ...(set === 'other' ? [] : chartFixtures),
    ...(set === 'charts' ? [] : otherFixtures),
  ].filter((item) => !only || item.widget.type === only);
  return (
    <main
      style={{
        padding: MARGIN,
        display: 'flex',
        flexWrap: 'wrap',
        gap: `${2.5 * rem}px ${GAP}px`,
        alignItems: 'flex-start',
      }}
    >
      {all.length === 0 && <p style={{ color: 'var(--ink-2)' }}>No fixtures match.</p>}
      {all.map((item, index) => (
        <Tile key={index} item={item} />
      ))}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(set === 'demo' ? <DemoGallery /> : <Gallery />);
