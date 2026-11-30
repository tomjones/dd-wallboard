import type { ConnectRequest, DataRequest } from '../../shared/model';
import { isTimeframeId, TIMEFRAMES } from '../../shared/timeframes';
import { DATADOG_SITES, isDatadogSite, normalizeSite } from '../config/keystore';
import { HttpError } from './respond';

const MAX_WIDGETS = 500;
const MAX_VARIABLES = 50;
const MAX_VALUES = 100;

function invalid(message: string): HttpError {
  return new HttpError(400, 'invalid_request', message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Dashboard ids are "abc-def-ghi" in Datadog; demo boards use short slugs. */
export function isBoardId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value);
}

function isWidgetId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

/** A pasted key often carries a space or a newline at either end. */
function cleanKey(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw invalid(`Enter the ${name}.`);
  const key = value.trim();
  if (key.length > 256 || !/^[\x21-\x7e]+$/.test(key)) {
    throw invalid(
      `The ${name} has characters a Datadog key never has. Copy it again from Datadog.`,
    );
  }
  return key;
}

export function parseConnectRequest(body: unknown): ConnectRequest {
  if (!isRecord(body)) throw invalid('Send the site, API key and application key as JSON.');
  const site = typeof body.site === 'string' ? normalizeSite(body.site) : undefined;
  if (!site || !isDatadogSite(site)) {
    throw invalid(`Choose a Datadog site: ${DATADOG_SITES.join(', ')}.`);
  }
  return {
    site,
    apiKey: cleanKey(body.apiKey, 'API key'),
    appKey: cleanKey(body.appKey, 'application key'),
  };
}

export function parseDataRequest(body: unknown): DataRequest {
  if (!isRecord(body)) throw invalid('Send a data request as JSON.');
  const { dashboardId, timeframe, variables, widgetIds } = body;
  if (!isBoardId(dashboardId)) throw invalid('dashboardId must be a dashboard id.');
  if (!isTimeframeId(timeframe)) {
    throw invalid(`timeframe must be one of: ${TIMEFRAMES.map((t) => t.id).join(', ')}, default.`);
  }
  const pairs: [string, string[]][] = [];
  if (variables !== undefined) {
    if (!isRecord(variables)) throw invalid('variables must map each name to a list of values.');
    const entries = Object.entries(variables);
    if (entries.length > MAX_VARIABLES) throw invalid(`Send at most ${MAX_VARIABLES} variables.`);
    for (const [name, values] of entries) {
      if (
        !Array.isArray(values) ||
        values.length > MAX_VALUES ||
        !values.every((v) => typeof v === 'string' && v.length <= 512)
      ) {
        throw invalid(`variables.${name.slice(0, 64)} must be a list of strings.`);
      }
      pairs.push([name, values as string[]]);
    }
  }
  if (!Array.isArray(widgetIds) || !widgetIds.every(isWidgetId)) {
    throw invalid('widgetIds must be a list of widget ids.');
  }
  if (widgetIds.length > MAX_WIDGETS) throw invalid(`Ask for at most ${MAX_WIDGETS} widgets.`);
  return {
    dashboardId,
    timeframe,
    // fromEntries defines own properties, so a name like "__proto__" stays a plain key.
    variables: Object.fromEntries(pairs),
    widgetIds: [...new Set(widgetIds as string[])],
  };
}
