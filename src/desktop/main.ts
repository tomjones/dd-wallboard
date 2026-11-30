/**
 * The Windows desktop app: runs the dd-wallboard server in this process and
 * shows the web app in one window.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import { startServer } from '../server/app';
import type { RunningServer } from '../server/types';
import { IPC } from './ipc';
import { createEncryptedKeyStore, type StringCipher } from './keystore';
import { decideNavigation, isAppUrl } from './navigation';
import {
  createStateFile,
  MIN_HEIGHT,
  MIN_WIDTH,
  placeWindow,
  type DesktopState,
} from './window-state';

declare const __DDW_VERSION__: string | undefined;

const APP_ID = 'io.github.tomjones.dd-wallboard';
const WALL_COLOR = '#0f1724';
const SMOKE_FLAG = '--smoke-test=';

const smokeOut = process.argv.find((arg) => arg.startsWith(SMOKE_FLAG))?.slice(SMOKE_FLAG.length);

// One folder whatever the installer calls the product: %APPDATA%\dd-wallboard.
// A smoke test keeps its files in a temporary folder of its own.
app.setPath(
  'userData',
  smokeOut
    ? join(tmpdir(), `dd-wallboard-smoke-${process.pid}`)
    : join(app.getPath('appData'), 'dd-wallboard'),
);
app.setAppUserModelId(APP_ID);

let server: RunningServer | undefined;
let appOrigin = '';
let mainWindow: BrowserWindow | undefined;
let keepAwakeId: number | undefined;
let quitting = false;

const stateFile = createStateFile(join(app.getPath('userData'), 'desktop-state.json'));
let state: DesktopState = stateFile.load();

const safeStorageCipher: StringCipher = {
  isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  decrypt: async (data) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data);
    return { text: result, reEncrypt: shouldReEncrypt };
  },
};

if (!smokeOut && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!server) return;
    // Hold the quit until open streams are aborted and the port is released.
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    setKeepAwake(false);
    const running = server;
    const done = () => {
      if (!server) return;
      server = undefined;
      app.quit();
    };
    void running.close().then(done, done);
    setTimeout(done, 3_000).unref();
  });
  app.on('web-contents-created', (_event, contents) => guardContents(contents));
  app.whenReady().then(start, (error: unknown) => fail(error));
}

async function start(): Promise<void> {
  try {
    Menu.setApplicationMenu(null);
    lockDownSession();
    registerIpc();
    server = await listen();
    appOrigin = new URL(server.url).origin;
    if (state.port !== server.port) {
      state = { ...state, port: server.port };
      stateFile.save(state);
    }
    if (smokeOut) {
      await smokeTest(smokeOut);
      return;
    }
    mainWindow = createWindow(server.url);
  } catch (error) {
    fail(error);
  }
}

/** Starts the server on last run's port so the page keeps its origin, or on any free port. */
async function listen(): Promise<RunningServer> {
  const options = {
    host: '127.0.0.1',
    desktop: true,
    keyStore: createEncryptedKeyStore(
      join(app.getPath('userData'), 'desktop-keys.bin'),
      safeStorageCipher,
    ),
    webRoot: join(__dirname, '..', 'web'),
  };
  if (state.port && !smokeOut) {
    try {
      return await startServer({ ...options, port: state.port });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EADDRINUSE' && code !== 'EACCES') throw error;
    }
  }
  return startServer({ ...options, port: 0 });
}

function createWindow(url: string): BrowserWindow {
  const display = screen.getPrimaryDisplay();
  const bounds = placeWindow(
    state.bounds,
    screen.getAllDisplays().map((d) => d.workArea),
    display.workArea,
  );
  const win = new BrowserWindow({
    ...bounds,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    fullscreen: state.fullScreen,
    show: false,
    backgroundColor: WALL_COLOR,
    autoHideMenuBar: true,
    title: 'dd-wallboard',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  win.removeMenu();
  if (state.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  // A page that never paints still gets its window after five seconds, filled with the wall color.
  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show();
  }, 5_000);

  let saveTimer: NodeJS.Timeout | undefined;
  const remember = () => {
    if (win.isDestroyed()) return;
    state = {
      ...state,
      bounds: win.getNormalBounds(),
      maximized: win.isMaximized(),
      fullScreen: win.isFullScreen(),
    };
    stateFile.save(state);
  };
  const rememberSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(remember, 750);
  };
  win.on('resize', rememberSoon);
  win.on('move', rememberSoon);
  win.on('maximize', rememberSoon);
  win.on('unmaximize', rememberSoon);
  win.on('enter-full-screen', rememberSoon);
  win.on('leave-full-screen', rememberSoon);
  win.on('close', () => {
    clearTimeout(saveTimer);
    remember();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = undefined;
    setKeepAwake(false);
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' && !input.control && !input.alt && !input.meta) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    } else if (!app.isPackaged && input.control && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });

  // A wall has nobody standing by to press reload.
  win.webContents.on('render-process-gone', (_event, details) => {
    setKeepAwake(false);
    if (details.reason === 'clean-exit' || quitting) return;
    setTimeout(() => {
      if (!win.isDestroyed()) void win.loadURL(url);
    }, 2_000);
  });
  // A page hung for 30 seconds is crashed on purpose, which reloads it as above.
  let hungTimer: NodeJS.Timeout | undefined;
  win.webContents.on('unresponsive', () => {
    clearTimeout(hungTimer);
    hungTimer = setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.forcefullyCrashRenderer();
    }, 30_000);
  });
  win.webContents.on('responsive', () => clearTimeout(hungTimer));

  win.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable) return;
    Menu.buildFromTemplate([
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll', enabled: params.editFlags.canSelectAll },
    ]).popup({ window: win });
  });

  void win.loadURL(url);
  return win;
}

/** Keeps every page in the app on the local server; other web links open in the default browser. */
function guardContents(contents: WebContents): void {
  const onNavigate = (event: { preventDefault(): void }, target: string) => {
    const decision = decideNavigation(target, appOrigin);
    if (decision === 'allow') return;
    event.preventDefault();
    if (decision === 'external') void shell.openExternal(target);
  };
  contents.on('will-navigate', (event) => onNavigate(event, event.url));
  contents.on('will-redirect', (event) => onNavigate(event, event.url));
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    const decision = decideNavigation(url, appOrigin);
    if (decision === 'allow') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { backgroundColor: WALL_COLOR, autoHideMenuBar: true },
      };
    }
    if (decision === 'external') void shell.openExternal(url);
    return { action: 'deny' };
  });
}

function lockDownSession(): void {
  const allowed = new Set(['fullscreen', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    callback(allowed.has(permission) && isAppUrl(contents.getURL(), appOrigin));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => {
    return allowed.has(permission) && isAppUrl(origin, appOrigin);
  });
}

function setKeepAwake(enabled: boolean): void {
  if (enabled && keepAwakeId === undefined) {
    keepAwakeId = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!enabled && keepAwakeId !== undefined) {
    if (powerSaveBlocker.isStarted(keepAwakeId)) powerSaveBlocker.stop(keepAwakeId);
    keepAwakeId = undefined;
  }
}

/** The portable build runs from a temp folder; sign-in must start the .exe the user has. */
function loginItemPath(): { path?: string } {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  return portable ? { path: portable } : {};
}

function fromApp(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return isAppUrl(event.senderFrame?.url, appOrigin);
}

function registerIpc(): void {
  ipcMain.handle(IPC.getAutoStart, (event) => {
    if (!fromApp(event)) throw new Error('Refused: not the dd-wallboard page.');
    return app.getLoginItemSettings(loginItemPath()).openAtLogin;
  });
  ipcMain.handle(IPC.setAutoStart, (event, enabled: unknown) => {
    if (!fromApp(event)) throw new Error('Refused: not the dd-wallboard page.');
    app.setLoginItemSettings({ openAtLogin: enabled === true, ...loginItemPath() });
  });
  ipcMain.on(IPC.setKeepAwake, (event, enabled: unknown) => {
    if (fromApp(event)) setKeepAwake(enabled === true);
  });
  ipcMain.on(IPC.setFullScreen, (event, enabled: unknown) => {
    if (!fromApp(event)) return;
    BrowserWindow.fromWebContents(event.sender)?.setFullScreen(enabled === true);
  });
  ipcMain.on(IPC.quit, (event) => {
    if (fromApp(event)) app.quit();
  });
}

function reason(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE' || code === 'EACCES') {
      return `Windows would not let dd-wallboard open a local port (${code}). A firewall or security tool may be blocking it.`;
    }
    return error.message;
  }
  return String(error);
}

function fail(error: unknown): void {
  if (smokeOut) {
    writeSmoke(smokeOut, { ok: false, error: reason(error) });
    app.exit(1);
    return;
  }
  dialog.showErrorBox('dd-wallboard could not start', reason(error));
  app.exit(1);
}

// ---------------------------------------------------------------- smoke test

function writeSmoke(file: string, result: Record<string, unknown>): void {
  try {
    writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  } catch {
    // The CI step fails on the missing file.
  }
}

/**
 * `dd-wallboard.exe --smoke-test=<file>`: the CI check of a packaged build.
 * It starts the server, loads the page in a hidden window, checks the bridge
 * and the encrypted key store, writes the results to <file> and exits.
 */
async function smokeTest(out: string): Promise<void> {
  const timer = setTimeout(() => {
    writeSmoke(out, { ok: false, error: 'Timed out after 60 seconds.' });
    app.exit(2);
  }, 60_000);
  const result: Record<string, unknown> = {
    version: typeof __DDW_VERSION__ === 'string' ? __DDW_VERSION__ : app.getVersion(),
    electron: process.versions.electron,
    url: server!.url,
  };
  try {
    const response = await fetch(`${server!.url}/api/session`);
    const body = (await response.json()) as { desktop?: boolean };
    result.session = { status: response.status, desktop: body.desktop };

    const store = createEncryptedKeyStore(
      join(app.getPath('userData'), 'smoke-keys.bin'),
      safeStorageCipher,
    );
    const keys = { site: 'datadoghq.com', apiKey: 'smoke-api', appKey: 'smoke-app' } as const;
    result.encryption = await safeStorageCipher.isAvailable();
    await store.save(keys);
    const loaded = await store.load();
    await store.clear();
    result.keyStore = loaded?.apiKey === keys.apiKey && loaded.appKey === keys.appKey;

    const win = new BrowserWindow({
      show: false,
      backgroundColor: WALL_COLOR,
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    const errors: string[] = [];
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error') errors.push(event.message);
    });
    await win.loadURL(server!.url);
    result.page = (await win.webContents.executeJavaScript(`(async () => {
      const root = document.getElementById('root');
      for (let i = 0; i < 60 && !(root?.childElementCount > 0); i++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const bridge = window.ddWallboardDesktop;
      return {
        title: document.title,
        bridge: typeof bridge === 'object' &&
          ['getAutoStart', 'setAutoStart', 'setKeepAwake', 'setFullScreen', 'quit']
            .every((name) => typeof bridge[name] === 'function'),
        autoStart: bridge ? typeof (await bridge.getAutoStart()) : 'missing',
        rendered: (root?.childElementCount ?? 0) > 0,
      };
    })()`)) as Record<string, unknown>;
    result.consoleErrors = errors;
    win.destroy();

    const page = result.page as { bridge?: boolean; autoStart?: string; rendered?: boolean };
    result.ok =
      response.status === 200 &&
      body.desktop === true &&
      result.keyStore === true &&
      page.bridge === true &&
      page.autoStart === 'boolean' &&
      page.rendered === true;
  } catch (error) {
    result.ok = false;
    result.error = reason(error);
  }
  clearTimeout(timer);
  writeSmoke(out, result);
  await server?.close();
  server = undefined;
  app.exit(result.ok ? 0 : 1);
}
