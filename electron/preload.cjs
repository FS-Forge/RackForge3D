const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rackforgeDesktop', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadAndInstall: (assetUrl, assetName) =>
    ipcRenderer.invoke('updater:download-and-install', { assetUrl, assetName }),
  openReleasesPage: (url) => ipcRenderer.invoke('updater:open-releases', url),
  onUpdateProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },
});
