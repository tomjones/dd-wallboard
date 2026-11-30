/** IPC channel names shared by the main process and the preload script. */
export const IPC = {
  getAutoStart: 'ddw:get-auto-start',
  setAutoStart: 'ddw:set-auto-start',
  setKeepAwake: 'ddw:set-keep-awake',
  setFullScreen: 'ddw:set-full-screen',
  quit: 'ddw:quit',
} as const;
