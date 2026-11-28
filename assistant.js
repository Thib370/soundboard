// Local agent assistant: talks to `opencode serve` (HTTP, basic auth) with the same session / model / agent / permission / question
// calls as the PROne assistant, minus profiles. Voice side lives in the router (voice -> handle(text)); the UI polls poll(sid).
// Safety (same as PROne): every tool call asks; "once" or "reject" only (never "always"); physical actions need an on-screen confirm.
const fs = require('fs'), path = require('path');
const PHYSICAL = /shutdown|poweroff|power\.off|\bhalt\b|reboot|restart-computer|stop-computer|wake-tower|wakeonlan|etherwake|\bwol\b|\/api\/power|\/api\/wake|rundll32[^|;&]*sleep|systemctl\s+(suspend|hibernate)/i;
const PERMISSIONS = [
  { action: '*', resource: '*', effect: 'ask' }, { action: 'read', resource: '*', effect: 'allow' }, { action: 'glob', resource: '*', effect: 'allow' }, { action: 'grep', resource: '*', effect: 'allow' },
  { action: 'webfetch', resource: '*', effect: 'allow' }, { action: 'websearch', resource: '*', effect: 'allow' }, { action: 'skill', resource: '*', effect: 'allow' }, { action: 'question', resource: '*', effect: 'allow' },
  { action: 'external_directory', resource: '*/.config/prone/*', effect: 'deny' }, { action: 'external_directory', resource: '*/.local/share/vault/*', effect: 'deny' },
  { action: 'read', resource: '*assistant.env', effect: 'deny' }, { action: 'read', resource: '*backend.env', effect: 'deny' }, { action: 'read', resource: '*vault.enc', effect: 'deny' }];
const DEFAULTS = { url: 'http://127.0.0.1:4096', password: '', dir: '/mnt/d/DEV', agent: 'damy', model: 'github-copilot/claude-sonnet-5.5', speak: true, autoListen: false };
const ID = /^[A-Za-z0-9_]{8,64}$/;
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Short spoken version of a reply: no code, no markdown, first two sentences. */
function speakable(t) {
  const code = /```/.test(t); let s = String(t).replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>|]/g, ' ').replace(/^\s*[-•]\s+/gm, '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^(.{1,300}?[.!?])(\s|$)(.{1,200}?[.!?])?(\s|$)/); s = m ? (m[1] + (m[3] ? ' ' + m[3] : '')) : s.slice(0, 300);
  return s + (code ? ' Details are on screen.' : '');
}
class Assistant {
  constructor({ file, speak, listen, notify, yesNo }) { this.file = file; this.speak = speak; this.listen = listen; this.notify = notify; this.yesNo = yesNo; this.sid = null; this.tabActive = false; this.watching = false; this.seen = new Set(); this.pend = null; this.trust = false; this.halt = 0; }
  cfg() { let c = {}; try { c = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {} return { ...DEFAULTS, ...c }; }
  setCfg(p) { const c = { ...this.cfg(), ...p }; fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(c, null, 1)); return c; }
  active() { return this.tabActive; }
  async oc(method, p, body, timeout = 20000) {
    const c = this.cfg(), h = { 'content-type': 'application/json' }; if (c.password) h.authorization = 'Basic ' + Buffer.from('opencode:' + c.password).toString('base64');
    let r; try { r = await fetch(c.url.replace(/\/$/, '') + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout) }); }
    catch { throw new Error('OpenCode does not answer (opencode-serve stopped?)'); }
    const txt = await r.text(); let j = {}; try { j = txt ? JSON.parse(txt) : {}; } catch {}
    if (!r.ok) throw new Error('opencode: ' + (j.message || r.status)); return j;
  }
  async status() { try { const i = await this.oc('GET', '/api/info', undefined, 4000); return { ok: true, version: i.version }; } catch (e) { return { ok: false, error: e.message }; } }
  async sessions() { const r = await this.oc('GET', '/api/session?limit=50&order=desc'); return (r.data || []).filter(s => (s.metadata || {}).source === 'soundboard' && !s.archived && !(s.time || {}).archived).map(s => ({ id: s.id, title: s.title || '', updated: (s.time || {}).updated || 0 })); }
  async models() { const r = await this.oc('GET', '/api/model'); return (r.data || []).filter(m => m.enabled !== false && (m.type || 'chat') === 'chat' && m.status !== 'deprecated').map(m => { const c = (m.cost || [{}])[0] || {}; return { id: m.id, providerID: m.providerID, name: m.name || m.id, free: !(c.input || c.output) }; }).sort((a, b) => (b.free - a.free) || a.providerID.localeCompare(b.providerID) || a.name.localeCompare(b.name)); }
  async create() {
    const c = this.cfg(), [pid, ...rest] = c.model.split('/'), mid = rest.join('/'); let ok = false; try { ok = (await this.models()).some(m => m.id === mid && m.providerID === pid); } catch {}
    const d = new Date(), r = await this.oc('POST', '/api/session', { agent: c.agent, ...(ok ? { model: { id: mid, providerID: pid } } : {}), title: 'Soundboard assistant · ' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + d.toTimeString().slice(0, 5), location: { directory: c.dir }, metadata: { source: 'soundboard' }, permissions: PERMISSIONS });
    this.sid = r.data.id; this.seen.clear(); return this.sid;
  }
  use(sid) { if (!ID.test(sid)) throw new Error('bad session'); this.sid = sid; this.seen.clear(); return sid; }
  async rename(sid, title) { if (!ID.test(sid) || !title || title.length > 120) throw new Error('bad title'); await this.oc('PATCH', '/api/session/' + sid, { title }); }
  async archive(sid) { if (!ID.test(sid)) throw new Error('bad session'); await this.oc('PATCH', '/api/session/' + sid, { archived: true }); if (this.sid === sid) this.sid = null; }
  async compact(sid) { await this.oc('POST', `/api/session/${sid}/compact`, {}, 60000); }
  async setModel(sid, id, providerID) { if (!(await this.models()).some(m => m.id === id && m.providerID === providerID)) throw new Error('unknown model'); await this.oc('POST', `/api/session/${sid}/model`, { model: { id, providerID } }); this.setCfg({ model: providerID + '/' + id }); }
  async setAgent(sid, a) { if (!['plan', 'build'].includes(a)) throw new Error('plan or build'); await this.oc('POST', `/api/session/${sid}/agent`, { agent: a === 'plan' ? 'plan' : this.cfg().agent }); }
  async prompt(sid, text) { text = String(text || '').trim(); if (!ID.test(sid) || !text || text.length > 20000) throw new Error('empty or too long'); await this.oc('POST', `/api/session/${sid}/prompt`, { text }, 60000); this.watch(sid); }
  /** RED STOP: interrupt every running session of this app, leave trust mode, drop pending questions. */
  async stopAll() {
    this.trust = false; this.pend = null; this.halt = Date.now(); let n = 0;
    try { const act = (await this.oc('GET', '/api/session/active', undefined, 5000)).data || {}, mine = new Set((await this.sessions()).map(s => s.id)); if (this.sid) mine.add(this.sid);
      for (const id of Object.keys(act)) if (mine.has(id)) { await this.interrupt(id).catch(() => {}); n++; } } catch {}
    this.notify('update'); return n;
  }
  async interrupt(sid) { return this.oc('POST', `/api/session/${sid}/interrupt`); }
  async poll(sid) {
    if (!ID.test(sid)) throw new Error('bad session');
    const [m, act, pm, fm] = await Promise.all([this.oc('GET', `/api/session/${sid}/message?order=desc&limit=60`), this.oc('GET', '/api/session/active'), this.oc('GET', `/api/session/${sid}/permission`), this.oc('GET', `/api/session/${sid}/form`).catch(() => ({ data: [] }))]);
    const messages = (m.data || []).reverse(), busy = !!(act.data && act.data[sid]);
    const perms = (pm.data || []).map(p => ({ ...p, physical: PHYSICAL.test((p.resources || []).join(' ')) }));
    const forms = (fm.data || []).filter(f => { const st = (f.state || {}).status; return !st || st === 'pending'; }).map(f => ({ id: f.id, title: f.title || '', fields: f.fields || [] }));
    return { messages, busy, perms, forms };
  }
  async permReply(sid, rid, decision, confirmPhysical) {
    if (!ID.test(sid) || !ID.test(rid) || !['once', 'reject'].includes(decision)) throw new Error('bad request');
    if (decision === 'once') { const p = ((await this.oc('GET', `/api/session/${sid}/permission/${rid}`)).data) || {}; if (PHYSICAL.test((p.resources || []).join(' ')) && confirmPhysical !== true) throw new Error('Physical action: confirm on screen'); }
    await this.oc('POST', `/api/session/${sid}/permission/${rid}/reply`, { decision });
  }
  async formReply(sid, fid, answer) { await this.oc('POST', `/api/session/${sid}/form/${fid}/reply`, { answer }); }
  async formCancel(sid, fid) { await this.oc('DELETE', `/api/session/${sid}/form/${fid}?message=` + encodeURIComponent('Cancelled by user')); }
  /** Voice/typed entry: answers a pending permission or question first, "stop" interrupts, anything else is a prompt. */
  async handle(text) {
    const sid = this.sid || await this.create(); this.notify('echo', text);
    if (this.pend && this.pend.sid === sid) {
      const p = this.pend;
      if (p.kind === 'perm') {
        const yn = this.yesNo(text); if (yn === null) return this.speak('Say yes or no.').then(() => this.listen());
        this.pend = null; if (yn && p.physical) { this.notify('physical'); return this.speak('Physical action: confirm it on screen.'); }
        await this.permReply(sid, p.id, yn ? 'once' : 'reject', false); return this.watch(sid);
      }
      if (p.kind === 'form') { this.pend = null; const f = p.form, fld = f.fields[0]; let v = String(text).trim(); const o = (fld.options || []).find(x => norm(v).includes(norm(x.label || x.value))); if (o) v = o.value; await this.formReply(sid, f.id, { [fld.key]: fld.type === 'multiselect' ? [v] : v }); return this.watch(sid); }
    }
    if (/^\s*(stop|arrete|annule|cancel)\b/i.test(norm(text))) { await this.interrupt(sid); this.notify('update'); return this.speak('Stopped.'); }
    await this.prompt(sid, text); this.notify('update');
  }
  /** Background loop while a prompt runs: speaks permission/question requests, then a short summary of the reply. */
  async watch(sid) {
    if (this.watching) return; this.watching = true; const t0 = Date.now(); let idle = 0;
    try {
      for (let i = 0; i < 1500; i++) {
        await new Promise(r => setTimeout(r, 1200)); if (sid !== this.sid) return;
        if (this.halt > t0) return; let s; try { s = await this.poll(sid); } catch { if (++idle > 5) return; continue; }
        this.notify('update');
        if (this.trust) for (const p of s.perms) if (!p.physical && !this.seen.has(p.id)) { this.seen.add(p.id); await this.permReply(sid, p.id, 'once', false).catch(() => {}); this.notify('update'); } // trust mode: non-physical tool calls go through
        if (this.trust) s.perms = s.perms.filter(p => p.physical);
        const perm = s.perms.find(p => !this.seen.has(p.id)); if (perm) { this.seen.add(perm.id); this.pend = { kind: 'perm', sid, id: perm.id, physical: perm.physical }; const what = String(perm.action || '') + ' ' + (perm.resources || []).join(' ').slice(0, 120); await this.speak(perm.physical ? 'Physical action requested: ' + what + '. Confirm on screen.' : 'Permission: ' + what + '. Yes or no?'); if (!perm.physical && this.tabActive) this.listen(); continue; }
        const form = s.forms.find(f => !this.seen.has(f.id)); if (form) { this.seen.add(form.id); this.pend = { kind: 'form', sid, form }; const fl = form.fields[0] || {}; await this.speak((form.title || fl.title || 'Question') + '. ' + (fl.options || []).map(o => o.label || o.value).join(', ')); if (this.tabActive) this.listen(); continue; }
        if (!s.busy && !s.perms.length && !s.forms.length) {
          if (Date.now() - t0 < 2500) continue;
          const last = [...s.messages].reverse().find(m => m.type === 'assistant'), txt = last ? (last.content || []).filter(p => p.type === 'text').map(p => p.text).join('\n').trim() : '';
          const c = this.cfg(); if (txt && c.speak) await this.speak(speakable(txt)); if (c.autoListen && this.tabActive) this.listen(); return;
        }
      }
    } finally { this.watching = false; this.notify('update'); }
  }
}
module.exports = { Assistant, speakable };
