import { createLiveSource } from './board/source';
import { createDemoSource } from './demo';
import { startWith } from './http/server';
import type { RunningServer, ServerOptions } from './types';

export { DEFAULT_HOST, DEFAULT_PORT } from './http/server';
export type { RunningServer, ServerOptions } from './types';

/**
 * Starts the dd-wallboard server: the /api routes and the built web app. The
 * npx entry point and the desktop app both call this.
 *
 * Rejects with the listen error (its `code` is "EADDRINUSE" when the port is
 * taken) or with an Error whose message explains a bad DD_SITE.
 */
export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  return startWith(options, { createLiveSource, createDemoSource });
}
