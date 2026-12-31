// Controller: tray icon + menu, close-to-tray, start with Windows, global show/hide hotkey.
const HOTKEY = 'Control+Alt+D';
// 32x32 BGRA bitmap: blue disc with a white ring (no asset file needed). Pure, testable.
function iconBitmap(size = 32) {
  const b = Buffer.alloc(size * size * 4), c = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - c, y - c), i = (y * size + x) * 4;
    if (d > c + 0.5) continue;
    const ring = d > c - 3, dot = d < c * 0.35;
    const [r, g, bl] = ring || dot ? [255, 255, 255] : [37, 99, 235];
    b[i] = bl; b[i + 1] = g; b[i + 2] = r; b[i + 3] = 255;
  }
  return b;
}
function loginArgs(app, isPackaged) { return isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden']; }

function setupTray({ app, Tray, Menu, nativeImage, globalShortcut, getWin, onStop = () => {}, onHome = () => {}, log = () => {} }) {
  let quitting = false, tray = null;
  const win = () => { const w = getWin(); return w && !w.isDestroyed() ? w : null; };
  const show = () => { const w = win(); if (!w) return; if (w.isMinimized()) w.restore(); w.show(); w.focus(); };
  const toggle = () => { const w = win(); if (!w) return; if (w.isVisible() && w.isFocused()) w.hide(); else show(); };
  const login = () => ({ path: process.execPath, args: loginArgs(app, app.isPackaged) });
  const autostart = () => { try { return !!app.getLoginItemSettings(login()).openAtLogin; } catch { return false; } };
  const setAutostart = on => { app.setLoginItemSettings({ openAtLogin: !!on, ...login() }); log('autostart ' + (on ? 'on' : 'off')); menu(); };
  const quit = () => { quitting = true; app.quit(); };
  function menu() {
    if (!tray) return;
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show / hide DAMY  (Ctrl+Alt+D)', click: toggle },
      { label: 'Home', click: () => { show(); onHome(); } },
      { label: 'Stop all sounds', click: onStop },
      { type: 'separator' },
      { label: 'Start with Windows', type: 'checkbox', checked: autostart(), click: i => setAutostart(i.checked) },
      { type: 'separator' },
      { label: 'Quit DAMY', click: quit },
    ]));
  }
  function attach(w) {
    // Closing the window hides it; the app keeps running in the tray (Quit from the tray menu).
    w.on('close', e => { if (!quitting) { e.preventDefault(); w.hide(); } });
  }
  function create() {
    tray = new Tray(nativeImage.createFromBitmap(iconBitmap(), { width: 32, height: 32 }));
    tray.setToolTip('DAMY'); tray.on('click', toggle); tray.on('double-click', show); menu();
  }
  const registerHotkey = () => { try { if (!globalShortcut.isRegistered(HOTKEY) && !globalShortcut.register(HOTKEY, toggle)) log('hotkey ' + HOTKEY + ' busy'); } catch (e) { log('hotkey: ' + e.message); } };
  app.on('before-quit', () => { quitting = true; });
  return { create, attach, show, toggle, quit, registerHotkey, autostart, setAutostart, isQuitting: () => quitting, destroy: () => tray && tray.destroy() };
}
module.exports = { setupTray, iconBitmap, loginArgs, HOTKEY };
