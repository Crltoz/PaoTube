const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    startDownload: (data) => ipcRenderer.send('start-download', data),
    onDownloadProgress: (callback) => ipcRenderer.on('download-progress', callback),
    onDownloadComplete: (callback) => ipcRenderer.on('download-complete', callback),
    onDownloadError: (callback) => ipcRenderer.on('download-error', callback),
    onDownloadLog: (callback) => ipcRenderer.on('download-log', callback),
    openFileFolder: (filePath) => ipcRenderer.send('open-file-folder', filePath),
    closeApp: () => ipcRenderer.send('window-close'),
    minimizeApp: () => ipcRenderer.send('window-minimize'),
    syncChrome: () => ipcRenderer.invoke('sync-chrome'),
    checkSyncStatus: () => ipcRenderer.invoke('check-sync-status')
});
