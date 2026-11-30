import { startServer } from './app';
import { openBrowser } from './config/browser';
import { HELP, parseArgs, UsageError, type CliOptions } from './config/cli-options';
import { appVersion } from './config/paths';
import { isLoopbackHost, isWildcardHost } from './http/security';

/** The npx entry point. Returns an exit code, or -1 while the server keeps running. */
async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n`);
      return 2;
    }
    throw error;
  }
  if (options.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (options.version) {
    process.stdout.write(`${appVersion()}\n`);
    return 0;
  }

  if (options.host && !isLoopbackHost(options.host)) {
    const where = isWildcardHost(options.host) ? 'every network interface' : options.host;
    process.stderr.write(
      `Warning: listening on ${where}. Anyone who can reach this computer on the network can open the wallboard and see your dashboards.\n`,
    );
  }

  let server;
  try {
    server = await startServer({
      port: options.port,
      host: options.host,
      demo: options.demo,
      launch: Object.keys(options.launch).length > 0 ? options.launch : undefined,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') {
      const suggestion = options.port === 0 ? 0 : Math.min(65535, options.port + 1);
      process.stderr.write(
        `Port ${options.port} is already in use. Start on another with --port ${suggestion}.\n`,
      );
    } else if (code === 'EACCES') {
      process.stderr.write(
        `Port ${options.port} needs administrator rights. Pick one above 1024 with --port.\n`,
      );
    } else if (code === 'EADDRNOTAVAIL' || code === 'ENOTFOUND') {
      process.stderr.write(`This computer has no address ${options.host}. Check --host.\n`);
    } else {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    }
    return 1;
  }

  if (process.env.DDW_DEV) {
    process.stdout.write(`dd-wallboard API is running at ${server.url}\n`);
  } else {
    process.stdout.write(`dd-wallboard is running at ${server.url}\n`);
  }
  if (options.open) openBrowser(server.url);

  const stop = () => {
    void server.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 2_000).unref();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return -1;
}

main().then(
  (code) => {
    if (code >= 0) process.exit(code);
  },
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  },
);
