import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

export function isWsl(): boolean {
  if (process.platform !== 'linux') return false;
  if (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) return true;
  try {
    return /microsoft/i.test(readFileSync('/proc/version', 'utf8'));
  } catch {
    return false;
  }
}

/** Opens `url` in the default browser. Failure is silent: the URL is already on screen. */
export function openBrowser(url: string): void {
  const run = (command: string, args: string[], fallback?: () => void, verbatim = false) => {
    try {
      const child = spawn(command, args, {
        stdio: 'ignore',
        detached: true,
        windowsVerbatimArguments: verbatim,
      });
      child.on('error', () => fallback?.());
      child.unref();
    } catch {
      fallback?.();
    }
  };
  if (process.platform === 'darwin') {
    run('open', [url]);
  } else if (process.platform === 'win32') {
    // start's first quoted argument is a window title; & must be escaped for cmd.
    run('cmd.exe', ['/c', 'start', '""', `"${url.replace(/&/g, '^&')}"`], undefined, true);
  } else if (isWsl()) {
    // WSL forwards localhost to Windows, so the Windows browser can open it.
    const target = url.replace('://127.0.0.1:', '://localhost:');
    run('wslview', [target], () =>
      run('cmd.exe', ['/c', 'start', '""', target.replace(/&/g, '^&')]),
    );
  } else {
    run('xdg-open', [url]);
  }
}
