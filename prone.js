// PROne tab: embeds the PROne web site (LAN / Tailscale URLs with fallback) in a sandboxed view under the app's tab bar.
const { WebContentsView, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('path');
const TABS = ['home', 'sb', 'prone'], KEYTAB = { 1: 'home', 2: 'sb', 3: 'prone' }, TAB_H = 34, DEFAULT_URLS = ['http://192.168.1.11'];
const origin = u => { try { return new URL(u).origin; } catch { return ''; } };
const clean = urls => [...new Set((Array.isArray(urls) ? urls : []).map(u => String(u).trim().replace(/\/+$/, '')).filter(u => /^https?:\/\/[\w.\-]+(:\d+)?$/.test(u)))].slice(0, 6);

function setupProne({ getWin, load, saveCfg, bridge, send }) {
  let view = null, detached = null, tab = 'home', st = { state: 'idle', url: '' };
  const cfg = () => { const c = load(); const p = c.prone || {}; return { c, urls: clean(p.urls).length ? clean(p.urls) : DEFAULT_URLS, active: p.active || '', route: p.route !== false }; };
  const origins = () => new Set(cfg().urls.map(origin));
  const push = () => send('prone-state', { ...st, tab, detached: !!detached, ...(() => { const x = cfg(); return { urls: x.urls, active: x.active, route: x.route }; })() });
  const layout = () => { const w = detached || getWin(), top = detached ? 0 : TAB_H; if (!view || !w || w.isDestroyed()) return; const [cw, ch] = w.getContentSize(); view.setBounds({ x: 0, y: top, width: cw, height: Math.max(0, ch - top) }); };
  const reachable = async u => { try { const r = await fetch(u + '/', { signal: AbortSignal.timeout(2500) }); return r.ok; } catch { return false; } };
  const errPage = (msg) => 'data:text/html;charset=utf-8,' + encodeURIComponent('<body style="font-family:system-ui;background:#16161a;color:#eee;text-align:center;padding-top:20vh"><h2>PROne unreachable</h2><p style="color:#9ca3af">' + msg.replace(/[<>&]/g, '') + '</p><p>Use the ⟳ button above to retry.</p></body>');

  async function open(force) {
    if (!view) return; const x = cfg(); st = { state: 'connecting', url: '' }; push();
    const order = force ? [force, ...x.urls.filter(u => u !== force)] : [x.active, ...x.urls.filter(u => u !== x.active)].filter(Boolean);
    let ok = ''; for (const u of order) { if (await reachable(u)) { ok = u; break; } }
    if (!ok) { st = { state: 'down', url: '' }; push(); view.webContents.loadURL(errPage('No PROne address answered: ' + x.urls.join(', '))); return; }
    x.urls.forEach(u => { try { bridge().allowOrigin(origin(u)); } catch {} });
    const token = bridge().info().token;
    st = { state: 'up', url: ok }; push();
    view.webContents.loadURL(ok + '/#/soundboard?sb=' + encodeURIComponent(token)).catch(() => {});
  }
  function ensureView() {
    if (view) return; const w = getWin();
    const ses = session.fromPartition('persist:prone');
    ses.setPermissionRequestHandler((wc, perm, cb, det) => cb(['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(perm) && origins().has(origin(det.requestingUrl || wc.getURL()))));
    ses.setPermissionCheckHandler((_wc, perm, o) => ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(perm) && origins().has(origin(o)));
    view = new WebContentsView({ webPreferences: { partition: 'persist:prone', sandbox: true, contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'prone-preload.js') } });
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url }) => { if (origins().has(origin(url))) wc.loadURL(url); else if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    wc.on('will-navigate', (e, url) => { if (url.startsWith('data:')) return; if (!origins().has(origin(url))) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
    wc.on('before-input-event', (e, i) => { const t = i.type === 'keyDown' && i.control && KEYTAB[i.key]; if (t) { e.preventDefault(); show(t); send('prone-tab', t); } });
    wc.on('render-process-gone', () => { st = { state: 'down', url: '' }; push(); });
    w.contentView.addChildView(view); layout(); w.on('resize', layout); w.on('closed', () => { if (detached && !detached.isDestroyed()) detached.destroy(); });
    open();
  }
  function detach() {
    ensureView(); if (detached) return detached.focus(); const w = getWin(); w.contentView.removeChildView(view);
    const pw = detached = new BrowserWindow({ width: 1000, height: 760, autoHideMenuBar: true, alwaysOnTop: true, title: 'PROne' });
    pw.contentView.addChildView(view); view.setVisible(true); layout(); pw.on('resize', layout);
    pw.on('closed', () => { detached = null; if (w.isDestroyed()) return; w.contentView.addChildView(view); view.setVisible(tab === 'prone'); layout(); push(); });
    push();
  }
  function show(t) { if (detached && t === 'prone') { detached.show(); detached.focus(); return; } tab = TABS.includes(t) ? t : 'sb'; if (tab === 'prone') ensureView(); if (view) { view.setVisible(tab === 'prone'); layout(); } if (tab !== 'prone') getWin().webContents.focus(); push(); }

  ipcMain.on('prone-route', e => { e.returnValue = cfg().route && !!view && e.sender === view.webContents; });
  ipcMain.on('prone-pcm', (e, d) => { if (!view || e.sender !== view.webContents || !d || !(d.l instanceof Float32Array) || !(d.r instanceof Float32Array) || d.l.length !== d.r.length || d.l.length > 16384 || !(d.sr >= 8000 && d.sr <= 96000)) return; send('prone-pcm', d); });
  ipcMain.handle('prone', async (_, m, a = {}) => {
    if (m === 'state') return { ...st, tab, urls: cfg().urls, active: cfg().active, route: cfg().route };
    if (m === 'tab') return show(a.tab);
    if (m === 'detach') return detach();
    if (m === 'reload') return open();
    if (m === 'use') { if (!cfg().urls.includes(a.url)) throw new Error('Unknown address'); const { c } = cfg(); c.prone = { ...(c.prone || {}), active: a.url }; saveCfg(c); return open(a.url); }
    if (m === 'set') { const { c } = cfg(); c.prone = { ...(c.prone || {}), urls: clean(a.urls), route: a.route !== false }; if (!c.prone.urls.length) c.prone.urls = DEFAULT_URLS; saveCfg(c); push(); return true; }
    if (m === 'stopAudio') { if (view) view.webContents.executeJavaScript('window.__sbStop && window.__sbStop()', true).catch(() => {}); return true; }
    throw new Error('Unknown action');
  });
  return { show, layout };
}
module.exports = { setupProne };
