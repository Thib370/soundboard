// Detachable sound pads: small always-on-top, non-focus-stealing windows with the samples of one folder. Playing goes through the main window's engine.
const { BrowserWindow, ipcMain, app } = require('electron');
const path = require('path');
const folderOk = f => typeof f === 'string' && f.length <= 80;

function setupPads({ getWin, load, saveCfg, send }) {
  const pads = new Map(); let quitting = false, timer = null; app.on('before-quit', () => { quitting = true; });
  const persist = () => { if (quitting) return; const c = load(); c.pads = [...pads.values()].filter(w => !w.isDestroyed()).map(w => ({ folder: w._folder, ...w.getBounds() })); saveCfg(c); };
  const later = () => { clearTimeout(timer); timer = setTimeout(persist, 400); };
  function open(folder, b = {}) {
    const w = new BrowserWindow({ width: b.width || 300, height: b.height || 360, x: b.x, y: b.y, minWidth: 180, minHeight: 120, frame: false, alwaysOnTop: true, focusable: false, show: false, autoHideMenuBar: true, title: 'Soundboard pad',
      webPreferences: { preload: path.join(__dirname, 'preload-pad.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    w._folder = folderOk(folder) ? folder : '*'; w.setAlwaysOnTop(true, 'screen-saver'); w.loadFile('pad.html');
    w.once('ready-to-show', () => w.showInactive());
    pads.set(w.id, w); w.on('move', later); w.on('resize', later);
    w.on('closed', () => { pads.delete(w.id); persist(); });
    persist(); return w;
  }
  const own = e => { const w = BrowserWindow.fromWebContents(e.sender); return w && pads.has(w.id) ? w : null; };
  ipcMain.handle('pad-open', (_, folder) => { open(folder); return true; });
  ipcMain.handle('pad-data', e => { const w = own(e); if (!w) return null; const c = load(); return { folder: w._folder, folders: c.folders || [], sounds: (c.sounds || []).map(s => ({ id: s.id, name: s.name, folder: s.folder || '' })) }; });
  ipcMain.on('pad-folder', (e, f) => { const w = own(e); if (w && folderOk(f)) { w._folder = f; persist(); } });
  ipcMain.on('pad-play', (e, id) => { if (own(e) && typeof id === 'string' && load().sounds.some(s => s.id === id)) send('play', id); });
  ipcMain.on('pad-close', e => { const w = own(e); if (w) w.close(); });
  ipcMain.on('pad-collapse', e => { const w = own(e); if (!w) return; const b = w.getBounds(); if (w._prev) { w.setMinimumSize(180, 120); w.setBounds({ ...b, height: w._prev }); w._prev = 0; } else { w._prev = b.height; w.setMinimumSize(180, 30); w.setBounds({ ...b, height: 34 }); } });
  ipcMain.on('pad-stop', e => { if (own(e)) send('stop'); });
  // restore saved pads once the main window exists
  for (const p of (load().pads || []).slice(0, 8)) open(p.folder, p);
  const main = getWin(); main && main.on('closed', () => { quitting = true; pads.forEach(w => { try { w.destroy(); } catch {} }); });
  return { open };
}
module.exports = { setupPads };
