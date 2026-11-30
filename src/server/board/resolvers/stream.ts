import type { StreamData, StreamLevel, StreamRow } from '../../../shared/model';
import type { ResolveContext } from '../context';
import { UnsupportedError } from '../errors';
import { listStreamSource } from '../normalize';
import { isObject, requestList, str, type Json } from '../raw';

export const STREAM_LIMIT = 50;
const MAX_MESSAGE = 300;

type Source = 'logs' | 'events' | 'rum' | 'audit';

const PATHS: Record<Source, string> = {
  logs: '/api/v2/logs/events/search',
  events: '/api/v2/events/search',
  rum: '/api/v2/rum/events/search',
  audit: '/api/v2/audit/events/search',
};

interface StreamQuery {
  source: Source;
  query: string;
  indexes: string[];
  ascending: boolean;
}

/**
 * Old event stream widgets use the retired event search syntax. The common
 * parts translate: "sources:" is "source:", and "priority:all" means no filter.
 */
export function legacyEventQuery(query: string): string {
  return query
    .replace(/\bsources:/g, 'source:')
    .replace(/(^|\s)priority:all(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function streamQuery(context: ResolveContext): StreamQuery {
  const definition = context.definition;
  const type = context.widget.sourceType;
  if (type === 'log_stream') {
    const indexes = Array.isArray(definition.indexes)
      ? definition.indexes.filter((item): item is string => typeof item === 'string')
      : [];
    const sort = isObject(definition.sort) ? definition.sort : {};
    return {
      source: 'logs',
      query: str(definition.query) ?? '',
      indexes,
      ascending: sort.order === 'asc',
    };
  }
  if (type === 'event_stream' || type === 'event_timeline') {
    return {
      source: 'events',
      query: legacyEventQuery(str(definition.query) ?? ''),
      indexes: [],
      ascending: false,
    };
  }
  const request = requestList(definition)[0];
  const query = isObject(request?.query) ? request.query : {};
  const dataSource = str(query.data_source);
  const found = listStreamSource(dataSource);
  if ('reason' in found) throw new UnsupportedError(found.reason);
  const source: Source = dataSource === 'audit_stream' ? 'audit' : (found.source as Source);
  const indexes = Array.isArray(query.indexes)
    ? query.indexes.filter((item): item is string => typeof item === 'string')
    : [];
  const sort = isObject(query.sort) ? query.sort : {};
  return { source, query: str(query.query_string) ?? '', indexes, ascending: sort.order === 'asc' };
}

/** Datadog status names to our five levels. */
export function streamLevel(status: unknown): StreamLevel | undefined {
  const value = str(status)?.toLowerCase();
  if (!value) return undefined;
  if (
    [
      'error',
      'err',
      'critical',
      'crit',
      'alert',
      'emergency',
      'emerg',
      'fatal',
      'failure',
    ].includes(value)
  )
    return 'error';
  if (['warn', 'warning'].includes(value)) return 'warn';
  if (['ok', 'success', 'recovered'].includes(value)) return 'ok';
  if (['debug', 'trace'].includes(value)) return 'debug';
  if (['info', 'information', 'notice', 'user_update', 'low', 'normal'].includes(value))
    return 'info';
  return undefined;
}

/** One line from a message: Markdown markers and blank lines removed. */
export function oneLine(text: unknown): string {
  const raw = str(text) ?? '';
  const line =
    raw
      .replace(/%%%/g, '')
      .split(/\r?\n/)
      .map((part) => part.replace(/^[#>*\-\s]+/, '').trim())
      .find((part) => part !== '') ?? '';
  return line.length > MAX_MESSAGE ? `${line.slice(0, MAX_MESSAGE - 1)}…` : line;
}

/** Reads a dotted path. Attributes may be nested or stored flat ("http.status_code"). */
function readPath(root: unknown, path: string[]): unknown {
  if (path.length === 0) return root;
  if (!isObject(root)) return undefined;
  const flat = path.join('.');
  if (flat in root) return root[flat];
  return readPath(root[path[0]!], path.slice(1));
}

function display(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value))
    return value
      .map((item) => display(item) ?? '')
      .filter(Boolean)
      .join(', ');
  return JSON.stringify(value);
}

function tagLookup(tags: unknown, key: string): string | undefined {
  if (!Array.isArray(tags)) return undefined;
  const values = tags
    .filter((tag): tag is string => typeof tag === 'string' && tag.startsWith(`${key}:`))
    .map((tag) => tag.slice(key.length + 1));
  return values.length > 0 ? values.join(', ') : undefined;
}

/** Reads a column value from an event's attributes: "@a.b" is a custom attribute, "service" a reserved one or a tag. */
export function fieldValue(attributes: Json, field: string): string | undefined {
  const custom = isObject(attributes.attributes) ? attributes.attributes : {};
  if (field.startsWith('@')) return display(readPath(custom, field.slice(1).split('.')));
  return (
    display(attributes[field]) ??
    display(readPath(custom, field.split('.'))) ??
    tagLookup(attributes.tags, field)
  );
}

function rowFrom(
  source: Source,
  item: Json,
  columns: string[],
  index: number,
): StreamRow | undefined {
  const attributes = isObject(item.attributes) ? item.attributes : {};
  const custom = isObject(attributes.attributes) ? attributes.attributes : {};
  const time =
    Date.parse(str(attributes.timestamp) ?? '') ||
    (typeof attributes.timestamp === 'number' ? attributes.timestamp : NaN);
  if (!Number.isFinite(time)) return undefined;
  let message = '';
  let level: StreamLevel | undefined;
  let origin: string | undefined;
  switch (source) {
    case 'logs':
      message = oneLine(attributes.message) || oneLine(custom.message) || oneLine(custom.msg);
      level = streamLevel(attributes.status);
      origin = str(attributes.service) ?? str(attributes.host);
      break;
    case 'events': {
      message = oneLine(custom.title) || oneLine(attributes.title) || oneLine(attributes.message);
      const monitor = isObject(custom.monitor) ? custom.monitor : undefined;
      level =
        streamLevel(custom.status) ??
        streamLevel(custom.alert_type) ??
        streamLevel(monitor?.status);
      origin =
        str(custom.service) ??
        tagLookup(attributes.tags, 'service') ??
        str(custom.source_type_name);
      break;
    }
    case 'rum': {
      const type = str(custom.type);
      const error = isObject(custom.error) ? custom.error : {};
      const action = isObject(custom.action) ? custom.action : {};
      const view = isObject(custom.view) ? custom.view : {};
      const target = isObject(action.target) ? action.target : {};
      message =
        (type === 'error' && oneLine(error.message)) ||
        (type === 'action' && (oneLine(action.name) || oneLine(target.name))) ||
        oneLine(view.name) ||
        oneLine(view.url) ||
        type ||
        '';
      level = type === 'error' ? 'error' : 'info';
      origin =
        str(attributes.service) ??
        str(isObject(custom.application) ? custom.application.name : undefined);
      break;
    }
    case 'audit': {
      const evt = isObject(custom.evt) ? custom.evt : {};
      message = oneLine(attributes.message) || oneLine(evt.name) || oneLine(custom.action);
      level = streamLevel(attributes.status);
      origin = str(attributes.service);
      break;
    }
  }
  const fields: Record<string, string> = {};
  for (const column of columns) {
    const value = fieldValue(attributes, column);
    if (value !== undefined)
      fields[column] = value.length > MAX_MESSAGE ? `${value.slice(0, MAX_MESSAGE - 1)}…` : value;
  }
  if (!message && columns.length === 0) message = Object.values(fields)[0] ?? '';
  return {
    id: str(item.id) ?? `${time}-${index}`,
    time,
    ...(level ? { level } : {}),
    message,
    // Some senders tag events "service:undefined"; that names nothing.
    ...(origin && origin !== 'undefined' && origin !== 'null' ? { origin } : {}),
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
  };
}

/** list_stream, log_stream and event_stream widgets: the newest rows first. */
export async function resolveStream(context: ResolveContext): Promise<StreamData> {
  const stream = streamQuery(context);
  const columns =
    context.widget.type === 'stream' ? context.widget.spec.columns.map((column) => column.key) : [];
  const body = {
    filter: {
      query: stream.query.trim() || '*',
      from: String(Math.round(context.range.from)),
      to: String(Math.round(context.range.to)),
      ...(stream.source === 'logs'
        ? { indexes: stream.indexes.length > 0 ? stream.indexes : ['*'] }
        : {}),
    },
    sort: stream.ascending ? 'timestamp' : '-timestamp',
    page: { limit: STREAM_LIMIT },
  };
  const response = await context.call<{ data?: unknown[] }>({
    method: 'POST',
    path: PATHS[stream.source],
    body,
    cacheMs: 10_000,
  });
  const items = Array.isArray(response?.data) ? response.data.filter(isObject) : [];
  const rows = items
    .map((item, index) => rowFrom(stream.source, item, columns, index))
    .filter((row): row is StreamRow => row !== undefined)
    .sort((a, b) => (stream.ascending ? a.time - b.time : b.time - a.time))
    .slice(0, STREAM_LIMIT);
  return { kind: 'stream', rows };
}
