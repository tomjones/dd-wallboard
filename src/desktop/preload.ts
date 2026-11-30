/**
 * Runs in the sandboxed page before the web app. It exposes the small
 * DesktopBridge as window.ddWallboardDesktop and nothing else.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '../shared/desktop';
import { IPC } from './ipc';

const bridge: DesktopBridge = {
  getAutoStart: () => ipcRenderer.invoke(IPC.getAutoStart) as Promise<boolean>,
  setAutoStart: async (enabled) => {
    await ipcRenderer.invoke(IPC.setAutoStart, enabled === true);
  },
  setKeepAwake: (enabled) => ipcRenderer.send(IPC.setKeepAwake, enabled === true),
  setFullScreen: (enabled) => ipcRenderer.send(IPC.setFullScreen, enabled === true),
  quit: () => ipcRenderer.send(IPC.quit),
};

contextBridge.exposeInMainWorld('ddWallboardDesktop', bridge);
