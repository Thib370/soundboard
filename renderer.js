import { Engine } from './engine.js';
import { mountHome } from './views/home.js';
import { toWav, micConstraints } from './pcm.mjs';
const mark = () => { document.querySelectorAll('#grid .snd').forEach(d => { const p = d.querySelector('.play'), on = eng.isPlaying(p.dataset.id); p.classList.toggle('on', on); d.querySelector('.stopone').hidden = !on; }); document.querySelectorAll('#callPad .play').forEach(b => b.classList.toggle('on', eng.isPlaying(b.dataset.id))); };
const $ = id => document.getElementById(id), eng = new Engine(); eng.onChange = () => { mark(); pushState(); };
let cfg = { sounds: [], settings: {} };
const save = () => window.api.save(cfg), say = t => $('msg').textContent = t;
const fill = (sel, list, cur) => { sel.replaceChildren(new Option('Default', '')); list.forEach(d => sel.add(new Option(d.label || d.deviceId, d.deviceId))); if (cur && !list.some(d => d.deviceId === cur)) { sel.value = ''; say('A saved audio device is not available; using the default.'); } else sel.value = cur || ''; };
async function loadSound(s) { eng.setGain(s.id, s.gain ?? DEF_GAIN); try { await eng.decode(s.id, await window.api.read(s.path)); } catch (e) { say('Cannot load ' + s.name + ': ' + e.message); } }
const DEF_GAIN = 1.2; // default boost for sounds without a saved value
const cur = () => cfg.settings.folder ?? '*';           // '*' = all, '' = unsorted, else folder name
function tabs() {
  const t = $('tabs'); t.innerHTML = '';
  const mk = (label, val) => { const b = document.createElement('button'); b.textContent = label; b.className = 'tab' + (cur() === val ? ' on' : ''); b.onclick = () => { cfg.settings.folder = val; save(); render(); }; t.append(b); };
  mk('All (' + cfg.sounds.length + ')', '*'); mk('Unsorted (' + cfg.sounds.filter(s => !s.folder).length + ')', '');
  (cfg.folders ||= []).forEach(f => mk(f + ' (' + cfg.sounds.filter(s => s.folder === f).length + ')', f));
  const real = cur() !== '*' && cur() !== ''; $('fRen').disabled = $('fDel').disabled = !real;
  $('grid').classList.toggle('list', !!cfg.settings.list); $('view').textContent = cfg.settings.list ? 'Grid view' : 'List view';
}
function render() {
  tabs(); $('grid').innerHTML = '';
  const shown = cfg.sounds.filter(s => cur() === '*' || (s.folder || '') === cur());
  shown.forEach(s => {
    const i = cfg.sounds.indexOf(s);
    const d = document.createElement('div'); d.className = 'snd';
    const b = document.createElement('button'); b.className = 'play'; b.textContent = (i < 9 ? (i + 1) + '. ' : '') + s.name; b.onclick = () => eng.play(s.id); b.dataset.id = s.id; if (eng.isPlaying(s.id)) b.classList.add('on');
    const t = document.createElement('button'); t.className = 'stopone'; t.textContent = '■ stop'; t.hidden = !eng.isPlaying(s.id); t.onclick = () => eng.stop(s.id);
    const gl = document.createElement('label'); gl.className = 'gain'; const gv = document.createElement('em'); const g = document.createElement('input');
    g.type = 'range'; g.min = 0.2; g.max = 4; g.step = 0.1; g.value = s.gain ?? DEF_GAIN; gv.textContent = '×' + (+g.value).toFixed(1); eng.setGain(s.id, +g.value);
    g.oninput = () => { s.gain = +g.value; gv.textContent = '×' + s.gain.toFixed(1); eng.setGain(s.id, s.gain); }; g.onchange = () => save(); gl.append('boost ', g, gv);
    const mv = document.createElement('select'); mv.className = 'move'; mv.title = 'Move to folder';
    mv.innerHTML = '<option value="">No folder</option>' + cfg.folders.map(f => `<option>${f.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</option>`).join(''); mv.value = s.folder || '';
    mv.onchange = () => { s.folder = mv.value; save(); render(); };
    const rn = document.createElement('button'); rn.className = 'del'; rn.textContent = 'rename';
    rn.onclick = () => {
      const inp = document.createElement('input'); inp.className = 'rename'; inp.value = s.name; inp.maxLength = 80; b.replaceWith(inp); inp.focus(); inp.select();
      let done = false; const fin = ok => { if (done) return; done = true; const n = inp.value.trim(); if (ok && n) { s.name = n; save(); } render(); };
      inp.onkeydown = e => { if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); }; inp.onblur = () => fin(true);
    };
    const x = document.createElement('button'); x.className = 'del'; x.textContent = 'remove'; x.onclick = () => { if (!confirm('Remove "' + s.name + '" from the list?')) return; eng.forget(s.id); cfg.sounds.splice(cfg.sounds.indexOf(s), 1); save(); render(); };
    d.append(b, gl, t, mv, rn, x); $('grid').append(d);
  });
  if (!shown.length) $('grid').innerHTML = '<p class="hint">No sounds here.</p>';
}
async function addSound(name, path) { const s = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, path, folder: cur() === '*' ? '' : cur() }; await loadSound(s); cfg.sounds.push(s); await save(); render(); }
async function init() {
  cfg = await window.api.load(); cfg.settings ||= {}; cfg.folders ||= []; const st = cfg.settings;
  const { outputs, inputs } = await eng.devices();
  fill($('micOut'), outputs, st.micOut); fill($('monOut'), outputs, st.monOut); fill($('micIn'), inputs, st.micIn);
  $('warn').hidden = outputs.some(o => /cable|virtual/i.test(o.label));
  if (!st.micOut) { const v = outputs.find(o => /cable input/i.test(o.label)); if (v) { $('micOut').value = v.deviceId; st.micOut = v.deviceId; } }
  $('send').checked = !!st.send; $('monMode').value = st.monMode ?? (st.hear ? (st.mon === false ? 'voice' : 'both') : st.mon === false ? 'off' : 'sounds'); $('vol').value = st.vol ?? 0.8;
  eng.sendToMic = $('send').checked; eng.monitor = soundsHeard(); eng.setVolume(+$('vol').value);
  try { await eng.setMicSink($('micOut').value); await eng.setMonSink($('monOut').value); } catch (x) { say('Output device unavailable: ' + x.message); }
  for (const s of cfg.sounds) await loadSound(s);
  applyOut(); render(); tInit(); bridgeUi().catch(() => {}); pushState();
  if (T().autoStart === true) safeRun('bridge'); // Teams connects on demand by default
  // Real mic mix is ON by default (sent to the virtual mic only, never to the headphones); saved choice wins.
  $('mix').checked = st.mix !== false; 
  if ($('mix').checked || voiceHeard()) try { await mic(); } catch (x) { $('mix').checked = false; $('monMode').value = soundsHeard() ? 'sounds' : 'off'; eng.monitor = soundsHeard(); say('Mic off: ' + x.message); }
}
const upd = (k, v) => { cfg.settings[k] = v; save(); };
$('send').onchange = e => { eng.sendToMic = e.target.checked; upd('send', e.target.checked); };
const soundsHeard = () => ['sounds', 'both'].includes($('monMode').value), voiceHeard = () => ['voice', 'both'].includes($('monMode').value);
$('monMode').onchange = async e => { const old = cfg.settings.monMode ?? 'off'; eng.monitor = soundsHeard(); try { await mic(); upd('monMode', e.target.value); } catch (x) { say(x.message); e.target.value = old; eng.monitor = soundsHeard(); } };
$('vol').oninput = e => { eng.setVolume(+e.target.value); upd('vol', +e.target.value); };
$('micOut').onchange = async e => { try { await eng.setMicSink(e.target.value); upd('micOut', e.target.value); } catch (x) { say('Output unavailable: ' + x.message); } };
$('monOut').onchange = async e => { try { await eng.setMonSink(e.target.value); upd('monOut', e.target.value); } catch (x) { say('Output unavailable: ' + x.message); } };
$('micIn').onchange = async e => { upd('micIn', e.target.value); if ($('mix').checked || voiceHeard()) await mic(); };
const mic = () => eng.setMic($('mix').checked, voiceHeard(), $('micIn').value);
let micMuted = false;
const applyMute = () => { eng.setMicMute(micMuted, micMuted && $('muteHp').checked); const b = $('micMute'); b.textContent = micMuted ? '🔇 Mic: MUTED' : '🎤 Mic: live'; b.classList.toggle('on', micMuted); b.style.background = micMuted ? '#c0392b' : ''; b.style.color = micMuted ? '#fff' : '';  pushState(); };
$('micMute').onclick = () => { micMuted = !micMuted; applyMute(); };
$('muteHp').onchange = applyMute;
window.api.onMicMute && window.api.onMicMute(v => { micMuted = v === 'toggle' ? !micMuted : !!v; applyMute(); });
$('mix').onchange = async e => { try { await mic(); upd('mix', e.target.checked); } catch (x) { say(x.message); e.target.checked = false; } };
$('stop').onclick = () => eng.stopAll();
$('add').onclick = async () => { for (const p of await window.api.pick()) await addSound(p.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), p); };
$('imp').onclick = async () => { const u = $('url').value.trim(); if (!u) return; say('Downloading…'); try { const r = await window.api.importUrl(u); await addSound(r.name, r.path); $('url').value = ''; say('Added: ' + r.name); } catch (e) { say('Import failed: ' + e.message); } };
$('upd').onclick = async () => { say('Updating yt-dlp…'); try { await window.api.updateYtdlp(); say('yt-dlp updated'); } catch (e) { say(e.message); } };
// Record a new sample from: my microphone, audio from the PC, or everything I hear (max 60 s). Click again to stop.
let recCur = null;
async function recordFrom(src) {
  if (recCur) return recCur.stop();
  const btns = [...document.querySelectorAll('.rb')], mine = btns.find(b => b.dataset.src === src);
  let stream, note = '';
  try {
    const clone = () => { if (!window.loopStream || !window.loopStream.getAudioTracks().length) throw new Error('PC audio capture is not running (see the Audio from PC box)'); return new MediaStream(window.loopStream.getAudioTracks().map(t => t.clone())); };
    if (src === 'mic') { const id = $('micIn').value; stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    else if (src === 'pc') {
      try { const st = await navigator.mediaDevices.getDisplayMedia({ audio: { suppressLocalAudioPlayback: true }, video: true }); st.getVideoTracks().forEach(t => { t.stop(); st.removeTrack(t); }); if (!st.getAudioTracks().length) throw new Error('no audio'); stream = st; }
      catch { stream = clone(); note = ' (includes Soundboard sounds)'; }
    } else stream = clone();
    const chunks = [], r = new MediaRecorder(stream), t0 = Date.now(); let tm = null, mx = null;
    r.ondataavailable = e => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      clearInterval(tm); clearTimeout(mx); recCur = null; stream.getTracks().forEach(t => t.stop()); btns.forEach(b => { b.textContent = '● Rec'; b.classList.remove('recording'); b.disabled = false; });
      try { const buf = await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer(); if (!buf.byteLength) throw new Error('empty recording');
        const p = await window.api.saveRecording(buf), n = 'Recording ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        await addSound(n, p); say('Saved: ' + n + note); } catch (e) { say('Recording failed: ' + e.message); }
    };
    recCur = r; r.start(); btns.forEach(b => { b.disabled = b !== mine; }); mine.classList.add('recording');
    const tick = () => { mine.textContent = '■ ' + Math.floor((Date.now() - t0) / 1000) + 's'; }; tick(); tm = setInterval(tick, 500); mx = setTimeout(() => r.stop(), 60000);
  } catch (e) { recCur = null; say('Cannot record: ' + e.message); }
}
document.querySelectorAll('.rb').forEach(b => { b.onclick = () => recordFrom(b.dataset.src); });
const fname = () => $('folderName').value.trim().slice(0, 40);
$('fAdd').onclick = () => { const n = fname(); if (!n) return say('Type a folder name first'); if (cfg.folders.includes(n) || n === '*') return say('Folder exists or invalid'); cfg.folders.push(n); cfg.settings.folder = n; $('folderName').value = ''; save(); render(); };
$('fRen').onclick = () => { const n = fname(), o = cur(); if (!n || cfg.folders.includes(n)) return say('Type a new, unused folder name'); cfg.folders[cfg.folders.indexOf(o)] = n; cfg.sounds.forEach(s => { if (s.folder === o) s.folder = n; }); cfg.settings.folder = n; $('folderName').value = ''; save(); render(); };
$('fDel').onclick = () => { const o = cur(); cfg.folders = cfg.folders.filter(f => f !== o); cfg.sounds.forEach(s => { if (s.folder === o) s.folder = ''; }); cfg.settings.folder = ''; save(); render(); say('Folder deleted; its sounds moved to Unsorted'); };
$('view').onclick = () => { cfg.settings.list = !cfg.settings.list; save(); render(); };
// ---- Teams panel ----
const T = () => (cfg.teams ||= { aliases: 'Thib, Thibault, Thibu', ignoreSelf: true, cooldown: 30, timeout: 15, replyFolder: '', listen: false, self: '' });
let runMode = 'cdp';
const tcfg = () => ({ ...T(), endpoint: 'http://127.0.0.1:9222', mode: runMode });
const tSave = () => { const t = T(); t.aliases = $('tAlias').value; t.bridgeToken = $('tToken').value.trim(); t.self = $('tMe').value; t.ignoreSelf = $('tSelf').checked; t.autoStart = $('tAuto').checked; t.listen = $('tListen').checked; t.replyFolder = $('tFolder').value; t.timeout = +$('tTimeout').value || 15; t.cooldown = +$('tCool').value || 30; save(); window.api.teamsConfig(tcfg()); };
function tInit() {
  const t = T(); $('tAlias').value = t.aliases; $('tToken').value = t.bridgeToken || ''; $('tMe').value = t.self || ''; $('tSelf').checked = t.ignoreSelf !== false; $('tAuto').checked = t.autoStart === true; $('tListen').checked = !!t.listen; $('tTimeout').value = t.timeout; $('tCool').value = t.cooldown;
  $('tFolder').innerHTML = '<option value="">Unsorted</option>' + cfg.folders.map(f => `<option>${f.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</option>`).join(''); $('tFolder').value = t.replyFolder || '';
  ['tAuto', 'tAlias', 'tToken', 'tMe', 'tSelf', 'tListen', 'tFolder', 'tTimeout', 'tCool'].forEach(id => $(id).onchange = tSave);
}
let tOn = false;
$('tConn').onclick = async () => { runMode = 'cdp'; if (tOn) { await window.api.teamsDisconnect(); tOn = false; $('tConn').textContent = 'Connect'; return; } tSave(); tOn = await window.api.teamsConnect(tcfg()); $('tConn').textContent = tOn ? 'Disconnect' : 'Connect'; };
$('tLaunch').onclick = async () => { try { await window.api.teamsLaunch(); say('Chrome started. Sign in to Teams, join a call, then click Connect.'); } catch (e) { say(e.message); } };
// One click: connect (launching Chrome first if the debug port is closed), then listen.
let running = false;
const labels = () => { $('tRun').textContent = running ? '■ Stop Teams' : '▶ Run Teams'; };
async function runTeams(mode = 'cdp') {
  if (running) { running = false; $('tListen').checked = false; tSave(); await window.api.teamsDisconnect(); tOn = false; labels(); $('tConn').textContent = 'Connect'; return; }
  runMode = mode; running = true; labels(); $('tListen').checked = true; tSave();
  $('tStatus').textContent = $('tStatus2').textContent = 'Starting…'; let ok = await window.api.teamsConnect(tcfg());
  if (!ok && mode === 'cdp') { try { await window.api.teamsLaunch(); } catch (e) { running = false; labels(); const m = e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); $('tStatus').textContent = $('tStatus2').textContent = m; say(m); return; }
    $('tStatus').textContent = $('tStatus2').textContent = 'Chrome started: sign in to Teams and join a call. Connecting…';
    for (let i = 0; i < 20 && running && !ok; i++) { await new Promise(r => setTimeout(r, 3000)); if (running) ok = await window.api.teamsConnect(tcfg()); }
  }
  if (!running) return; if (!ok) { running = false; labels(); return; }
  tOn = true; $('tConn').textContent = 'Disconnect'; window.api.teamsBrief();
}
const safeRun = m => runTeams(m).catch(e => { running = false; labels(); const t = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); $('tStatus').textContent = $('tStatus2').textContent = t; say(t); });
$('tRun').onclick = () => safeRun('bridge'); $('appRestart').onclick = () => window.api.appRestart(); $('tPlug').hidden = true; // Brave Playwright plugin is the default connection
window.api.onTeamsStatus(s => { teamsState = { state: s.state, detail: s.detail || '' }; pushState(); const st = $('tState'); st.textContent = '● ' + ({ disconnected: 'Not connected', connected: 'Connected', captions: 'Connected, reading captions' }[s.state] || s.state); st.className = 'big ' + s.state; $('tStatus').textContent = $('tStatus2').textContent = s.detail || ''; $('plugHelp').hidden = (s.state === 'connected' || s.state === 'captions') && !/Starting|No Teams tab/.test(s.detail || ''); if ((s.detail === 'Chrome closed' || s.detail === 'Plugin process stopped') && running) { running = false; labels(); }
  if (s.state === 'disconnected') { callState = { inCall: false }; callCard(); }
  if (s.state === 'disconnected' && !running) { tOn = false; $('tConn').textContent = 'Connect'; } });
window.api.onTeamsLog(l => { alertsList.unshift({ t: l.t, speaker: l.who, text: String(l.msg).slice(0, 200), kind: l.kind || 'log' }); pushState(); const box = $('tLog'); if (box.querySelector('.hint')) box.innerHTML = ''; const d = document.createElement('div'); d.className = l.kind === 'mention' ? 'al mention' : 'al'; d.textContent = new Date(l.t).toLocaleTimeString() + ' ' + l.who + ': ' + l.msg; box.prepend(d); while (box.children.length > 20) box.lastChild.remove(); });
$('aClear').onclick = () => { $('tLog').innerHTML = '<span class="hint">No alerts. Messages addressed to you show here.</span>'; };
let callState = { inCall: false };
function callCard() {
  pushState();
  const c = callState, pad = $('callPad'); pad.innerHTML = '';
  $('callInfo').textContent = c.inCall ? 'In call: ' + (c.title || 'Teams meeting') : (running ? 'Not in a call.' : 'Not connected.');
  $('callMuted').hidden = !(c.inCall && c.muted);
  if (!c.inCall) return;
  const folder = T().replyFolder || '', list = cfg.sounds.filter(s => (s.folder || '') === folder);
  (list.length ? list : cfg.sounds).slice(0, 12).forEach(s => { const b = document.createElement('button'); b.className = 'play'; b.textContent = s.name; b.dataset.id = s.id; if (eng.isPlaying(s.id)) b.classList.add('on'); b.onclick = () => eng.play(s.id); pad.append(b); });
}
window.api.onTeamsCall(c => { callState = c; callCard(); pushState(); });
// ---- PROne tab ----
{
  const tabs = { home: $('tabHome'), sb: $('tabSb'), prone: $('tabPr') }; let ps = null;
  const home = mountHome({ api: window.api, root: $('home'), nowPlaying: () => [...eng.byKey.keys()].filter(k => eng.isPlaying(k)).map(k => (cfg && cfg.sounds.find(s => s.id === k) || {}).name || (k === 'prone' ? 'PROne' : k)), stopAll: () => eng.stopAll(), gotoTab: t => window.api.prone('tab', { tab: t }) });
  const draw = d => { ps = d; Object.entries(tabs).forEach(([k, b]) => b.classList.toggle('on', d.tab === k)); $('home').hidden = d.tab !== 'home'; document.querySelector('main').hidden = d.tab === 'home'; if (d.tab === 'home') home.refresh(); $('prCtl').hidden = d.tab !== 'prone';
    const sel = $('prUrl'); sel.replaceChildren(); d.urls.forEach(u => sel.add(new Option(u.replace(/^https?:\/\//, ''), u))); sel.value = d.url || d.active || d.urls[0];
    $('prSt').textContent = d.state === 'up' ? '● ' + (d.route ? 'audio → soundboard' : 'audio direct') : d.state === 'connecting' ? '… connecting' : d.state === 'down' ? '✕ unreachable' : ''; };
  tabs.home.onclick = () => window.api.prone('tab', { tab: 'home' }); tabs.sb.onclick = () => window.api.prone('tab', { tab: 'sb' }); tabs.prone.onclick = () => window.api.prone('tab', { tab: 'prone' });
  $('prReload').onclick = () => window.api.prone('reload'); $('prUrl').onchange = e => window.api.prone('use', { url: e.target.value }).catch(x => say(x.message));
  $('prCfg').onclick = () => { $('prUrls').value = ps.urls.join(', '); $('prRoute').checked = ps.route; $('prEdit').hidden = !$('prEdit').hidden; };
  $('prSave').onclick = async () => { await window.api.prone('set', { urls: $('prUrls').value.split(/[\s,]+/).filter(Boolean), route: $('prRoute').checked }); $('prEdit').hidden = true; window.api.prone('reload'); };
  $('tabPad').onclick = () => window.api.padNew(); $('prDetach').onclick = () => window.api.prone('detach');
  $('tabStop').onclick = () => eng.stopAll();
  window.api.onProneState(draw); window.api.onProneTab(t => window.api.prone('tab', { tab: t })); window.api.onPronePcm(d => eng.pushProne(d.sr, d.l, d.r));
  window.api.prone('state').then(draw);
  document.addEventListener('keydown', e => { const t = e.ctrlKey && { 1: 'home', 2: 'sb', 3: 'prone' }[e.key]; if (t) { e.preventDefault(); window.api.prone('tab', { tab: t }); } });
}
window.api.onPlay(id => eng.play(id)); window.api.onStop(() => eng.stopAll());
init().catch(e => say('Startup error: ' + e.message));

$('editTog').onclick = () => { document.body.classList.toggle('edit'); $('editTog').classList.toggle('on', document.body.classList.contains('edit')); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) eng.stopAll(); });
// ---- PROne bridge: push live state to the local server, show pairing info ----
let alertsList = [], teamsState = { state: 'disconnected', detail: '' }, pushT = null;
const mixInfo = () => { const st = cfg ? cfg.settings : {}; return { muted: micMuted, mixOn: !!$('mix').checked, blocked: mixBlock || '', samplesToCall: !!eng.sendToMic, samplesToHp: soundsHeard(), micToHp: voiceHeard(), vmOn: st.vmOn !== false, hpOn: st.hpOn !== false, micName: optName($('micIn')), outName: optName($('micOut')), ret: {}, apps: (window.apListData || []).slice(0, 12), nodes: gNodes(), arrows: gArrows() }; };
let mixSig = ''; setInterval(() => { try { const g = JSON.stringify(mixInfo()); if (g !== mixSig) { mixSig = g; pushState(); } } catch {} }, 400);
const pushState = () => { if (pushT) return; pushT = setTimeout(() => { pushT = null; window.api.bridgePush({ teams: teamsState, call: callState, alerts: alertsList.slice(0, 20), brief: briefState && { at: briefState.at, busy: !!briefState.busy, summarizing: !!briefState.summarizing, summary: briefState.summary || '', note: briefState.note || '', unread: (briefState.unread || []).slice(0, 10).map(u => ({ title: u.title, message: String(u.message).slice(0, 200), time: u.time })), meetings: briefState.meetings || null }, playing: [...eng.byKey.keys()], mix: mixInfo(), samples: cfg.sounds.map(s => ({ id: s.id, name: s.name, folder: s.folder || '', gain: s.gain ?? DEF_GAIN })) }); }, 100); };
async function bridgeUi() { const i = await window.api.bridgeInfo(); $('brCode').textContent = i.token; $('brInfo').textContent = i.port ? 'port ' + i.port + ' · ' + i.clients + ' connected' : 'server not running (ports busy)'; $('brCopy').onclick = () => { navigator.clipboard.writeText('http://192.168.1.11/#/soundboard?sb=' + i.token); say('Link copied'); }; }
$('brRot').onclick = async () => { await window.api.bridgeRotate(); bridgeUi(); };
$('brAllow').onclick = async () => { try { await window.api.bridgeAllow($('brOrigin').value); $('brOrigin').value = ''; say('Site allowed'); } catch (e) { say(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); } };
// ---- Morning brief card ----
let briefState = null;
function briefCard(b) {
  briefState = b; const note = $('briefNote'), sum = $('briefSum'), ul = $('briefUnread'), ml = $('briefMeet');
  ul.replaceChildren(); ml.replaceChildren(); sum.textContent = '';
  if (b.busy) { note.textContent = 'Reading Teams…'; return pushState(); }
  note.textContent = b.unread ? (b.unread.length ? b.unread.length + ' unread chat(s)' : 'No unread chats.') + (b.note ? ' · ' + b.note : '') : (b.note || 'Not loaded.');
  if (b.summarizing) sum.textContent = 'Summarizing locally…'; else if (b.summary) sum.textContent = b.summary;
  (b.unread || []).slice(0, 10).forEach(u => { const d = document.createElement('div'); d.textContent = u.title + (u.time ? ' · ' + u.time : '') + (u.message ? ' — ' + u.message : ''); ul.append(d); });
  if (b.meetings) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = b.meetings.length ? 'Today' : 'No meetings today.'; ml.append(h); b.meetings.forEach(x => { const d = document.createElement('div'); d.textContent = x.start + '–' + x.end + ' ' + x.title + (x.link ? ' 🔗' : ''); ml.append(d); }); }
  pushState();
}
window.api.onTeamsBrief(briefCard); $('briefGo').onclick = () => window.api.teamsBrief();
// Live routing diagram: who plays, where it goes, and levels.
const nameOf = id => cfg.sounds.find(s => s.id === id)?.name || id;
const optName = sel => { if (sel.value) return sel.selectedOptions[0]?.textContent || sel.value; const d = [...sel.options].find(o => o.value === 'default'); return d ? d.textContent : 'System default'; };
// Name Discord/Teams must select as input: the cable's recording side ("CABLE Input" -> "CABLE Output").
const discordIn = name => /input/i.test(name) && /cable|virtual/i.test(name) ? name.replace(/Input/i, 'Output') : null;
function air() {
  const el = $('air'), send = eng.sendToMic, c = callState; let cls, txt, sub;
  if (!send) { cls = 'off'; txt = 'MIC OFF'; sub = 'Sounds stay in your headphones'; }
  else if (c.inCall && c.muted) { cls = 'muted'; txt = 'SEND ON · MUTED IN TEAMS'; sub = 'Nobody hears you until you unmute in Teams'; }
  else if (c.inCall) { cls = 'live'; txt = 'ON AIR'; sub = 'Sounds are heard by the meeting'; }
  else { cls = 'armed'; txt = 'SEND TO MIC ON'; sub = 'Sounds go to the virtual mic (Teams call not detected)'; }
  el.className = cls; $('airTxt').textContent = txt; $('airSub').textContent = sub;
}
// Real-mic mix only goes out when App output is a virtual cable (else your voice plays, delayed, in your headphones = heard twice),
// and never when the real mic is itself a cable output (feedback loop).
const isCable = s => /cable|virtual|vb-audio|voicemeeter/i.test(s);
let mixBlock = '';
function gate() {
  const outCable = isCable(optName($('micOut'))), inCable = isCable(optName($('micIn')));
  mixBlock = !$('mix').checked ? '' : !outCable ? 'blocked: App output is not the virtual cable (would echo in headphones)' : inCable ? 'blocked: Real mic is a cable (feedback loop)' : '';
  const g = mixBlock ? 0 : 1; if (eng.mixGate.gain.value !== g) eng.mixGate.gain.value = g;
}
function frame() {
  gate(); air();
  const ids = [...eng.byKey.keys()], mixOn = !!eng.mixOn, lv = { m: eng.level(eng.anMic), h: eng.level(eng.anMon), i: mixOn && !mixBlock ? eng.level(eng.anIn) : 0 };
  $('playing').textContent = ids.length ? ids.map(nameOf).join(', ') : 'idle';
  $('inName').textContent = mixBlock || ((mixOn ? 'in: ' : 'off · ') + optName($('micIn')));
  $('volTxt').textContent = Math.round($('vol').value * 100) + '%';
  const mo = optName($('micOut')), di = discordIn(mo);
  $('micName').textContent = (eng.sendToMic ? 'App output: ' + mo : 'disabled (tick Send to mic)');
  $('discName').textContent = di ? 'Discord/Teams input must be: ' + di : (/default/i.test(mo) || !mo ? 'Output is not the cable: set App output to CABLE Input' : 'Discord/Teams input: pick the cable matching this device');
  $('monName').textContent = eng.monitor ? 'out: ' + optName($('monOut')) : 'disabled';
  $('mMic').style.width = lv.m * 100 + '%'; $('mMon').style.width = lv.h * 100 + '%'; $('mIn').style.width = lv.i * 100 + '%';
  $('nSounds').classList.toggle('live', ids.length > 0); $('nIn').classList.toggle('live', mixOn); $('nApp').classList.toggle('live', ids.length > 0 || mixOn);
  $('nMic').classList.toggle('live', eng.sendToMic && (lv.m > 0.01 || ids.length > 0)); $('nMon').classList.toggle('live', eng.monitor && ids.length > 0);
  $('a1').classList.toggle('live', ids.length > 0 || mixOn); $('a2').classList.toggle('live', ids.length > 0 || mixOn);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Voice capture: toggle recording (button / Ctrl+Alt+V), or auto-listen after a spoken question (stops on silence).
// Encodes 16 kHz mono WAV (padded with silence) and sends it to the main process (Whisper + router).
let vRec = null;
const vStat = (t, cls) => { $('vStatus').textContent = t; $('vStatus').className = 'hint ' + (cls || ''); };
async function vStart(auto) {
  if (cfg.settings.voiceOn === false) return say('Voice assistant mic is disabled (Audio tab)');
  if (vRec) return;
  try {
    const id = $('micIn').value, stream = await navigator.mediaDevices.getUserMedia(micConstraints(id));
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1), vg = ctx.createGain(), chunks = []; vg.gain.value = cfg.settings.vcVol ?? 1;
    const r = { stream, ctx, proc, chunks, auto: !!auto, t0: Date.now(), floor: 0.01, speech: false, lastVoice: 0 };
    proc.onaudioprocess = e => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0)); chunks.push(d);
      let s = 0; for (const x of d) s += x * x; const rms = Math.sqrt(s / d.length), now = Date.now();
      if (now - r.t0 < 400) r.floor = Math.max(r.floor, rms * 1.5); // calibrate on the first 0.4 s
      else if (rms > Math.max(0.02, r.floor * 2)) { r.speech = true; r.lastVoice = now; }
      if (r.auto) { if (!r.speech && now - r.t0 > 7000) vStop(); else if (r.speech && now - r.lastVoice > 1000) vStop(); } // auto mode: give up after 7 s of silence, end 1 s after speech
    };
    src.connect(vg); vg.connect(proc); proc.connect(ctx.destination);
    r.timer = setTimeout(vStop, auto ? 9000 : 12000); vRec = r; $('vBtn').classList.add('rec'); $('vBtn').textContent = '⏹ Listening… (click to stop)'; vStat(auto ? 'Listening for your answer…' : 'Listening…', 'thinking');
  } catch (e) { vStat('Mic error: ' + e.message); }
}
function vAbort() { const r = vRec; if (!r) return; vRec = null; clearTimeout(r.timer); $('vBtn').classList.remove('rec'); $('vBtn').textContent = '🎙 Voice command'; try { r.proc.disconnect(); r.stream.getTracks().forEach(t => t.stop()); r.ctx.close(); } catch {} vStat('Listening cancelled'); } // discard, nothing is sent
function vStop() {
  const r = vRec; if (!r) return; vRec = null; clearTimeout(r.timer); $('vBtn').classList.remove('rec'); $('vBtn').textContent = '🎙 Voice command';
  r.proc.disconnect(); r.stream.getTracks().forEach(t => t.stop());
  if (r.auto && !r.speech) { r.ctx.close(); return window.api.voiceSilence(); }
  const rate = r.ctx.sampleRate; r.ctx.close(); const w = toWav(r.chunks, rate);
  if (!r.speech && w.seconds < 0.5) return vStat('Too short, try again');
  vStat('Transcribing…', 'thinking'); window.api.voiceAudio(w.buf);
}
function vDrop() { const r = vRec; if (!r) return; vRec = null; clearTimeout(r.timer); $('vBtn').classList.remove('rec'); $('vBtn').textContent = '🎙 Voice command'; r.proc.disconnect(); r.stream.getTracks().forEach(t => t.stop()); r.ctx.close(); } // discard a recording (answer given by button/keyboard)
const vToggle = () => vRec ? vStop() : vStart(false);
$('vBtn').onclick = vToggle; window.api.onVoiceToggle(vToggle); window.api.onVoiceListen(() => vStart(true));
$('vSend').onclick = () => { const t = $('vText').value.trim(); if (t) { window.api.voiceText(t); $('vText').value = ''; } };
$('vText').onkeydown = e => { if (e.key === 'Enter') $('vSend').onclick(); };
$('vYes').onclick = () => window.api.voiceText('yes'); $('vNo').onclick = () => window.api.voiceText('no');
document.addEventListener('keydown', e => { if (!$('vYN').hidden && document.activeElement !== $('vText')) { if (e.key === 'Enter') { e.preventDefault(); $('vYes').onclick(); } else if (e.key === 'Escape') $('vNo').onclick(); } });
window.api.onVoiceStatus(s => { $('vYN').hidden = s.state !== 'confirm'; if (s.state === 'thinking' && vRec && vRec.auto && s.text) vDrop(); vStat((s.state === 'confirm' ? '❓ ' : '') + (s.text && s.state === 'thinking' ? 'Heard: ' + s.text : s.msg || ''), s.state); });

// ---- Audio tab: the mix graph below drives the (hidden) legacy controls ----
document.querySelectorAll('.ntab').forEach(b => b.onclick = () => { document.querySelectorAll('.ntab').forEach(x => x.classList.toggle('on', x === b)); document.querySelectorAll('.panel').forEach(p => p.hidden = p.id !== b.dataset.p); });
const fire = (el, ev = 'change') => el.dispatchEvent(new Event(ev));
const setChk = (el, v) => { if (el.checked !== v) { el.checked = v; fire(el); } };
const setMon = (sounds, voice) => { const v = sounds && voice ? 'both' : sounds ? 'sounds' : voice ? 'voice' : 'off'; if ($('monMode').value !== v) { $('monMode').value = v; fire($('monMode')); } };
$('vcOn').onchange = e => { upd('voiceOn', e.target.checked); if (!e.target.checked && vRec) vStop(); };
const applyOut = () => { eng.setOutputs(cfg.settings.vmOn !== false, true); };

// Volumes (0-150%), saved in settings.
const applyVols = () => { const s = cfg.settings; eng.vMic = s.micVol ?? 1; eng.vCall = s.vmVol ?? 1; eng.vHp = 1; eng.setMicMute(micMuted, micMuted && $('muteHp').checked); applyOut(); };
const setVolS = (k, v) => { cfg.settings[k] = v; applyVols(); debounce('savevol', save, 400); };
$('vcVol').oninput = e => { $('vcVolT').textContent = Math.round(e.target.value * 100) + '%'; cfg.settings.vcVol = +e.target.value; debounce('savevc', save, 400); };
const NS = 'http://www.w3.org/2000/svg';

// Headset level = loopback of the default output (what is really played). Phone gets a slow copy only while its Mix tab is open.
let loopAn = null, sysLv = 0, lvSub = false;
window.startLoop = async () => {
  if (loopAn) return;
  try {
    const st = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true }); st.getVideoTracks().forEach(t => { t.stop(); st.removeTrack(t); });
    const c = new AudioContext(); const an = c.createAnalyser(); an.fftSize = 512; c.createMediaStreamSource(st).connect(an); loopAn = an; window.loopStream = st; eng.setLoopToMic(st, !!cfg.settings.outCu);
  } catch (x) { say('Headset level unavailable: ' + x.message); }
};
setInterval(() => { sysLv = loopAn ? Math.min(1, Math.sqrt(eng.level(loopAn))) : 0; if ($('pAudio').hidden) return; $('pcM').style.width = sysLv * 100 + '%'; $('pcInfo').textContent = !loopAn ? 'level unavailable (click the Audio tab to retry)' : sysLv > 0.03 ? '● playing' : 'silent'; }, 100);
document.querySelectorAll('.ntab').forEach(b => b.addEventListener('click', () => { if (b.dataset.p === 'pAudio' && !loopAn) window.startLoop(); }));
window.api.onLevelsSub && window.api.onLevelsSub(on => { lvSub = on; });
setInterval(() => { if (lvSub) window.api.bridgeLevels({ hp: sysLv }); }, 1000);

// Apps playing: 3 buttons per app. Me = default output, Call = virtual mic, Both = virtual mic + Call monitor. Refreshes only on demand (no timer: each scan launches a process).
let apData = { apps: [], devices: [] }, apBusy = false;
$('apRef').onclick = () => apRefresh();
async function apRefresh() {
  if (apBusy) return; apBusy = true;
  try { apData = await window.api.apps('list'); } catch (x) { $('apInfo').textContent = 'unavailable: ' + x.message; apBusy = false; return; }
  const act = apData.apps.filter(a => a.active), box = $('apList'); box.replaceChildren();
  $('apInfo').textContent = act.length ? '' : 'nothing playing (press ↻ after starting a sound)';
  for (const a of act) {
    const row = document.createElement('div'); row.className = 'at'; row.innerHTML = '<b style="flex:1 1 100%">' + (a.active ? '● ' : '○ ') + esc(a.name) + '</b>';
    const mb = document.createElement('button'); mb.className = 'gm' + (a.muted ? ' on' : ''); mb.textContent = a.muted ? '🔇' : '🔊'; mb.onclick = () => appSetVol(a.exe, 'mute', !a.muted); row.append(mb);
    const sl = document.createElement('input'); sl.type = 'range'; sl.min = 0; sl.max = 100; sl.value = a.vol; sl.oninput = () => appSetVol(a.exe, 'vol', +sl.value); row.append(sl);
    box.append(row);
  }
  window.apListData = act.map(a => ({ exe: a.exe, name: a.name, active: a.active, vol: a.vol, muted: !!a.muted })); apBusy = false;
}
document.querySelectorAll('.ntab').forEach(b => b.addEventListener('click', () => { if (b.dataset.p === 'pAudio') setTimeout(apRefresh, 50); }));
setTimeout(apRefresh, 1500);
window.api.onAppsRefresh && window.api.onAppsRefresh(() => apRefresh());

// ---- Mix graph (main Audio view): PC audio + soundboard -> my output -> default mic / custom output. Drives the same controls as the Advanced cards.
const HEADSET = /head|casque|earphone|earbud|buds|airpods|hyperx|arctis|cloud/i;
const outDev = () => apData.devices.find(d => d.def);
const setOutCu = on => { cfg.settings.outCu = on; save(); eng.setLoopToMic(window.loopStream, on); if (on && !window.loopStream) say('My output copy needs the PC audio capture (see the PC audio card).'); };
const ARW = {
  sbOut: { fa: .3, ta: .5, from: 'gSb', to: 'gOut', fs: 'r', ts: 'l', get: () => soundsHeard(), tog: () => setMon(!soundsHeard(), voiceHeard()), label: 'Soundboard → my output (hear the samples)' },
  sbCu: { fa: .7, ta: .25, t: .85, from: 'gSb', to: 'gCu', fs: 'r', ts: 'l', get: () => $('send').checked, tog: () => setChk($('send'), !$('send').checked), label: 'Soundboard → custom output' },
  micOut: { fa: .2, ta: .8, from: 'gMic', to: 'gOut', fs: 'r', ts: 'l', get: () => voiceHeard(), tog: () => setMon(soundsHeard(), !voiceHeard()), label: 'My voice → my output (hear myself)' },
  micCu: { fa: .5, ta: .6, t: .75, from: 'gMic', to: 'gCu', fs: 'r', ts: 'l', get: () => $('mix').checked, tog: () => setChk($('mix'), !$('mix').checked), label: 'My voice → custom output (call)' },
  outCu: { fa: .5, ta: .9, from: 'gOut', to: 'gCu', fs: 'r', ts: 'l', get: () => !!cfg.settings.outCu, tog: () => setOutCu(!cfg.settings.outCu), label: 'My output → custom output (copy of everything I hear)' },
};
const PCOUT = { fa: .5, ta: .2, from: 'gPc', to: 'gOut', fs: 'r', ts: 'l', get: () => true, fixed: true, label: 'PC audio → my output (always)' };
const MICREAL = { fa: .8, ta: .5, t: .8, from: 'gMic', to: 'gReal', fs: 'r', ts: 'l', get: () => true, fixed: true, label: 'My microphone → real microphone output (direct, always)' };
function gArrows() { const o = {}; for (const k in ARW) o[k] = !!ARW[k].get(); return o; }
function gNodes() {
  const s = cfg ? cfg.settings : {}, od = outDev() || {};
  return { sb: { vol: Math.round(+$('vol').value * 100), mute: !!s.sbMute }, mic: { vol: Math.round((s.micVol ?? 1) * 100), mute: !!micMuted }, cu: { vol: Math.round((s.vmVol ?? 1) * 100), mute: s.vmOn === false, name: optName($('micOut')).slice(0, 60) }, out: { vol: od.vol ?? 0, mute: !!od.muted, name: (od.name || '').slice(0, 60) } };
}
function gWarns() {
  const w = [], cu = optName($('micOut')), od = outDev(), on = k => ARW[k].get();
  if (on('outCu') && isCable(cu)) w.push(['outCu', 'My output → custom output: the call hears everything you hear, including other people (echo / loop).']);
  if (on('outCu') && on('sbCu') && on('sbOut')) w.push(['sbCu', 'Soundboard reaches the custom output twice (directly and through my output).']);
  if (on('micOut') && od && !HEADSET.test(od.name)) w.push(['micOut', 'Hearing your voice on an output that is not clearly a headset can feed back into the mic.']);
  if (od && cu && od.name.includes('(' + cu.replace(/^.*\((.*)\)$/, '$1') + ')') && !/^default/i.test(cu) && cu !== '') w.push(['outCu', 'Custom output is the same device as my output.']);
  return w;
}
let gSig = '';
let chipSig = '';
function drawChips() {
  const sig = Object.entries(ARW).map(([k, a]) => k + a.get()).join('|') + gWarns().map(x => x[0]).join(','); if (sig === chipSig) return; chipSig = sig;
  const bad = new Set(gWarns().map(x => x[0]));
  $('gChips').replaceChildren(...Object.entries(ARW).map(([k, a]) => { const b = document.createElement('button'), on = a.get(); b.textContent = (on ? '● ' : '○ ') + a.label.split(' (')[0]; b.title = a.label; b.className = 'chip' + (on ? ' on' : '') + (on && bad.has(k) ? ' bad' : ''); b.onclick = () => { a.tog(); chipSig = ''; gSig = ''; }; return b; }));
}
function drawG() {
  drawChips();
  const svg = $('gw'), box = $('mixg').getBoundingClientRect(); if (!box.width || $('pAudio').hidden || getComputedStyle(svg).display === 'none') return;
  const warns = gWarns(), all = { pcOut: PCOUT, micReal: MICREAL, ...ARW }, rc = id => { const r = $(id).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(','); };
  const sig = Math.round(box.width) + 'x' + Math.round(box.height) + Object.entries(all).map(([k, a]) => k + a.get() + rc(a.from) + rc(a.to)).join('|') + warns.map(x => x.join(':')).join('|');
  if (sig === gSig) return; gSig = sig; svg.replaceChildren();
  const pt = (id, side, f = .5) => { const r = $(id).getBoundingClientRect(), x = r.left - box.left, y = r.top - box.top; return { l: [x, y + r.height * f, -1, 0], r: [x + r.width, y + r.height * f, 1, 0], t: [x + r.width / 2, y, 0, -1], b: [x + r.width / 2, y + r.height, 0, 1] }[side]; };
  for (const [k, a] of Object.entries(all)) {
    const A = pt(a.from, a.fs, a.fa), B = pt(a.to, a.ts, a.ta), d = 70, on = a.get(), bad = on && warns.some(x => x[0] === k);
    const c1 = [A[0] + A[2] * d, A[1] + A[3] * d], c2 = [B[0] + B[2] * d, B[1] + B[3] * d], m = a.t ?? .5, u = 1 - m;
    const px = u*u*u*A[0] + 3*u*u*m*c1[0] + 3*u*m*m*c2[0] + m*m*m*B[0], py = u*u*u*A[1] + 3*u*u*m*c1[1] + 3*u*m*m*c2[1] + m*m*m*B[1];
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${A[0]},${A[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${B[0]},${B[1]}`); p.setAttribute('class', bad ? 'w-bad' : on ? 'w-on' : 'w-off'); svg.append(p);
    const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', px); c.setAttribute('cy', py); c.setAttribute('r', 10); c.setAttribute('stroke', bad ? '#f59e0b' : on ? '#16a34a' : '#555'); svg.append(c);
    const t = document.createElementNS(NS, 'text'); t.setAttribute('x', px); t.setAttribute('y', py); t.textContent = bad ? '!' : on ? '●' : '○'; svg.append(t);
    const ti = document.createElementNS(NS, 'title'); ti.textContent = a.label + (a.fixed ? '' : on ? ': on (click to cut)' : ': off (click to connect)'); c.append(ti);
    if (!a.fixed) c.onclick = () => { a.tog(); gSig = ''; };
  }
  $('gWarn').replaceChildren(...warns.map(x => { const e = document.createElement('div'); e.className = 'warnline'; e.textContent = '⚠ ' + x[1]; return e; }));
}
setInterval(() => { try { drawG(); } catch {} }, 250);

const deb = {}, debounce = (k, f, ms = 300) => { clearTimeout(deb[k]); deb[k] = setTimeout(f, ms); };
const svvCall = async (m, a) => { try { await window.api.apps(m, a); } catch (x) { say('Volume: ' + x.message); } };
function outSet(field, v) { const od = outDev(); if (od) od[field === 'vol' ? 'vol' : 'muted'] = v; debounce('out' + field, () => svvCall(field, { kind: 'out', v, on: v })); }
function appSetVol(exe, field, v) { const a = apData.apps.find(x => x.exe === exe); if (a) a[field === 'vol' ? 'vol' : 'muted'] = v; debounce('app' + exe + field, () => svvCall(field, { kind: 'app', exe, v, on: v }), field === 'mute' ? 0 : 300); if (field === 'mute') setTimeout(() => apRefresh(), 400); }
const fireInput = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); };
const sbMute = m => { cfg.settings.sbMute = m; save(); eng.setSbMute(m); };
$('gSbVol').oninput = e => fireInput($('vol'), e.target.value);
$('gSbMute').onclick = () => sbMute(!cfg.settings.sbMute);
$('gMicVol').oninput = e => setVolS('micVol', +e.target.value);
$('gMicMute').onclick = () => $('micMute').click();
$('gCuVol').oninput = e => setVolS('vmVol', +e.target.value);
const cuMute = m => { cfg.settings.vmOn = !m; applyOut(); save(); };
$('gCuMute').onclick = () => cuMute(cfg.settings.vmOn !== false);
$('gCuSel').onchange = e => { $('micOut').value = e.target.value; $('micOut').dispatchEvent(new Event('change')); };
$('gOutVol').oninput = e => outSet('vol', +e.target.value);
$('gOutMute').onclick = () => { const od = outDev(); outSet('mute', !(od && od.muted)); };
setInterval(() => {
  if (!cfg || !cfg.settings || $('pAudio').hidden) return; const s = cfg.settings, od = outDev(), act = document.activeElement;
  const setv = (id, v) => { if (act !== $(id) && String($(id).value) !== String(v)) $(id).value = v; };
  setv('gSbVol', $('vol').value); $('gSbVolT').textContent = Math.round($('vol').value * 100) + '%'; $('gSbMute').textContent = s.sbMute ? '🔇' : '🔊'; $('gSbMute').classList.toggle('on', !!s.sbMute);
  $('gSbN').textContent = $('playing').textContent; $('gSbM').style.width = (s.sbMute ? 0 : Math.max(eng.level(eng.anMon), eng.level(eng.anSb)) * 100) + '%';
  setv('gMicVol', s.micVol ?? 1); $('gMicVolT').textContent = Math.round((s.micVol ?? 1) * 100) + '%'; $('gMicMute').textContent = micMuted ? '🔇' : '🎤'; $('gMicMute').classList.toggle('on', !!micMuted);
  $('gMicN').textContent = optName($('micIn')); $('gMicM').style.width = $('mIn').style.width; $('gRealN').textContent = optName($('micIn')); $('gRealM').style.width = $('mIn').style.width;
  setv('gCuVol', s.vmVol ?? 1); $('gCuVolT').textContent = Math.round((s.vmVol ?? 1) * 100) + '%'; $('gCuMute').textContent = s.vmOn === false ? '🔇' : '🔊'; $('gCuMute').classList.toggle('on', s.vmOn === false);
  $('gCuM').style.width = (s.vmOn === false ? 0 : parseFloat($('mMic').style.width) || 0) + '%';
  if ($('gCuSel').options.length !== $('micOut').options.length) { $('gCuSel').replaceChildren(...[...$('micOut').options].map(o => new Option(o.textContent, o.value))); }
  if (act !== $('gCuSel')) $('gCuSel').value = $('micOut').value;
  if (od) { setv('gOutVol', od.vol); $('gOutVolT').textContent = od.vol + '%'; $('gOutMute').textContent = od.muted ? '🔇' : '🔊'; $('gOutMute').classList.toggle('on', !!od.muted); $('gOutN').textContent = od.name; }
  $('gOutM').style.width = sysLv * 100 + '%';
}, 200);
const gwait = setInterval(() => { if (cfg && cfg.settings) { clearInterval(gwait); eng.setSbMute(!!cfg.settings.sbMute); applyLayout(); applyVols(); $('vcOn').checked = cfg.settings.voiceOn !== false; $('vcVol').value = cfg.settings.vcVol ?? 1; $('vcVolT').textContent = Math.round($('vcVol').value * 100) + '%'; } }, 100);

// Drag & drop: move a box (by its title) to another place or column; the layout is saved. Wires follow.
const gCols = () => [...document.querySelectorAll('#mixg .gcol')];
let dragEl = null;
const saveLayout = () => { cfg.settings.gLayout = gCols().map(c => [...c.querySelectorAll('.gn')].map(n => n.id)); save(); };
document.querySelectorAll('#mixg .gn').forEach(n => {
  const h = n.querySelector('.gh'); h.title = 'Drag to move'; h.addEventListener('mousedown', () => { n.draggable = true; });
  n.addEventListener('dragstart', e => { dragEl = n; n.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id); });
  n.addEventListener('dragend', () => { n.draggable = false; n.classList.remove('dragging'); dragEl = null; saveLayout(); gSig = ''; });
});
document.addEventListener('mouseup', () => document.querySelectorAll('.gn[draggable=true]').forEach(n => { n.draggable = false; }));
gCols().forEach(c => {
  c.addEventListener('dragover', e => { if (!dragEl) return; e.preventDefault(); const after = [...c.querySelectorAll('.gn:not(.dragging)')].find(x => e.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2); if (after) { if (dragEl.nextElementSibling !== after) c.insertBefore(dragEl, after); } else if (c.lastElementChild !== dragEl) c.append(dragEl); });
  c.addEventListener('drop', e => e.preventDefault());
});
function applyLayout() {
  const L = cfg.settings.gLayout, all = ['gPc', 'gSb', 'gMic', 'gOut', 'gCu', 'gReal']; if (!Array.isArray(L) || L.length !== 3 || !all.every(i => L.flat().includes(i))) return;
  const cols = gCols(); L.forEach((ids, i) => ids.forEach(id => { if ($(id)) cols[i].append($(id)); })); gSig = '';
}
$('gReset').onclick = () => { delete cfg.settings.gLayout; save(); location.reload(); };

// Remote (phone) commands: same effects as touching the controls here.
window.api.onMixSet && window.api.onMixSet(c => {
  const v = c.value;
  if (c.node === 'sb') c.field === 'vol' ? fireInput($('vol'), Math.min(1, v / 100)) : sbMute(v);
  else if (c.node === 'mic') c.field === 'vol' ? setVolS('micVol', v / 100) : (micMuted !== v && $('micMute').click());
  else if (c.node === 'cu') c.field === 'vol' ? setVolS('vmVol', v / 100) : ((cfg.settings.vmOn === false) !== v && cuMute(v));
  else if (c.node === 'out') outSet(c.field === 'vol' ? 'vol' : 'mute', c.field === 'vol' ? Math.min(100, v) : v);
  else if (c.node === 'app') appSetVol(c.exe, c.field === 'vol' ? 'vol' : 'mute', c.field === 'vol' ? Math.min(100, v) : v);
});
window.api.onMixArrow && window.api.onMixArrow((id, on) => { const a = ARW[id]; if (a && a.get() !== on) a.tog(); });

// ---- Assistant tab (local agent through opencode serve; voice goes through the router while this tab is open) ----
const AS = (m, a) => window.api.as(m, a);
let asSid = null, asBusy = false, asLast = '';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const md = s => esc(s).replace(/```(?:\w*\n)?([\s\S]*?)```/g, (_, c) => '<pre>' + c + '</pre>').replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
const toolLine = p => { const i = (p.state || {}).input || {}; const v = i.command || i.filePath || i.path || i.pattern || i.url || i.query || ''; return (p.name || 'tool') + (v ? ' · ' + String(v).replace(/\s+/g, ' ').slice(0, 140) : ''); };
function asRender(s) {
  const box = $('asChat'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60, html = [];
  for (const m of s.messages) {
    if (m.type === 'user' && m.text) html.push('<div class="bub me">' + esc(m.text === '(image jointe)' ? '' : m.text) + '</div>');
    else if (m.type === 'assistant') for (const p of m.content || []) {
      if (p.type === 'text' && (p.text || '').trim()) html.push('<div class="bub ai">' + md(p.text) + '</div>');
      else if (p.type === 'tool') html.push('<div class="tool ' + ((p.state || {}).status === 'error' ? 'err' : (p.state || {}).status === 'completed' ? 'ok' : '') + '">⚙ ' + esc(toolLine(p)) + '</div>');
    }
  }
  for (const e of asEcho) if (Date.now() - e.at < 90000 && !s.messages.some(m => m.type === 'user' && m.text === e.t)) html.push('<div class="bub me">' + esc(e.t) + '</div>'); // spoken/typed input shown at once
  if (s.busy && !html.length) html.push('<p class="hint">…</p>');
  const sig = html.length + ':' + html.slice(-2).join('').length; if (sig !== asLast) { asLast = sig; box.innerHTML = html.join('') || '<p class="hint">No messages yet. Speak or type.</p>'; if (atBottom) box.scrollTop = box.scrollHeight; }
  asBusy = s.busy; $('asStat').textContent = s.busy ? '… working' : 'idle';
  const ask = $('asAsk'); ask.replaceChildren();
  for (const p of s.perms) {
    const d = document.createElement('div'); d.className = 'perm' + (p.physical ? ' phys' : ''); d.innerHTML = '<b>' + (p.physical ? 'PHYSICAL ACTION' : 'Permission') + '</b> — ' + esc(p.action || '') + ' <code>' + esc((p.resources || []).join(' ').slice(0, 300)) + '</code> ';
    const ok = document.createElement('button'); ok.className = 'run'; ok.textContent = p.physical ? 'Confirm physical action' : 'Allow once'; ok.onclick = () => AS('perm', { sid: asSid, rid: p.id, decision: 'once', confirmPhysical: !!p.physical }).then(asPoll, e => say(e.message));
    const no = document.createElement('button'); no.textContent = 'Reject'; no.onclick = () => AS('perm', { sid: asSid, rid: p.id, decision: 'reject' }).then(asPoll, e => say(e.message)); d.append(ok, no); ask.append(d);
  }
  for (const f of s.forms) {
    const d = document.createElement('div'); d.className = 'perm'; d.innerHTML = '<b>' + esc(f.title || 'Question') + '</b>'; const ans = {};
    for (const fl of f.fields) { const w = document.createElement('div'); w.innerHTML = '<div class="hint">' + esc(fl.title || fl.key) + '</div>';
      if (fl.options && fl.options.length) for (const o of fl.options) { const b = document.createElement('button'); b.textContent = o.label || o.value; b.onclick = () => { ans[fl.key] = fl.type === 'multiselect' ? [o.value] : o.value; AS('form', { sid: asSid, fid: f.id, answer: ans }).then(asPoll, e => say(e.message)); }; w.append(b); }
      else { const i = document.createElement('input'); i.placeholder = 'answer…'; i.onkeydown = e => { if (e.key === 'Enter') { ans[fl.key] = i.value; AS('form', { sid: asSid, fid: f.id, answer: ans }).then(asPoll, e2 => say(e2.message)); } }; w.append(i); } d.append(w); }
    const cx = document.createElement('button'); cx.textContent = 'Cancel'; cx.onclick = () => AS('form', { sid: asSid, fid: f.id, cancel: true }).then(asPoll); d.append(cx); ask.append(d);
  }
}
async function asPoll() { if ($('pAssistant').hidden || !asSid) return; try { asRender(await AS('poll', { sid: asSid })); } catch (e) { $('asStat').textContent = e.message; } }
async function asSessions(selectId) {
  try { const l = await AS('sessions'); const sel = $('asSess'); sel.replaceChildren(); l.forEach(s => sel.add(new Option((s.title || s.id), s.id)));
    if (selectId) sel.value = selectId; else if (!asSid && l[0]) { sel.value = l[0].id; } asSid = sel.value || null; if (asSid) { await AS('use', { sid: asSid }); asLast = ''; asPoll(); } else $('asChat').innerHTML = '<p class="hint">No session yet: press + New or just speak.</p>';
  } catch (e) { $('asStat').textContent = e.message; }
}
async function asOpen() {
  AS('active', { on: true }); const c = await AS('cfg'); $('asSpeak').checked = c.speak !== false; $('asAuto').checked = !!c.autoListen;
  const st = await AS('status'); $('asStat').textContent = st.ok ? 'OpenCode ' + (st.version || '') : st.error; if (!st.ok) return;
  if (!$('asModel').options.length) { try { (await AS('models')).forEach(m => $('asModel').add(new Option((m.free ? '★ ' : '') + m.providerID + ' · ' + m.name, m.providerID + '/' + m.id))); $('asModel').value = c.model; } catch {} }
  await asSessions(asSid);
}
document.querySelectorAll('.ntab').forEach(b => b.addEventListener('click', () => { const on = b.dataset.p === 'pAssistant'; if (on) asOpen(); else AS('active', { on: false }); }));
setInterval(asPoll, 1500); const asEcho = []; window.api.onAsUpdate((k, d) => { if (k === 'echo' && d) { asEcho.push({ t: d, at: Date.now() }); if (asEcho.length > 5) asEcho.shift(); asLast = ''; } asPoll(); });
$('asSess').onchange = async () => { asSid = $('asSess').value; await AS('use', { sid: asSid }); asLast = ''; asPoll(); };
$('asNew').onclick = async () => { try { asSid = await AS('create'); await asSessions(asSid); } catch (e) { say(e.message); } };
$('asRen').onclick = async () => { const t = prompt('New title', $('asSess').selectedOptions[0]?.textContent || ''); if (t && asSid) { await AS('rename', { sid: asSid, title: t }).catch(e => say(e.message)); asSessions(asSid); } };
$('asDel').onclick = async () => { if (asSid && confirm('Archive this session?')) { await AS('archive', { sid: asSid }).catch(e => say(e.message)); asSid = null; asSessions(); } };
$('asCmp').onclick = () => { if (asSid) { $('asStat').textContent = 'compacting…'; AS('compact', { sid: asSid }).then(asPoll, e => say(e.message)); } };
$('asModel').onchange = () => { const [p, ...r] = $('asModel').value.split('/'); if (asSid) AS('model', { sid: asSid, providerID: p, id: r.join('/') }).catch(e => say(e.message)); };
$('asAgent').onchange = () => asSid && AS('agent', { sid: asSid, agent: $('asAgent').value }).catch(e => say(e.message));
$('asSpeak').onchange = () => AS('setCfg', { speak: $('asSpeak').checked }); $('asAuto').onchange = () => AS('setCfg', { autoListen: $('asAuto').checked });
const asSend = async () => { const t = $('asText').value.trim(); if (!t) return; $('asText').value = ''; try { await AS('prompt', { text: t }); if (!asSid) { const s = await AS('status'); asSid = s.sid; await asSessions(asSid); } asPoll(); } catch (e) { say(e.message); } };
$('asSend').onclick = asSend; $('asText').onkeydown = e => { if (e.key === 'Enter') asSend(); };
$('asStop').onclick = () => asSid && AS('interrupt', { sid: asSid }).then(asPoll, e => say(e.message));
$('asMic').onclick = () => $('vBtn').click();
setInterval(() => $('asMic').classList.toggle('rec', !!vRec), 300);

$('asTrust').onchange = async () => { if ($('asTrust').checked && !confirm('Trust mode: the model will run tools (edit files, shell…) without asking until you press STOP AI or restart the app. Physical actions (shutdown…) still need an on-screen confirm. Enable?')) { $('asTrust').checked = false; return; } await AS('trust', { on: $('asTrust').checked }); document.body.classList.toggle('trust', $('asTrust').checked); };
const aiStop = async () => { try { vAbort(); await AS('stopAll'); } catch {} $('asTrust').checked = false; document.body.classList.remove('trust'); say('AI stopped: agent work interrupted, speech and listening cut, trust mode off.'); asPoll(); };
window.api.onVoiceAbort && window.api.onVoiceAbort(() => vAbort());

// ---- Training tab: guided sentences, per-engine scores, glossary, voice print ----
const TR = (k, a) => window.api.tr(k, a);
let trList = [], trCur = null, trRecState = null; const trSkipSet = new Set();
const pct = x => x == null ? '–' : Math.round(x * 100) + '%';
async function trRefresh() {
  trList = await TR('sentences'); const done = trList.filter(s => s.done).length; $('trProg').textContent = done + ' / ' + trList.length + ' recorded';
  trCur = trList.find(s => !s.done && !trSkipSet.has(s.lang + s.text)) || trList.find(s => !s.done) || null;
  $('trSent').textContent = trCur ? trCur.text : 'All sentences recorded. Thank you!'; $('trLang').textContent = trCur ? (trCur.lang === 'fr' ? '🇫🇷 French' : '🇬🇧 English (speak naturally, with your own accent)') : ''; $('trRec').disabled = !trCur;
  const sc = await TR('scores'); $('trScores').innerHTML = sc.length ? '<table><tr><th>Engine</th><th>Overall</th><th>French</th><th>English</th><th>Speed</th><th>n</th></tr>' + sc.map((s, i) => `<tr><td>${i ? '' : '★ '}${esc(s.engine)}</td><td>${pct(s.wer)}</td><td>${pct(s.fr)}</td><td>${pct(s.en)}</td><td>${s.ms} ms</td><td>${s.n}</td></tr>`).join('') + '</table>' : 'No scores yet: record a few sentences.';
  trBestEngine = sc.length ? sc[0].engine : null; const cp = await TR('compare'); $('trStat').textContent = cp.after.n ? `Capture fix: error ${pct(cp.before.wer)} → ${pct(cp.after.wer)} (${cp.after.n} clean recordings)` : 'Capture was fixed: record a few sentences again to compare with the old recordings (' + cp.before.n + ').';
  const g = await TR('glossary'); $('glList').innerHTML = Object.entries(g).map(([a, b]) => `<span class="gl">${esc(a)} → ${esc(b)} <a data-k="${esc(a)}">✖</a></span> `).join('') || 'No corrections yet.';
  $('glList').querySelectorAll('a').forEach(a => a.onclick = async () => { const g2 = await TR('glossary'); delete g2[a.dataset.k]; await TR('setGlossary', { g: g2 }); trRefresh(); });
  const se = await TR('settings'); const eg = await TR('engines'); const sel = $('trEngine'); sel.replaceChildren(); eg.forEach(e => sel.add(new Option(e, e))); sel.value = se.engine; $('vpOn').checked = se.voiceprint; $('vpThr').value = se.threshold; $('vpThrT').textContent = (+se.threshold).toFixed(2);
  const n = await TR('enrolled'); $('vpStat').textContent = n ? 'enrolled from ' + n + ' recordings' : 'not enrolled';
}
let trBestEngine = null;
async function trStartRec() {
  const id = $('micIn').value; const stream = await navigator.mediaDevices.getUserMedia(micConstraints(id));
  const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1), chunks = []; proc.onaudioprocess = e => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); src.connect(proc); proc.connect(ctx.destination);
  trRecState = { stream, ctx, proc, chunks, t: setTimeout(trStopRec, 20000) }; $('trRec').textContent = '■ Stop'; $('trRec').classList.add('rec'); $('trStat').textContent = 'Recording… read the sentence, then press Stop';
}
async function trStopRec() {
  const s = trRecState; if (!s) return; trRecState = null; clearTimeout(s.t); s.proc.disconnect(); s.stream.getTracks().forEach(t => t.stop());
  const rate = s.ctx.sampleRate; s.ctx.close(); $('trRec').textContent = '● Record'; $('trRec').classList.remove('rec');
  const w = toWav(s.chunks, rate); if (w.seconds < 0.6) { $('trStat').textContent = 'Too short, try again'; return; }
  if (w.peak < 0.01) { $('trStat').textContent = 'Almost no signal: check the real mic selected in Settings'; return; }
  const buf = w.buf;
  $('trStat').textContent = 'Scoring with every engine…'; $('trRec').disabled = true;
  try { const rec = await TR('save', { lang: trCur.lang, text: trCur.text, wav: buf, peak: +w.peak.toFixed(3), zcr: +w.zcr.toFixed(3) }); $('trRes').innerHTML = '<table><tr><th>Engine</th><th>Heard</th><th>Error</th></tr>' + Object.entries(rec.results).map(([e, x]) => `<tr><td>${esc(e)}</td><td>${esc(x.text || x.error || '')}</td><td>${pct(x.wer)}</td></tr>`).join('') + '</table>'; $('trStat').textContent = 'Saved. Next sentence ready.'; }
  catch (e) { $('trStat').textContent = e.message; }
  await trRefresh();
}
$('trRec').onclick = () => trRecState ? trStopRec() : trStartRec().catch(e => { $('trStat').textContent = 'Mic: ' + e.message; });
$('trSkip').onclick = () => { if (trCur) { trSkipSet.add(trCur.lang + trCur.text); trRefresh(); } };
$('trEngine').onchange = () => TR('setSettings', { engine: $('trEngine').value });
$('trBest').onclick = async () => { if (!trBestEngine) return; await TR('setSettings', { engine: trBestEngine }); $('trStat').textContent = 'Engine set to ' + trBestEngine; trRefresh(); };
$('glAdd').onclick = async () => { const a = $('glA').value.trim(), b = $('glB').value.trim(); if (!a || !b) return; const g = await TR('glossary'); g[a] = b; await TR('setGlossary', { g }); $('glA').value = $('glB').value = ''; trRefresh(); };
$('vpEnroll').onclick = async () => { $('vpStat').textContent = 'enrolling…'; try { const n = await TR('enroll'); const sc = await TR('selfScores'); $('vpStat').textContent = 'enrolled from ' + n + ' recordings' + (sc.length ? ' · your own similarity ' + Math.min(...sc).toFixed(2) + '–' + Math.max(...sc).toFixed(2) : ''); } catch (e) { $('vpStat').textContent = e.message; } };
$('vpOn').onchange = () => TR('setSettings', { voiceprint: $('vpOn').checked }); $('vpThr').oninput = () => { $('vpThrT').textContent = (+$('vpThr').value).toFixed(2); }; $('vpThr').onchange = () => TR('setSettings', { threshold: +$('vpThr').value });
$('trExp').onclick = async () => { try { const d = await TR('export'); if (d) $('trStat').textContent = 'Exported to ' + d; } catch (e) { $('trStat').textContent = e.message; } };
$('trClr').onclick = async () => { if (confirm('Delete ALL training recordings and scores? (glossary and settings stay)')) { await TR('clear'); trRefresh(); } };
document.querySelectorAll('.ntab').forEach(b => b.addEventListener('click', () => { if (b.dataset.p === 'pTrain') trRefresh().catch(e => { $('trStat').textContent = e.message; }); }));

// Spoken language (shared by Voice and Assistant tabs): English by default, forced for the speech models; Auto = detect.
document.querySelectorAll('.langSel').forEach(s => s.onchange = async () => { await window.api.tr('setSettings', { lang: s.value }); document.querySelectorAll('.langSel').forEach(o => o.value = s.value); });
window.api.tr('settings').then(s => document.querySelectorAll('.langSel').forEach(o => o.value = s.lang || 'en')).catch(() => {});
