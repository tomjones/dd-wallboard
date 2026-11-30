import type { LaunchOptions, ThemeSetting } from '../../shared/model';
import { isPresetId, TIMEFRAMES } from '../../shared/timeframes';
import { DEFAULT_PORT } from '../http/server';

export interface CliOptions {
  port: number;
  /** True when --port was given, so a busy port is not blamed on the default. */
  portGiven: boolean;
  host?: string;
  demo: boolean;
  open: boolean;
  launch: LaunchOptions;
  help: boolean;
  version: boolean;
}

export class UsageError extends Error {}

export const HELP = `Usage: dd-wallboard [options]

Shows a Datadog dashboard as a full-screen wallboard in your browser.

Options:
  --port <n>                 Port to listen on (default ${DEFAULT_PORT}).
  --host <address>           Address to listen on (default 127.0.0.1). Anything other
                             than localhost lets others on your network see your dashboards.
  --demo                     Start on the built-in demo boards; no keys needed.
  --dashboard <id or URL>    Open this dashboard. Paste its id (abc-def-ghi) or its Datadog URL.
  --timeframe <id>           Start on this timeframe: ${TIMEFRAMES.map((t) => t.id).join(', ')}.
  --theme <name>             Start in this color theme: dark, light or system.
  --no-open                  Do not open the browser.
  --help                     Show this help.
  --version                  Show the version.

Connect your Datadog keys in the browser, or set DD_API_KEY, DD_APP_KEY and
DD_SITE (default datadoghq.com) before starting.
`;

/** "https://app.datadoghq.com/dashboard/abc-def-ghi/my-board?from_ts=..." -> "abc-def-ghi". */
export function dashboardIdFrom(value: string): string {
  const text = value.trim();
  const fromUrl = /\/dashboard\/([a-z0-9]{3}-[a-z0-9]{3}-[a-z0-9]{3})(?:[/?#]|$)/i.exec(text);
  if (fromUrl) return fromUrl[1]!.toLowerCase();
  if (/^https?:\/\//i.test(text)) {
    throw new UsageError(
      `--dashboard: "${text}" is not a Datadog dashboard URL. Copy the address of the dashboard page, or give its id.`,
    );
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(text)) {
    throw new UsageError(`--dashboard: "${text}" is not a dashboard id.`);
  }
  return text;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    port: DEFAULT_PORT,
    portGiven: false,
    demo: false,
    open: true,
    launch: {},
    help: false,
    version: false,
  };
  const args = [...argv];
  while (args.length > 0) {
    const arg = args.shift()!;
    if (arg === '--') continue;
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);
    const value = (): string => {
      if (inline !== undefined) return inline;
      const next = args.shift();
      if (next === undefined || next.startsWith('--')) {
        throw new UsageError(`${name} needs a value.`);
      }
      return next;
    };
    const flag = () => {
      if (inline !== undefined) throw new UsageError(`${name} takes no value.`);
    };
    switch (name) {
      case '--port': {
        const raw = value();
        const port = Number(raw);
        if (!/^\d+$/.test(raw) || port > 65535) {
          throw new UsageError(`--port: "${raw}" is not a port number (0 to 65535).`);
        }
        options.port = port;
        options.portGiven = true;
        break;
      }
      case '--host':
        options.host = value().trim();
        if (!options.host) throw new UsageError('--host needs an address.');
        break;
      case '--demo':
        flag();
        options.demo = true;
        break;
      case '--dashboard':
        options.launch.dashboardId = dashboardIdFrom(value());
        break;
      case '--timeframe': {
        const raw = value();
        if (!isPresetId(raw)) {
          throw new UsageError(
            `--timeframe: "${raw}" is not a timeframe. Use one of: ${TIMEFRAMES.map((t) => t.id).join(', ')}.`,
          );
        }
        options.launch.timeframe = raw;
        break;
      }
      case '--theme': {
        const raw = value();
        if (raw !== 'dark' && raw !== 'light' && raw !== 'system') {
          throw new UsageError(`--theme: "${raw}" is not a theme. Use dark, light or system.`);
        }
        options.launch.theme = raw as ThemeSetting;
        break;
      }
      case '--open':
        flag();
        options.open = true;
        break;
      case '--no-open':
        flag();
        options.open = false;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--version':
      case '-v':
        options.version = true;
        break;
      default:
        throw new UsageError(`Unknown option ${name}. Run dd-wallboard --help to see the options.`);
    }
  }
  return options;
}
