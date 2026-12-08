const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, ...args) => cb(...args));

contextBridge.exposeInMainWorld('api', {
  pickPdf: () => ipcRenderer.invoke('pdf:pick'),
  readPdf: (filePath) => ipcRenderer.invoke('pdf:read', filePath),
  initialPdf: () => ipcRenderer.invoke('pdf:initial'),
  dict: (source, word) => ipcRenderer.invoke('dict:fetch', source, word),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onOpenPath: on('open-path'),
  onMenuOpen: on('menu:open'),
  onZoomIn: on('menu:zoom-in'),
  onZoomOut: on('menu:zoom-out'),
  onZoomFit: on('menu:zoom-fit'),
});
