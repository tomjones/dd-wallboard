import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createStateFile,
  defaultBounds,
  EMPTY_STATE,
  MIN_HEIGHT,
  MIN_WIDTH,
  parseDesktopState,
  placeWindow,
  type Rectangle,
} from '../../src/desktop/window-state';

const PRIMARY: Rectangle = { x: 0, y: 0, width: 1920, height: 1040 };
const RIGHT: Rectangle = { x: 1920, y: 0, width: 2560, height: 1400 };

describe('parseDesktopState', () => {
  it('falls back to defaults for missing or malformed text', () => {
    for (const text of [undefined, '', 'nope', '[]', 'null', '42']) {
      expect(parseDesktopState(text), String(text)).toEqual(EMPTY_STATE);
    }
  });

  it('keeps valid fields and drops invalid ones', () => {
    expect(
      parseDesktopState(
        JSON.stringify({
          bounds: { x: 10.4, y: -20, width: 1200, height: 800 },
          maximized: true,
          fullScreen: 'yes',
          port: 51234,
        }),
      ),
    ).toEqual({
      bounds: { x: 10, y: -20, width: 1200, height: 800 },
      maximized: true,
      fullScreen: false,
      port: 51234,
    });
  });

  it('rejects impossible bounds and ports', () => {
    const state = parseDesktopState(
      JSON.stringify({ bounds: { x: 0, y: 0, width: 0, height: 600 }, port: 80 }),
    );
    expect(state.bounds).toBeUndefined();
    expect(state.port).toBeUndefined();
    expect(parseDesktopState(JSON.stringify({ port: 70000 })).port).toBeUndefined();
    expect(parseDesktopState(JSON.stringify({ port: 5000.5 })).port).toBeUndefined();
    expect(
      parseDesktopState(JSON.stringify({ bounds: { x: 'a', y: 0, width: 1, height: 1 } })).bounds,
    ).toBeUndefined();
  });
});

describe('defaultBounds', () => {
  it('centers a large window on the primary screen', () => {
    expect(defaultBounds(PRIMARY)).toEqual({ x: 192, y: 104, width: 1536, height: 832 });
  });

  it('caps the size on very large screens', () => {
    const b = defaultBounds({ x: 0, y: 0, width: 3840, height: 2100 });
    expect(b.width).toBe(1600);
    expect(b.height).toBe(1000);
  });

  it('never exceeds a small screen', () => {
    const area = { x: 0, y: 0, width: 600, height: 380 };
    const b = defaultBounds(area);
    expect(b.width).toBeLessThanOrEqual(600);
    expect(b.height).toBeLessThanOrEqual(380);
  });
});

describe('placeWindow', () => {
  it('uses the default on first run', () => {
    expect(placeWindow(undefined, [PRIMARY], PRIMARY)).toEqual(defaultBounds(PRIMARY));
  });

  it('reopens where it was on the primary screen', () => {
    const saved = { x: 100, y: 80, width: 1200, height: 700 };
    expect(placeWindow(saved, [PRIMARY, RIGHT], PRIMARY)).toEqual(saved);
  });

  it('reopens on a second screen that is still attached', () => {
    const saved = { x: 2100, y: 200, width: 1600, height: 900 };
    expect(placeWindow(saved, [PRIMARY, RIGHT], PRIMARY)).toEqual(saved);
  });

  it('moves to the primary screen when its screen is gone', () => {
    const saved = { x: 2100, y: 200, width: 1600, height: 900 };
    expect(placeWindow(saved, [PRIMARY], PRIMARY)).toEqual({
      x: 160,
      y: 70,
      width: 1600,
      height: 900,
    });
  });

  it('shrinks a window larger than the screen it opens on', () => {
    const saved = { x: 1920, y: 0, width: 2560, height: 1400 };
    expect(placeWindow(saved, [PRIMARY], PRIMARY)).toEqual(PRIMARY);
  });

  it('pulls a window hanging off the edge back on screen', () => {
    const saved = { x: 1700, y: -50, width: 800, height: 600 };
    expect(placeWindow(saved, [PRIMARY], PRIMARY)).toEqual({
      x: 1120,
      y: 0,
      width: 800,
      height: 600,
    });
  });

  it('enforces the minimum size', () => {
    const b = placeWindow({ x: 10, y: 10, width: 100, height: 50 }, [PRIMARY], PRIMARY);
    expect(b.width).toBe(MIN_WIDTH);
    expect(b.height).toBe(MIN_HEIGHT);
  });
});

describe('createStateFile', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ddw-desktop-state-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads defaults when the file is missing or damaged', async () => {
    const file = join(dir, 'state.json');
    expect(createStateFile(file).load()).toEqual(EMPTY_STATE);
    await writeFile(file, '{"bounds":');
    expect(createStateFile(file).load()).toEqual(EMPTY_STATE);
  });

  it('round-trips the window state and port', async () => {
    const file = join(dir, 'sub', 'state.json');
    const state = {
      bounds: { x: 40, y: 50, width: 1280, height: 720 },
      maximized: false,
      fullScreen: true,
      port: 49152,
    };
    createStateFile(file).save(state);
    expect(createStateFile(file).load()).toEqual(state);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(state);
  });

  it('swallows write failures and cleans up', async () => {
    // A non-empty directory where the file should be makes the rename fail.
    const file = join(dir, 'state.json');
    await mkdir(join(file, 'blocker'), { recursive: true });
    expect(() => createStateFile(file).save(EMPTY_STATE)).not.toThrow();
    expect((await readdir(dir)).sort()).toEqual(['state.json']);
  });
});
