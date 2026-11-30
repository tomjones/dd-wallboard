import { DatadogError } from '../types';

const REDACTED = '[redacted]';

/** Replaces every occurrence of each secret in `text`. Secrets shorter than 8 characters are ignored. */
export function scrub(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  for (const secret of secrets) {
    if (!secret || secret.length < 8) continue;
    out = out.split(secret).join(REDACTED);
  }
  return out;
}

/** Pulls Datadog's own error strings out of a response body (v1 and v2 shapes). */
export function errorDetails(body: string): string[] {
  const text = body.trim();
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // An HTML error page from a proxy says nothing useful; a short plain body might.
    return text.startsWith('<') ? [] : [text.slice(0, 300)];
  }
  const out: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) out.push(value.trim().slice(0, 500));
  };
  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    const errors = record.errors;
    if (Array.isArray(errors)) {
      for (const item of errors) {
        if (typeof item === 'string') push(item);
        else if (item && typeof item === 'object') {
          const e = item as Record<string, unknown>;
          push(typeof e.detail === 'string' && e.detail ? e.detail : e.title);
        }
      }
    }
    push(record.error);
    if (out.length === 0) push(record.message);
  }
  return out;
}

const PERMISSION_SUFFIX =
  /_(read|write|query|data|access|manage|execute|create|delete|edit|share|read_data|read_index_data)$/;

/** The Datadog permission a 403 names, for example "logs_read_data", when it names one. */
export function missingPermission(details: readonly string[]): string | undefined {
  for (const detail of details) {
    for (const match of detail.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)) {
      if (PERMISSION_SUFFIX.test(match[0])) return match[0];
    }
  }
  return undefined;
}

/** True when a detail only repeats the status ("Forbidden", "Bad Request"). */
function isBoilerplate(detail: string): boolean {
  return /^(forbidden|unauthorized|bad request|not found|too many requests|internal server error|service unavailable|bad gateway|gateway timeout)\.?$/i.test(
    detail.trim(),
  );
}

function withDetail(sentence: string, details: readonly string[]): string {
  const useful = details.filter((d) => !isBoilerplate(d));
  if (useful.length === 0) return sentence;
  const detail = useful.join('; ').replace(/\s+/g, ' ').slice(0, 300);
  return `${sentence} Datadog said: ${detail}`;
}

/** Builds the error for a non-2xx answer, in words a person can act on. */
export function httpError(
  status: number,
  body: string,
  context: { bucket?: string; secrets: readonly (string | undefined)[] },
): DatadogError {
  const details = errorDetails(body).map((d) => scrub(d, context.secrets));
  let message: string;
  if (status === 401) {
    message = withDetail(
      'Datadog did not accept the API key or the application key (401). Check both keys and the Datadog site.',
      details,
    );
  } else if (status === 403) {
    const permission = missingPermission(details);
    message = permission
      ? `The application key is missing the ${permission} permission. Add it to the key's scopes, or to its owner's role, in Datadog's organization settings.`
      : withDetail(
          'Datadog refused this request (403). The application key may be missing a permission it needs.',
          details,
        );
  } else if (status === 404) {
    message = withDetail('Datadog could not find what was asked for (404).', details);
  } else if (status === 429) {
    const which = context.bucket ? ` for ${context.bucket}` : '';
    message = `Datadog's rate limit${which} is used up. The wall will ask again shortly.`;
  } else if (status >= 500) {
    message = `Datadog answered with a server error (${status}). This is usually brief; the wall will ask again.`;
  } else if (status === 400 || status === 422) {
    message = withDetail(`Datadog rejected the query (${status}).`, details);
  } else {
    message = withDetail(`Datadog answered with an unexpected status (${status}).`, details);
  }
  return new DatadogError(scrub(message, context.secrets), status, details);
}

/** Builds the error for a request that never got an answer. Status 0 means "no answer". */
export function networkError(
  site: string,
  cause: unknown,
  secrets: readonly (string | undefined)[],
): DatadogError {
  const code = errorCode(cause);
  const why = code ? ` (${code})` : '';
  const message = `Could not reach Datadog at api.${site}${why}. Check this computer's network connection.`;
  const detail = cause instanceof Error ? scrub(cause.message, secrets) : undefined;
  return new DatadogError(message, 0, detail ? [detail] : []);
}

export function timeoutError(site: string, seconds: number): DatadogError {
  return new DatadogError(`Datadog at api.${site} did not answer within ${seconds} seconds.`, 0, [
    'timeout',
  ]);
}

function errorCode(cause: unknown): string | undefined {
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Z_]+$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
