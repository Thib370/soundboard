const { app, BrowserWindow, ipcMain, dialog, globalShortcut, session, desktopCapturer, Tray, Menu, nativeImage, shell } = require('electron');
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { TeamsConnector: Teams } = require('./connectors/teams.js');
const voice = require('./voice.js'), { createRouter } = require('./router.js');
const { startBridge } = require('./bridge.js');
const { setupProne } = require('./prone.js'), { setupPads } = require('./pads.js');
app.setAppUserModelId('DAMY');
const { setupTray } = require('./src/controllers/tray.js'), { setupDashboard } = require('./src/controllers/dashboard.js');
const { createServices } = require('./src/models/services.js'), { createGithub } = require('./src/models/github.js'), { AlertStore } = require('./src/models/alerts.js');
let trayCtl = null, dash = null; const alerts = new AlertStore(); let teamsLast = { state: 'disconnected', detail: '' };
const HIDDEN = process.argv.includes('--hidden'); // started by Windows login: stay in the tray
let bridge = null;
let win, popup = null, popupTimer = null, lastPopup = 0; const data = () => app.getPath('userData');
const cfgFile = () => path.join(data(), 'config.json'), soundsDir = () => path.join(data(), 'sounds'), exe = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp', ytdlp = () => path.join(data(), exe);
const load = () => {
  let c; try { c = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') { try { fs.renameSync(cfgFile(), cfgFile().replace(/\.json$/, '') + '.corrupt-' + Date.now() + '.json'); } catch {} } c = {}; }
  if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
  if (!Array.isArray(c.sounds)) c.sounds = []; c.sounds = c.sounds.filter(s => s && typeof s.id === 'string' && typeof s.path === 'string');
  if (!c.settings || typeof c.settings !== 'object') c.settings = {}; return c;
};
const saveCfg = cfg => { fs.mkdirSync(data(), { recursive: true }); const t = cfgFile() + '.tmp'; fs.writeFileSync(t, JSON.stringify(cfg, null, 1)); fs.renameSync(t, cfgFile()); };
const okPath = p => { if (typeof p !== 'string') return false; const r = path.resolve(p); return r.startsWith(path.resolve(soundsDir()) + path.sep) || picked.has(r) || load().sounds.some(s => path.resolve(s.path) === r); };
const picked = new Set();
const run = (cmd, args) => new Promise((res, rej) => { const p = spawn(cmd, args); const to = setTimeout(() => p.kill(), 120000); p.on('close', () => clearTimeout(to)); let o = '', e = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d); p.on('error', rej); p.on('close', c => c === 0 ? res(o) : rej(new Error(e.trim().split('\n').pop() || 'exit ' + c))); });
async function ensureYtdlp(force) {
  if (!force && fs.existsSync(ytdlp())) return;
  const r = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + (process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'), { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('yt-dlp download failed: ' + r.status);
  fs.mkdirSync(data(), { recursive: true }); fs.writeFileSync(ytdlp(), Buffer.from(await r.arrayBuffer()), { mode: 0o755 });
}
function registerHotkeys(sounds) {
  globalShortcut.unregisterAll(); if (popup) popupKeys(true); if (trayCtl) trayCtl.registerHotkey();
}
// ---- Teams mention popup (approve / cancel) ----
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);
let pending = null;
function popupKeys(on) { for (const k of ['Control+Alt+Return', 'Control+Alt+Backspace']) globalShortcut.unregister(k);
  /* global hotkeys removed on purpose: nothing is captured while other software has focus (opt-in later) */ }
function closePopup() { clearTimeout(popupTimer); popupKeys(false); pending = null; if (popup && !popup.isDestroyed()) popup.close(); popup = null; send('teams-popup', false); }
function choose(id) { const p = pending; closePopup(); if (!p) return; send('teams-log', { t: Date.now(), msg: id ? 'Approved: ' + (p.replies.find(r => r.id === id) || {}).name : 'Cancelled', who: p.speaker }); if (id) send('play', id); }
function showPopup(men) {
  send('teams-log', { t: Date.now(), msg: men.text, who: men.speaker, kind: 'mention' }); // always logged, even if no popup is shown
  alerts.add({ source: 'teams', level: 'warn', text: String(men.text || ''), who: men.speaker }); dash && dash.push();
  const cfg = load(), t = cfg.teams || {};
  if (pending || Date.now() - lastPopup < (t.cooldown ?? 30) * 1000) return;
  lastPopup = Date.now();
  const replies = (cfg.sounds || []).filter(s => (s.folder || '') === (t.replyFolder || '')).slice(0, 4).map(s => ({ id: s.id, name: s.name }));
  pending = { ...men, replies };
  try {
    const { screen } = require('electron'), wa = screen.getPrimaryDisplay().workArea;
    const w = popup = new BrowserWindow({ width: 380, height: 120 + replies.length * 40, x: wa.x + wa.width - 400, y: wa.y + wa.height - 160 - replies.length * 40, frame: false, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, show: false, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
    w.setAlwaysOnTop(true, 'screen-saver'); w.loadFile('popup.html');
    const data0 = { ...pending, timeout: t.timeout ?? 15 };
    w.webContents.once('did-finish-load', () => { if (w.isDestroyed() || popup !== w) return; w.webContents.send('popup-data', data0); w.showInactive(); });
    popupKeys(true); popupTimer = setTimeout(() => choose(null), (t.timeout ?? 15) * 1000); send('teams-popup', true);
  } catch (e) { closePopup(); }
}
const teams = new Teams((ev, d) => { if (ev === 'status') { teamsLast = d || teamsLast; send('teams-status', d); dash && dash.push(); } else if (ev === 'mention') showPopup(d); else if (ev === 'call') { teams.lastCall = d; send('teams-call', d); } });
teams.cfgProvider = () => ({ ...(load().teams || {}), endpoint: 'http://127.0.0.1:9222', mode: 'bridge' });
const { Assistant } = require('./assistant.js'), { yesNo } = require('./voice.js');
const assistant = new Assistant({ file: path.join(data(), 'assistant.json'), speak: t => voice.speak(t), listen: () => send('voice-listen'), notify: (k, d) => send('as-update', k, d), yesNo });
const router = createRouter({ agent: assistant,  getConnector: () => teams, speak: t => voice.speak(t), play: id => send('play', id), stop: () => send('stop'), sounds: () => load().sounds || [], status: s => { send('voice-status', s); try { fs.appendFileSync(path.join(data(), 'voice.log'), new Date().toISOString() + ' ' + s.state + ' ' + (s.msg || s.text || '') + '\n'); } catch {} }, model: (load().teams || {}).model, listen: () => send('voice-listen'), brief: () => runBrief(), micMute: v => send('mic-mute', v), llmUrl: () => (load().voice || {}).ollamaUrl });
let aiAbortAt = 0, trainer = null;
async function voiceAudio(buf) {
  const started = Date.now();
  try {
    const f = path.join(app.getPath('temp'), 'sb-voice-' + Date.now() + '.wav'); fs.writeFileSync(f, Buffer.from(buf));
    send('voice-status', { state: 'thinking', msg: 'Transcribing…' });
    const text = await voice.transcribe(data(), f, (trainer ? trainer.settings().lang : 'en'), router.isPending() ? 'yes, no, oui, non, ok, cancel, annule, send, envoie.' : 'Names: ' + (load().sounds || []).map(s => s.name).slice(0, 30).join(', ') + ', Guignols, Daily meeting.', router.isPending()); fs.unlink(f, () => {});
    if (!text) return send('voice-status', { state: 'idle', msg: 'Heard nothing' });
    if (trainer && trainer.settings().voiceprint && trainer.enrolled()) { const s = await trainer.verify(f).catch(() => null); if (s !== null && s < trainer.settings().threshold) { send('voice-status', { state: 'idle', msg: 'Voice not recognized (' + s.toFixed(2) + '), ignored' }); return; } }
    if (aiAbortAt > started) return send('voice-status', { state: 'idle', msg: 'Cancelled' });
    await router.handleText(text);
  } catch (e) { send('voice-status', { state: 'idle', msg: 'Voice error: ' + e.message.slice(0, 100) }); }
}
const { summarize } = require('./brief.js');
// Join a meeting and play one sample, only after Damy approves in a native dialog (nothing reaches a call without approval).
let joinBusy = false;
const jlog = s => { try { require('fs').appendFileSync(require('path').join(app.getPath('userData'), 'join.log'), new Date().toISOString() + ' ' + s + '\n'); } catch {} };
async function joinAndPlay(c) {
  if (joinBusy) return; joinBusy = true;
  try {
    const name = ((load().sounds || []).find(s => s.id === c.id) || {}).name || c.id;
    // consent = the explicit --yes of the caller (join-daily.js), no dialog
    send('teams-log', { t: Date.now(), msg: 'Joining ' + c.title + '…' }); jlog('start ' + c.title);
    const res = await teams.join(c.title); jlog('join: ' + res); send('teams-log', { t: Date.now(), msg: res });
    setTimeout(() => send('play', c.id), c.delay * 1000);
    if (c.leaveAfter) setTimeout(async () => { try { send('teams-log', { t: Date.now(), msg: await teams.leave() }); } catch (e) { send('teams-log', { t: Date.now(), msg: 'Could not leave: ' + e.message + ' (leave by hand)' }); } }, (c.delay + c.leaveAfter) * 1000);
  } catch (e) { jlog('FAILED ' + e.message); send('teams-log', { t: Date.now(), msg: 'Join failed: ' + e.message.slice(0, 120) }); }
  finally { joinBusy = false; }
}
let briefBusy = false;
async function runBrief() {
  if (briefBusy) return; briefBusy = true; send('teams-brief', { busy: true });
  try { const b = await teams.brief(); send('teams-brief', { ...b, summarizing: !!(b.unread && b.unread.length) }); const s = await summarize(b, (load().teams || {}).model); send('teams-brief', { ...b, summary: s, summarizing: false }); }
  catch (e) { send('teams-brief', { at: Date.now(), unread: null, meetings: null, note: e.message.slice(0, 120) }); }
  finally { briefBusy = false; }
}
// ---- Background services + dashboard (src/models, src/controllers) ----
const slog = s => { try { const f = path.join(data(), 'services.log'); try { if (fs.statSync(f).size > 1e6) fs.renameSync(f, f + '.1'); } catch {} fs.appendFileSync(f, new Date().toISOString() + ' ' + s + '\n'); } catch {} };
// gh runs in WSL with its own stored login (args passed positionally, never through a shell string).
const xf = (cmd, args) => new Promise((res, rej) => require('child_process').execFile(cmd, args, { windowsHide: true, timeout: 30000, maxBuffer: 4e6 }, (e, o, err) => e ? rej(new Error(String(err || e.message))) : res(String(o))));
let ghPath = null; // absolute path of gh inside WSL (resolved once through a login shell)
const gh = async args => { if (process.platform !== 'win32') return xf('gh', args);
  if (!ghPath) { ghPath = (await xf('wsl.exe', ['-e', 'bash', '-lc', 'command -v gh'])).trim().split('\n').pop(); if (!/^\/[\w./-]+$/.test(ghPath)) { ghPath = null; throw new Error('gh not found in WSL'); } }
  return xf('wsl.exe', ['-e', ghPath, ...args]); };
function startDashboard() {
  const dcfg = () => load().dashboard || {};
  const services = createServices({ cfg: () => dcfg().services || {}, log: slog });
  const github = createGithub({ run: gh, repos: () => Array.isArray(dcfg().repos) ? dcfg().repos : [] });
  dash = setupDashboard({ ipcMain, send, services, github, alerts, log: slog, teamsState: () => teamsLast, bridgeInfo: () => bridge && bridge.info(),
    proneStatus: async () => { const r = await fetch('http://127.0.0.1:8000/api/status', { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('status ' + r.status); return r.json(); },
    openExternal: u => shell.openExternal(u),
    actions: { teamsBrief: () => runBrief(), stopAll: () => send('stop'), autostartOn: () => trayCtl.setAutostart(true), autostartOff: () => trayCtl.setAutostart(false), autostart: () => trayCtl.autostart() } });
  dash.start(); slog('DAMY started' + (HIDDEN ? ' (hidden)' : ''));
}
function findChrome() {
  const L = process.env.LOCALAPPDATA || '', P = process.env.ProgramFiles || 'C:\\Program Files', X = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const c = [P + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', L + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', X + '\\Microsoft\\Edge\\Application\\msedge.exe', P + '\\Microsoft\\Edge\\Application\\msedge.exe', P + '\\Google\\Chrome\\Application\\chrome.exe', L + '\\Google\\Chrome\\Application\\chrome.exe', X + '\\Google\\Chrome\\Application\\chrome.exe'];
  return c.find(p => fs.existsSync(p));
}
if (process.argv.includes('--relaunched')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500); // let the old instance release the single-instance lock
const gotLock = app.requestSingleInstanceLock(); if (!gotLock) app.quit();
app.on('second-instance', () => { if (trayCtl) trayCtl.show(); else if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  if (!gotLock) return; voice.configure(data(), () => ({ ...(load().voice || {}), engine: trainer ? trainer.settings().engine : 'turbo' }));
  trainer = require('./train.js').create({ dir: path.join(data(), 'training'),
    engines: { list: () => voice.engineList(data()), run: (e, f, lang, h) => voice.engineRun(e, data(), f, lang, h) },
    embed: async f => { const r = await fetch('http://127.0.0.1:8795/embed', { method: 'POST', body: fs.readFileSync(f), signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('voice print model unavailable'); return (await r.json()).embedding; } });
  voice.setPersonal(t => trainer.apply(t), () => trainer.hint()); voice.startServer(data(), (load().voice || {}).node).then(s => jlog('speech service: ' + s)); voice.startWhisper(data()).then(s => jlog('whisper turbo: ' + s));
  const bf = () => path.join(data(), 'bridge.json');
  bridge = startBridge({
    getCfg: () => { try { return { bridge: JSON.parse(fs.readFileSync(bf(), 'utf8')) }; } catch { return {}; } },
    saveCfg: c => { fs.mkdirSync(data(), { recursive: true }); const t = bf() + '.tmp'; fs.writeFileSync(t, JSON.stringify(c.bridge, null, 1)); fs.renameSync(t, bf()); },
    validId: id => load().sounds.some(s => s.id === id),
    onCommand: c => c.t === 'stop' ? send('stop') : c.t === 'micmute' ? send('mic-mute', !!c.muted) : c.t === 'ret' ? send('ret', c.id, !!c.on) : c.t === 'apps' ? send('apps-refresh') : c.t === 'levels' ? send('levels-sub', !!c.on) : c.t === 'set' ? send('mix-set', c) : c.t === 'arrow' ? send('mix-arrow', c.id, !!c.on) : c.t === 'voice' ? router.handleText(c.text) : c.t === 'leave' ? teams.leave().then(r => send('teams-log', { t: Date.now(), msg: r }), e => send('teams-log', { t: Date.now(), msg: 'Leave failed: ' + e.message })) : c.t === 'mute' ? teams.setMute(c.muted).then(r => send('teams-log', { t: Date.now(), msg: r }), e => send('teams-log', { t: Date.now(), msg: 'Mute failed: ' + e.message })) : c.t === 'brief' ? runBrief() : c.t === 'join' ? joinAndPlay(c) : send('play', c.id),
  });
  ipcMain.on('voice-audio', (_, buf) => voiceAudio(buf));
  ipcMain.handle('tr', async (_, k, a = {}) => {
    switch (k) {
      case 'sentences': return trainer.sentences();
      case 'save': return trainer.save({ lang: a.lang, text: a.text, wav: a.wav, peak: a.peak, zcr: a.zcr });
      case 'records': return trainer.records().slice(-40).reverse();
      case 'scores': return trainer.scores();
      case 'compare': return trainer.compare();
      case 'settings': return trainer.settings();
      case 'setSettings': return trainer.setSettings({ ...(typeof a.engine === 'string' ? { engine: a.engine } : {}), ...(['en', 'fr', 'auto'].includes(a.lang) ? { lang: a.lang } : {}), ...(typeof a.voiceprint === 'boolean' ? { voiceprint: a.voiceprint } : {}), ...(typeof a.threshold === 'number' ? { threshold: Math.max(0.1, Math.min(0.9, a.threshold)) } : {}) });
      case 'engines': return voice.engineList(data());
      case 'glossary': return trainer.glossary();
      case 'setGlossary': return trainer.setGlossary(a.g);
      case 'remove': return trainer.remove(String(a.id));
      case 'clear': return trainer.clear();
      case 'export': { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Export voice data to…' }); return r.canceled ? null : trainer.exportTo(r.filePaths[0]); }
      case 'enroll': return trainer.enroll();
      case 'enrolled': return trainer.enrolled();
      case 'selfScores': return trainer.selfScores();
    }
    throw new Error('unknown');
  });
  // Apps playing sound + per-app output routing (NirSoft SoundVolumeView, sha256-checked).
  const SVV = path.join(__dirname, 'tools', 'SoundVolumeView.exe'), SVV_SHA = 'b5af5bd60f7a29af8cb4d8a566382b90f0fe07cac97228d218cb913f3382d647';
  const svv = args => new Promise((res, rej) => { if (require('crypto').createHash('sha256').update(fs.readFileSync(SVV)).digest('hex') !== SVV_SHA) return rej(new Error('SoundVolumeView hash mismatch')); require('child_process').execFile(SVV, args, { windowsHide: true, timeout: 8000 }, e => e ? rej(e) : res()); });
  const csv = t => { const rows = []; let r = [], f = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f.replace(/\r$/, '')); rows.push(r); r = []; f = ''; } else f += c; } if (f || r.length) { r.push(f); rows.push(r); } return rows; };
  ipcMain.handle('apps', async (_, m, a = {}) => {
    if (process.platform !== 'win32') return { apps: [], devices: [] };
    if (m === 'vol' || m === 'mute') {
      const t = a.kind === 'app' ? a.exe : a.kind === 'out' ? 'out' : '', sc = await ipcMain._apps();
      const it = a.kind === 'app' ? sc.apps.find(x => x.exe.toLowerCase() === String(a.exe).toLowerCase()) : sc.devices.find(x => x.def);
      if (!it || !t) throw new Error('unknown target');
      if (m === 'vol') { const v = Math.max(0, Math.min(100, Math.round(+a.v))); if (!Number.isFinite(v)) throw new Error('bad volume'); await svv(['/SetVolume', it.id, String(v)]); }
      else await svv([a.on ? '/Mute' : '/Unmute', it.id]);
      return true;
    }
    return ipcMain._apps();
  });
  ipcMain._apps = async () => {
    const f = path.join(app.getPath('temp'), 'svv-' + process.pid + '.csv'); await svv(['/scomma', f]);
    const rows = csv(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); fs.unlink(f, () => {}); const h = rows[0], ix = n => h.indexOf(n), seen = new Set(), apps = [], devices = [];
    for (const r of rows.slice(1)) { if (r.length < h.length) continue;
      if (r[ix('Type')] === 'Device' && r[ix('Direction')] === 'Render' && r[ix('Device State')] === 'Active') devices.push({ id: r[ix('Command-Line Friendly ID')], name: r[ix('Name')] + ' (' + r[ix('Device Name')] + ')', def: !!r[ix('Default')], vol: Math.round(parseFloat(r[ix('Volume Percent')]) || 0), muted: r[ix('Muted')] === 'Yes' });
      else if (r[ix('Type')] === 'Application' && r[ix('Direction')] === 'Render' && r[ix('Process Path')]) { const exe = path.win32.basename(r[ix('Process Path')]); if (/^electron\.exe$/i.test(exe) && /soundboard/i.test(r[ix('Process Path')])) continue; const act = r[ix('Device State')] === 'Active', row = { name: r[ix('Name')], exe, active: act, dev: r[ix('Device Name')], id: r[ix('Command-Line Friendly ID')], vol: Math.round(parseFloat(r[ix('Volume Percent')]) || 0), muted: r[ix('Muted')] === 'Yes' }; if (seen.has(exe.toLowerCase())) { const o = apps.find(x => x.exe.toLowerCase() === exe.toLowerCase()); if (act && !o.active) Object.assign(o, row); continue; } seen.add(exe.toLowerCase()); apps.push(row); } }
    return { apps, devices };
  };
  ipcMain.handle('as', async (_, m, a = {}) => {
    switch (m) {
      case 'active': assistant.tabActive = !!a.on; return true;
      case 'cfg': { const c = assistant.cfg(); return { ...c, password: c.password ? '***' : '' }; }
      case 'trust': assistant.trust = !!a.on; return assistant.trust;
      case 'stopAll': { aiAbortAt = Date.now(); try { voice.stopSpeaking(); router.cancel(); send('voice-abort'); } catch {} return assistant.stopAll(); }
      case 'setCfg': { const o = {}; for (const k of ['speak', 'autoListen']) if (typeof a[k] === 'boolean') o[k] = a[k]; assistant.setCfg(o); return true; }
      case 'status': return { ...(await assistant.status()), sid: assistant.sid };
      case 'sessions': return assistant.sessions();
      case 'models': return assistant.models();
      case 'create': return assistant.create();
      case 'use': return assistant.use(a.sid);
      case 'rename': return assistant.rename(a.sid, a.title);
      case 'archive': return assistant.archive(a.sid);
      case 'compact': return assistant.compact(a.sid);
      case 'model': return assistant.setModel(a.sid, a.id, a.providerID);
      case 'agent': return assistant.setAgent(a.sid, a.agent);
      case 'prompt': return assistant.handle(String(a.text || '').slice(0, 20000));
      case 'interrupt': return assistant.interrupt(a.sid);
      case 'poll': return assistant.poll(a.sid);
      case 'perm': if (assistant.pend && assistant.pend.id === a.rid) assistant.pend = null; return assistant.permReply(a.sid, a.rid, a.decision, a.confirmPhysical === true);
      case 'form': assistant.pend = null; return a.cancel ? assistant.formCancel(a.sid, a.fid) : assistant.formReply(a.sid, a.fid, a.answer);
    }
    throw new Error('unknown');
  });
  ipcMain.on('voice-silence', () => router.cancel());
  ipcMain.on('voice-text', (_, t) => router.handleText(String(t).slice(0, 500)));
  ipcMain.on('bridge-push', (_, s) => bridge && bridge.push(s));
  ipcMain.handle('bridge-info', () => bridge.info());
  ipcMain.handle('bridge-rotate', () => bridge.rotate());
  ipcMain.handle('bridge-allow', (_, o) => bridge.allowOrigin(String(o).trim()));
  ipcMain.handle('teams-brief', () => { runBrief(); return true; });
  ipcMain.handle('teams-connect', (_, c) => { teams.manual = true; return teams.connect(c); });
  ipcMain.handle('teams-disconnect', () => teams.disconnect());
  ipcMain.handle('app-restart', () => { app.relaunch({ args: process.argv.slice(1).filter(a => a !== '--relaunched').concat('--relaunched') }); app.quit(); return true; });
  ipcMain.handle('teams-config', (_, c) => { if (teams.cfg) teams.cfg = { ...teams.cfg, ...c }; });
  ipcMain.handle('teams-launch', () => { const exe = findChrome(); if (!exe) throw new Error('No Brave, Edge or Chrome found'); spawn(exe, ['--remote-debugging-port=9222', '--user-data-dir=' + path.join(data(), 'chrome-teams'), 'https://teams.microsoft.com'], { detached: true, stdio: 'ignore' }).unref(); return true; });
  ipcMain.on('popup-choice', (_, id) => choose(id));
  win = new BrowserWindow({ width: 680, height: 900, autoHideMenuBar: true, title: 'DAMY', show: !HIDDEN, webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false } });
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 2) jlog('renderer error: ' + msg + ' (' + String(src).split('/').pop() + ':' + line + ')'); });
  // Headset level: capture what the default output plays (loopback) so the Headphones bar shows real activity.
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => { desktopCapturer.getSources({ types: ['screen'] }).then(s => cb({ video: s[0], audio: 'loopback' }), () => cb({})); });
  setupProne({ getWin: () => win, load, saveCfg, bridge: () => bridge, send });
  const pads = setupPads({ getWin: () => win, load, saveCfg, send });
  trayCtl = setupTray({ app, Tray, Menu, nativeImage, globalShortcut, getWin: () => win, onStop: () => send('stop'), onHome: () => send('prone-tab', 'home'), log: slog });
  trayCtl.create(); trayCtl.attach(win); win.on('closed', () => app.quit());
  startDashboard();
  ipcMain.handle('pad-new', () => { pads.open(load().settings.folder || '*'); return true; });
  win.loadFile('index.html');
  win.webContents.on('did-finish-load', () => setTimeout(() => win.webContents.executeJavaScript('window.startLoop && window.startLoop()', true).catch(() => {}), 1500));
  ipcMain.on('bridge-levels', (_, o) => bridge && bridge.pushLevels(o));
  ipcMain.handle('load', () => load());
  ipcMain.handle('save', (_, cfg) => { if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.sounds)) throw new Error('Invalid config'); saveCfg(cfg); registerHotkeys(cfg.sounds); });
  ipcMain.handle('read', (_, p) => { if (!okPath(p)) throw new Error('File not allowed'); const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
  ipcMain.handle('pick', async () => { const r = (await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'webm'] }] })).filePaths; r.forEach(p => picked.add(path.resolve(p))); return r; });
  ipcMain.handle('import-url', async (_, url) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('Invalid URL');
    await ensureYtdlp(); fs.mkdirSync(soundsDir(), { recursive: true });
    const id = Date.now().toString(36), tpl = path.join(soundsDir(), id + '.%(ext)s');
    const title = (await run(ytdlp(), ['--no-playlist', '-f', 'bestaudio[ext=m4a]/bestaudio', '--match-filter', 'duration<600', '--print', 'title', '--no-simulate', '-o', tpl, url])).trim().split('\n')[0];
    const f = fs.readdirSync(soundsDir()).find(x => x.startsWith(id + '.')); if (!f) throw new Error('Download failed');
    return { path: path.join(soundsDir(), f), name: title };
  });
  ipcMain.handle('save-recording', (_, buf) => { if (!buf || buf.byteLength > 40e6) throw new Error('Recording too large'); fs.mkdirSync(soundsDir(), { recursive: true }); const p = path.join(soundsDir(), 'rec-' + Date.now().toString(36) + '.webm'); fs.writeFileSync(p, Buffer.from(buf)); return p; });
  ipcMain.handle('update-ytdlp', async () => { await ensureYtdlp(true); return true; });
  registerHotkeys(load().sounds || []);
});
app.on('before-quit', () => { try { voice.stopServer(); } catch {} try { teams.disconnect(); } catch {} try { bridge && bridge.stop(); } catch {} });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (!trayCtl || trayCtl.isQuitting()) app.quit(); });
