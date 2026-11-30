/**
 * What the desktop app adds to the page, through its preload script. In a
 * plain browser `window.ddWallboardDesktop` is undefined.
 */
export interface DesktopBridge {
  /** Whether the app starts when the user signs in to the computer. */
  getAutoStart(): Promise<boolean>;
  setAutoStart(enabled: boolean): Promise<void>;
  /** Keep the display from sleeping. The wall turns this on while a board is showing. */
  setKeepAwake(enabled: boolean): void;
  setFullScreen(enabled: boolean): void;
  quit(): void;
}

declare global {
  interface Window {
    ddWallboardDesktop?: DesktopBridge;
  }
}
