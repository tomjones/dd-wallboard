import type { IncomingMessage } from 'node:http';
import { hostname as osHostname, networkInterfaces } from 'node:os';
import { HttpError } from './respond';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const WILDCARD = new Set(['0.0.0.0', '::', '[::]']);

/** "::1" -> "[::1]"; names lowercased, trailing dot dropped. */
export function normalizeHostName(name: string): string {
  let host = name.trim().toLowerCase().replace(/\.$/, '');
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`;
  return host;
}

export function isWildcardHost(host: string): boolean {
  return WILDCARD.has(host.trim());
}

export function isLoopbackHost(host: string): boolean {
  const h = normalizeHostName(host);
  return LOOPBACK.includes(h) || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/**
 * The names a browser may use in the Host header to reach this server:
 * loopback names, the configured --host, and, when bound to every interface,
 * this machine's own addresses and name. Anything else is refused, which stops
 * DNS rebinding (a hostile page whose name resolves to 127.0.0.1).
 */
export function allowedHostNames(configuredHost: string): Set<string> {
  const names = new Set(LOOPBACK);
  if (!configuredHost) return names;
  if (isWildcardHost(configuredHost)) {
    for (const list of Object.values(networkInterfaces())) {
      for (const info of list ?? []) names.add(normalizeHostName(info.address.split('%')[0]!));
    }
    const name = osHostname().toLowerCase();
    if (name) {
      names.add(name);
      if (!name.includes('.')) names.add(`${name}.local`);
    }
  } else {
    names.add(normalizeHostName(configuredHost));
  }
  return names;
}

/** Splits a Host header ("localhost:4680", "[::1]:4680") into name and port. */
export function parseHostHeader(
  value: string | undefined,
): { name: string; port?: number } | undefined {
  if (!value) return undefined;
  const host = value.trim().toLowerCase();
  const match = /^(\[[0-9a-f:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(host);
  if (!match) return undefined;
  return {
    name: normalizeHostName(match[1]!),
    port: match[2] === undefined ? undefined : Number(match[2]),
  };
}

export function checkHost(req: IncomingMessage, allowed: Set<string>): void {
  const host = parseHostHeader(req.headers.host);
  if (!host || !allowed.has(host.name)) {
    throw new HttpError(
      403,
      'host_not_allowed',
      'This wallboard server only answers to localhost. Open it at the address it printed when it started.',
    );
  }
}

/**
 * For requests that change state: the body must be JSON (so a plain HTML form
 * on another site cannot send one), and an Origin, when present, must be this
 * server.
 */
export function checkWrite(req: IncomingMessage): void {
  const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') {
    throw new HttpError(
      415,
      'unsupported_media_type',
      'Send this request with Content-Type: application/json.',
    );
  }
  const origin = req.headers.origin;
  if (origin === undefined) return;
  const host = parseHostHeader(req.headers.host);
  let url: URL | undefined;
  try {
    url = new URL(origin);
  } catch {
    url = undefined;
  }
  const ok =
    url !== undefined &&
    host !== undefined &&
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    normalizeHostName(url.hostname) === host.name &&
    portOf(url) === (host.port ?? (url.protocol === 'https:' ? 443 : 80));
  if (!ok) {
    throw new HttpError(
      403,
      'origin_not_allowed',
      'This request came from another site, so the wallboard server refused it.',
    );
  }
}

function portOf(url: URL): number {
  if (url.port) return Number(url.port);
  return url.protocol === 'https:' ? 443 : 80;
}
