// Model: dashboard alerts (Teams mentions, PROne status warnings). Bounded, deduplicated, newest first.
const LEVELS = ['info', 'warn', 'crit'];
class AlertStore {
  constructor({ max = 50, now = Date.now } = {}) { this.max = max; this.now = now; this.items = []; }
  add(a) {
    if (!a || typeof a.text !== 'string' || !a.text.trim()) return null;
    const it = { key: String(a.key || a.source + ':' + a.text).slice(0, 200), source: String(a.source || 'app').slice(0, 20), level: LEVELS.includes(a.level) ? a.level : 'info', text: a.text.trim().slice(0, 300), who: a.who ? String(a.who).slice(0, 80) : '', t: a.t || this.now() };
    this.items = [it, ...this.items.filter(x => x.key !== it.key)].slice(0, this.max); return it;
  }
  // Replace every alert of one source (e.g. PROne status snapshot) with the given list.
  replaceSource(source, list) { this.items = this.items.filter(x => x.source !== source); (list || []).slice().reverse().forEach(a => this.add({ ...a, source })); }
  clear(source) { this.items = source ? this.items.filter(x => x.source !== source) : []; }
  list() { return this.items.slice(); }
}
// PROne /api/status -> warnings (levels warn/crit, failed probes). Pure.
function proneAlerts(s) {
  const out = []; if (!s || typeof s !== 'object') return out;
  const lv = (x, text) => { if (x && (x.level === 'warn' || x.level === 'crit')) out.push({ key: 'prone:' + text, level: x.level, text: text + (x.pct != null ? ' ' + x.pct + '%' : '') }); };
  lv(s.pc && s.pc.disk_d, 'PC disk'); lv(s.nas && s.nas.disk, 'NAS disk'); lv(s.nas && s.nas.backup, 'NAS backup age');
  if (s.nas && s.nas.reachable === false) out.push({ key: 'prone:nas', level: 'crit', text: 'NAS unreachable' });
  (Array.isArray(s.services) ? s.services : []).forEach(x => { if (x && x.ok === false) out.push({ key: 'prone:svc:' + x.name, level: 'warn', text: String(x.name) + ' down' }); });
  return out;
}
module.exports = { AlertStore, proneAlerts };
