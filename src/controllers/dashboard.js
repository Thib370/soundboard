// Controller: dashboard IPC ('dash' invoke) + background polling. All renderer inputs are validated here.
const { ghUrl } = require('../models/github.js');

function setupDashboard({ ipcMain, send, services, github, alerts, teamsState, bridgeInfo, proneStatus, openExternal, actions = {}, log = () => {}, timers = { setInterval, clearInterval }, tickMs = 15000, proneMs = 60000, ghMs = 300000 }) {
  const byName = n => services.find(s => s.name === n);
  const snapshot = () => {
    let br = null; try { const i = bridgeInfo(); br = { status: i && i.port ? 'up' : 'down', port: i && i.port || 0, clients: i && i.clients || 0 }; } catch { br = { status: 'down', port: 0, clients: 0 }; }
    const tm = teamsState() || {};
    return { at: Date.now(), services: services.map(s => s.state()), bridge: br, teams: { state: String(tm.state || 'disconnected'), detail: String(tm.detail || '').slice(0, 120) }, alerts: alerts.list(), github: github.cached() };
  };
  const push = () => { try { send('dash-state', snapshot()); } catch {} };
  async function tickServices() { await Promise.all(services.map(s => s.tick().catch(e => log('tick ' + s.name + ': ' + e.message)))); push(); }
  async function tickProne() {
    const p = byName('prone'); if (!p || p.state().status !== 'up') return;
    try { const s = await proneStatus(); const { proneAlerts } = require('../models/alerts.js'); alerts.replaceSource('prone', proneAlerts(s)); push(); } catch {}
  }
  async function tickGithub(force) { await github.summary(force); push(); }

  const handlers = {
    state: () => snapshot(),
    github: a => github.summary(!!(a && a.force === true)).then(r => { push(); return r; }),
    start: async a => { const s = byName(a && a.name); if (!s) throw new Error('Unknown service'); const r = await s.kick(); push(); return r; },
    open: a => { const u = ghUrl(a && a.url) || (a && /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/?[\w\/#?=&.-]*$/.test(a.url) ? a.url : ''); if (!u) throw new Error('URL not allowed'); openExternal(u); return true; },
    clearAlerts: a => { alerts.clear(a && typeof a.source === 'string' ? a.source.slice(0, 20) : undefined); push(); return true; },
    action: a => { const f = actions[a && a.name]; if (typeof a?.name !== 'string' || !Object.prototype.hasOwnProperty.call(actions, a.name) || typeof f !== 'function') throw new Error('Unknown action'); return f(); },
  };
  ipcMain.handle('dash', async (_e, m, a) => { if (typeof m !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, m)) throw new Error('Unknown dashboard call'); return handlers[m](a && typeof a === 'object' ? a : {}); });

  const ids = [];
  const start = () => {
    tickServices(); setTimeout(() => tickProne(), 5000); setTimeout(() => tickGithub(false).catch(() => {}), 8000);
    ids.push(timers.setInterval(tickServices, tickMs), timers.setInterval(tickProne, proneMs), timers.setInterval(() => tickGithub(true).catch(() => {}), ghMs));
  };
  const stop = () => ids.splice(0).forEach(i => timers.clearInterval(i));
  return { start, stop, push, snapshot, handlers, tickServices, tickProne };
}
module.exports = { setupDashboard };
