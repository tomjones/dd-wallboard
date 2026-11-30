import type {
  BoardWidget,
  DashboardSummary,
  TemplateVariable,
  WidgetResult,
} from '../../shared/model';
import { isTimeframeId, resolvePreset } from '../../shared/timeframes';
import { type DataSource, DatadogError, type ResolveRequest } from '../types';
import { platformBoard } from './boards/platform';
import { storeFloorBoard } from './boards/store-floor';
import { storefrontBoard } from './boards/storefront';
import { type Env, ENVS, REGIONS, type Scope } from './company';
import { type DemoBoard, makeCtx } from './widgets';

/** How often the demo wall asks for fresh data, so it visibly lives. */
export const DEMO_REFRESH_MS = 10_000;
const ERROR_REFRESH_MS = 60_000;

export interface DemoSourceOptions {
  /** The clock. Tests pass a fixed one; the default is `Date.now`. */
  now?: () => number;
}

function findWidget(widgets: BoardWidget[], id: string): BoardWidget | undefined {
  for (const w of widgets) {
    if (w.id === id) return w;
    if (w.type === 'group') {
      const found = findWidget(w.children, id);
      if (found) return found;
    }
  }
  return undefined;
}

function selected(
  variables: TemplateVariable[],
  values: Record<string, string[]>,
  name: string,
): string[] | undefined {
  const variable = variables.find((v) => v.name === name);
  if (!variable) return undefined;
  const chosen = values[name]?.length ? values[name] : variable.defaults;
  return chosen.includes('*') ? undefined : chosen;
}

/** Turns template variable values into the envs and regions the data covers. */
function scopeFor(board: DemoBoard, values: Record<string, string[]>): Scope {
  const vars = board.board.templateVariables;
  const envs = selected(vars, values, 'env');
  const regions = selected(vars, values, 'region');
  return {
    // A board without an env variable shows production.
    envs: vars.some((v) => v.name === 'env')
      ? ENVS.filter((e) => !envs || envs.includes(e))
      : (['prod'] satisfies Env[]),
    regions: REGIONS.filter((r) => !regions || regions.includes(r.id)),
  };
}

function failure(code: 'internal' | 'unsupported', message: string): WidgetResult {
  return { ok: false, error: { code, message }, refreshIn: ERROR_REFRESH_MS };
}

/** The demo data source: built-in boards with generated data. Needs no keys. */
export function createDemoSource(options: DemoSourceOptions = {}): DataSource {
  const now = options.now ?? Date.now;
  const boards: DemoBoard[] = [storefrontBoard(), platformBoard(), storeFloorBoard()];
  const byId = new Map(boards.map((b) => [b.board.id, b]));

  function resolve(request: ResolveRequest): WidgetResult {
    const board = byId.get(request.dashboardId);
    if (!board) {
      return failure(
        'internal',
        `There is no demo dashboard with the id "${request.dashboardId}".`,
      );
    }
    const widget = findWidget(board.board.widgets, request.widgetId);
    if (!widget) {
      return failure(
        'internal',
        `The demo dashboard "${board.board.title}" has no widget with the id "${request.widgetId}".`,
      );
    }
    const resolver = board.resolvers.get(widget.id);
    if (!resolver) {
      if (widget.type === 'unsupported') return failure('unsupported', widget.spec.reason);
      return failure(
        'internal',
        `The widget "${widget.id}" draws from its definition and has no data.`,
      );
    }
    if (!isTimeframeId(request.timeframe)) {
      return failure(
        'internal',
        `"${String(request.timeframe)}" is not a timeframe the wall knows.`,
      );
    }
    const timeframe =
      board.pinned.get(widget.id) ?? resolvePreset(request.timeframe, board.board.defaultTimeframe);
    const at = now();
    const ctx = makeCtx(at, timeframe, scopeFor(board, request.variables ?? {}));
    return {
      ok: true,
      data: resolver(ctx),
      range: { ...ctx.range },
      fetchedAt: at,
      refreshIn: DEMO_REFRESH_MS,
    };
  }

  return {
    async listDashboards(): Promise<DashboardSummary[]> {
      return boards.map((b) => ({ ...b.summary }));
    },

    async getBoard(id: string) {
      const board = byId.get(id);
      // A 404 status makes GET /api/dashboards/:id answer not_found.
      if (!board) throw new DatadogError(`There is no demo dashboard with the id "${id}".`, 404);
      return structuredClone(board.board);
    },

    async resolveWidget(request: ResolveRequest): Promise<WidgetResult> {
      try {
        return resolve(request);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return failure('internal', `The demo data for this widget failed: ${message}`);
      }
    },
  };
}
