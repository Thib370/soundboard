const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pad', { data: () => ipcRenderer.invoke('pad-data'), folder: f => ipcRenderer.send('pad-folder', f), play: id => ipcRenderer.send('pad-play', id), close: () => ipcRenderer.send('pad-close'), collapse: () => ipcRenderer.send('pad-collapse'), stop: () => ipcRenderer.send('pad-stop') });
