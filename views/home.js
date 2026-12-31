// View: Home / dashboard tab. Pure DOM (textContent only, no innerHTML); data comes from main via window.api.dash.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ago = t => { if (!t) return ''; const s = Math.max(0, (Date.now() - (typeof t === 'number' ? t : Date.parse(t))) / 1000); return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' d'; };
const DOT = { up: 'ok', starting: 'warn', down: 'bad', failed: 'bad', unknown: 'idle', connected: 'ok', captions: 'ok', disconnected: 'idle', ok: 'ok', running: 'warn', failed_run: 'bad', error: 'bad', skipped: 'idle', cancelled: 'idle' };
const TEAMS = { disconnected: 'not connected', connected: 'connected', captions: 'reading captions' };

export function mountHome({ api, root, nowPlaying, stopAll, gotoTab }) {
  let st = null;
  const card = (id, title, extra) => { const c = el('div', 'card hcard'); c.id = id; const h = el('h3', null, title); if (extra) h.append(...extra); c.append(h, el('div', 'hbody')); return c; };
  const btn = (t, f, title) => { const b = el('button', 'mini', t); if (title) b.title = title; b.onclick = f; return b; };
  const ghRefresh = btn('refresh', () => { ghBody().replaceChildren(el('span', 'hint', 'Loading…')); api.dash('github', { force: true }).catch(e => say(e)); });
  const alClear = btn('clear', () => api.dash('clearAlerts', {}));
  root.replaceChildren(card('hSvc', 'Services'), card('hAlerts', 'Alerts', [alClear]), card('hGh', 'GitHub', [ghRefresh]), card('hNow', 'Now playing'), card('hAct', 'Quick actions'));
  const body = id => root.querySelector('#' + id + ' .hbody'), ghBody = () => body('hGh');
  const say = e => { const m = document.getElementById('msg'); if (m) m.textContent = String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); };
  const link = (text, url) => { const a = el('a', 'hlink', text); a.href = '#'; a.onclick = e => { e.preventDefault(); if (url) api.dash('open', { url }).catch(say); }; return a; };
  const row = (dot, ...kids) => { const r = el('div', 'hrow'); r.append(el('i', 'dot ' + (DOT[dot] || 'idle')), ...kids); return r; };

  function drawServices() {
    const b = body('hSvc'); b.replaceChildren();
    (st.services || []).forEach(s => {
      const txt = s.status + (s.status === 'up' && s.upSince ? ' · ' + ago(s.upSince) : '') + (s.startedByUs ? ' · started by DAMY' : '') + (s.lastError ? ' · ' + s.lastError : '') + (!s.autoStart ? ' · monitor only' : '');
      const r = row(s.status, el('b', null, s.label), el('span', 'hint', txt));
      if (s.status !== 'up' && s.canStart) r.append(btn('start', () => api.dash('start', { name: s.name }).catch(say)));
      b.append(r);
    });
    b.append(row(st.bridge.status, el('b', null, 'Bridge'), el('span', 'hint', st.bridge.status === 'up' ? 'port ' + st.bridge.port + ' · ' + st.bridge.clients + ' client(s)' : 'not running')));
    const t = st.teams; b.append(row(t.state, el('b', null, 'Teams'), el('span', 'hint', (TEAMS[t.state] || t.state) + (t.detail ? ' · ' + t.detail : ''))));
  }
  function drawAlerts() {
    const b = body('hAlerts'); b.replaceChildren(); const l = st.alerts || [];
    if (!l.length) return b.append(el('span', 'hint', 'No alerts. Teams mentions and PROne warnings show here.'));
    l.slice(0, 12).forEach(a => b.append(row(a.level === 'crit' ? 'failed' : a.level === 'warn' ? 'starting' : 'unknown', el('b', null, a.source === 'teams' ? (a.who || 'Teams') : 'PROne'), el('span', null, a.text), el('span', 'hint', ago(a.t)))));
  }
  function drawGithub() {
    const b = ghBody(), g = st.github; b.replaceChildren();
    if (!g) return b.append(el('span', 'hint', 'Loading…'));
    if (!g.ok) return b.append(el('span', 'hint', 'GitHub unavailable: ' + (g.error || '') + ' (needs `gh auth login` in WSL)'));
    const sec = (title, list, f) => { b.append(el('div', 'hsub', title + ' (' + list.length + ')')); if (!list.length) b.append(el('span', 'hint', 'none')); list.slice(0, 8).forEach(x => b.append(f(x))); };
    const pr = p => row(p.draft ? 'unknown' : 'up', link(p.repo.split('/').pop() + ' #' + p.number, p.url), el('span', null, p.title), el('span', 'hint', ago(p.updatedAt)));
    sec('Review requested', g.review, pr); sec('My open PRs', g.mine, pr);
    sec('CI · ' + g.repos.join(', '), g.runs, r => row(r.state === 'failed' ? 'failed_run' : r.state, link(r.repo.split('/').pop(), r.url), el('span', null, r.workflow + ' · ' + r.branch), el('span', 'hint', r.state + ' · ' + ago(r.createdAt))));
    b.append(el('div', 'hint', '@' + g.login + ' · updated ' + ago(g.at)));
  }
  function drawNow() {
    const b = body('hNow'); b.replaceChildren(); const p = nowPlaying();
    b.append(el('span', null, p.length ? '🔊 ' + p.join(', ') : 'Nothing playing.'));
    b.append(el('div', 'row'), btn('■ Stop', stopAll), btn('🎵 PROne music', () => gotoTab('prone'), 'Open the PROne tab (music, audio routed through DAMY)'));
  }
  async function drawActions() {
    const b = body('hAct'); b.replaceChildren();
    b.append(btn('🎵 Soundboard', () => gotoTab('sb')), btn('🌐 PROne', () => gotoTab('prone')), btn('⧉ Pad', () => api.padNew()), btn('☀ Teams brief', () => api.dash('action', { name: 'teamsBrief' }).catch(say)));
    const lab = el('label', 'hint'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!(await api.dash('action', { name: 'autostart' }).catch(() => false));
    cb.onchange = () => api.dash('action', { name: cb.checked ? 'autostartOn' : 'autostartOff' }).catch(say); lab.append(cb, ' Start with Windows (in tray)');
    b.append(el('div', 'hint', 'Ctrl+Alt+D shows / hides DAMY from anywhere. Closing the window keeps DAMY in the tray.'), lab);
  }
  const draw = d => { st = d; drawServices(); drawAlerts(); drawGithub(); drawNow(); };
  api.onDashState(draw); api.dash('state').then(draw); drawActions(); setInterval(() => { if (st && !root.hidden) drawNow(); }, 2000);
  return { refresh: () => api.dash('state').then(draw) };
}
