const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pad', { data: () => ipcRenderer.invoke('pad-data'), folder: f => ipcRenderer.send('pad-folder', f), play: id => ipcRenderer.send('pad-play', id), stop: () => ipcRenderer.send('pad-stop') });
