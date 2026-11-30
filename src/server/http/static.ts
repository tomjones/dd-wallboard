import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
};

export function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/** Vite names built assets "name-<hash>.ext" under assets/, so their content never changes. */
export function isHashedAsset(relative: string): boolean {
  return /^\/?assets\/.+[.-][A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(relative);
}

const NOT_BUILT = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>dd-wallboard</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:4rem auto;max-width:36rem;padding:0 1rem;color:#222;background:#fafafa}
@media (prefers-color-scheme:dark){body{color:#ddd;background:#111}}code{font-size:.95em}</style></head>
<body><h1>The web app is not built yet</h1>
<p>Run <code>npm run build:web</code> and reload, or run <code>npm run dev</code> and open the Vite address it prints.</p>
</body></html>`;

export interface StaticOptions {
  root: string;
}

/**
 * Serves the built web app. Paths resolve inside the root only (after
 * symlinks); unknown paths without an extension get index.html, so the app's
 * own routes work on reload.
 */
export function createStaticHandler(options: StaticOptions) {
  const root = resolve(options.root);
  let realRoot: string | undefined;

  async function rootDir(): Promise<string | undefined> {
    if (realRoot) return realRoot;
    try {
      realRoot = await realpath(root);
      return realRoot;
    } catch {
      return undefined;
    }
  }

  /** The file for `pathname`, or undefined when there is none inside the root. */
  async function locate(base: string, pathname: string): Promise<string | undefined> {
    const target = resolve(base, `.${pathname}`);
    if (target !== base && !target.startsWith(base + sep)) return undefined;
    try {
      const real = await realpath(target);
      if (real !== base && !real.startsWith(base + sep)) return undefined;
      const info = await stat(real);
      if (info.isDirectory()) return locate(base, join(pathname, 'index.html'));
      return info.isFile() ? real : undefined;
    } catch {
      return undefined;
    }
  }

  return async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Method not allowed\n');
      return;
    }

    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      return notFound(res);
    }
    if (pathname.includes('\0') || pathname.includes('\\')) return notFound(res);

    const base = await rootDir();
    const index = base ? await locate(base, '/index.html') : undefined;
    if (!base || !index) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(req.method === 'HEAD' ? undefined : NOT_BUILT);
      return;
    }

    let file = await locate(base, pathname);
    if (!file) {
      // A path that names a file (has an extension) and is missing is a real 404.
      if (extname(pathname)) return notFound(res);
      file = index;
    }

    const info = await stat(file);
    const relative = file.slice(base.length).split(sep).join('/');
    const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    res.setHeader('Content-Type', contentTypeFor(file));
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', info.mtime.toUTCString());
    if (file === index || extname(file) === '.html') {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader(
        'Content-Security-Policy',
        "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      );
    } else if (isHashedAsset(relative)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }

    if (req.headers['if-none-match'] === etag) {
      res.statusCode = 304;
      res.end();
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Length', info.size);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    try {
      await pipeline(createReadStream(file), res);
    } catch {
      // The browser went away mid-file; nothing to tell it.
    }
  };
}

function notFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('Not found\n');
}
