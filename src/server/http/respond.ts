import type { ServerResponse } from 'node:http';
import type { ApiError } from '../../shared/model';
import { DatadogError } from '../types';

/** An error that already knows its HTTP status, code and plain-language message. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Headers every response carries. */
export function baseHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
}

export function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  const body: ApiError = { error: { code, message } };
  sendJson(res, status, body);
}

/**
 * How a failure from a data source becomes an HTTP answer. A Datadog status
 * maps to the nearest one of ours; anything else is an internal error.
 */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof DatadogError) {
    const s = error.status;
    if (s === 401) return new HttpError(401, 'invalid_keys', error.message);
    if (s === 403) return new HttpError(403, 'forbidden', error.message);
    if (s === 404) return new HttpError(404, 'not_found', error.message);
    if (s === 429)
      return new HttpError(503, 'rate_limited', error.message, { 'Retry-After': '10' });
    if (s === 0) return new HttpError(502, 'datadog_unreachable', error.message);
    return new HttpError(502, 'datadog_error', error.message);
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new HttpError(500, 'internal', `Something went wrong in the wallboard server: ${detail}`);
}
