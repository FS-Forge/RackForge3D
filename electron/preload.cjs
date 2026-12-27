const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rackforgeDesktop', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  checkForUpdates: (opts) => ipcRenderer.invoke('updater:check', opts),
  downloadAndInstall: (payload) => ipcRenderer.invoke('updater:download-and-install', payload),
  resetToBundled: () => ipcRenderer.invoke('updater:reset-to-bundled'),
  openReleasesPage: (url) => ipcRenderer.invoke('updater:open-releases', url),
  readViewerTemplate: () => ipcRenderer.invoke('export:get-viewer-template'),
  onUpdateProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },
});
