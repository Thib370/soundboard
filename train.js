// Voice training: guided sentences -> recordings + what each engine heard -> scores (WER), personal glossary, voice print.
// Data lives in %APPDATA%\soundboard-mic\training (wav/, dataset.jsonl, glossary.json, voiceprint.json, settings.json); never in git.
const fs = require('fs'), path = require('path');
const SENT = {
  fr: ["Bonjour, ceci est un test de ma voix.", "Envoie un message dans le chat des Guignols.", "Dans le chat Daily meeting, dis que j'arrive dans cinq minutes.", "Joue le son miaou.", "Coupe mon micro.", "Remets mon micro.", "Vérifie mes messages Teams.", "Quitte la réunion maintenant.", "Rejoins la réunion Daily meeting.", "Est-ce que tu peux résumer ce document en trois points ?", "Oui, c'est bon, envoie.", "Non, annule.", "Peux-tu regarder le dernier commit et me dire ce qui a changé ?", "Je voudrais que tu ouvres le dossier du projet.", "Quelle heure est-il à Paris ?", "Ajoute une tâche à ma liste pour demain matin.", "Le serveur ne répond plus depuis ce matin.", "Merci beaucoup, à tout à l'heure.", "Peux-tu lancer les tests et me donner le résultat ?", "Thibault Havard est connecté sur Teams.", "Cherche les messages de mes collègues d'hier.", "Parle plus lentement s'il te plaît.", "Active le mode confiance.", "Arrête tout de suite.", "Qu'est-ce que tu as compris de ma demande ?", "Mets la musique à un volume plus bas.", "Écris une réponse polie pour ce courriel.", "Le déploiement est terminé sans erreur.", "Combien de temps reste-t-il avant la réunion ?", "Redémarre l'application, puis vérifie que tout fonctionne."],
  en: ["Hello, this is a test of my voice.", "In the Guignols chat, say good morning everyone.", "In the Daily meeting chat, say I am joining in five minutes.", "Play the sound MIAOU.", "Mute my mic.", "Unmute my mic.", "Check my Teams messages.", "Leave the meeting now.", "Join the Daily meeting.", "Can you summarize this document in three points?", "Yes, that is fine, send it.", "No, cancel that.", "Can you look at the last commit and tell me what changed?", "I would like you to open the project folder.", "What time is it in Paris?", "Add a task to my list for tomorrow morning.", "The server has not answered since this morning.", "Thank you very much, see you later.", "Can you run the tests and give me the result?", "Thibault Havard is online on Teams.", "Search for my colleagues' messages from yesterday.", "Please speak more slowly.", "Enable trust mode.", "Stop everything right now.", "What did you understand from my request?", "Turn the music down a little.", "Write a polite answer to this email.", "The deployment finished without any error.", "How long is left before the meeting?", "Restart the application, then check that everything works."]
};
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
function wer(ref, hyp) {
  const r = norm(ref).split(' ').filter(Boolean), h = norm(hyp).split(' ').filter(Boolean); if (!r.length) return h.length ? 1 : 0;
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]); for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  return d[r.length][h.length] / r.length;
}
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const cos = (a, b) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return s / (Math.sqrt(x * y) || 1); };
function create({ dir, engines, embed }) {
  const wavDir = path.join(dir, 'wav'), ds = path.join(dir, 'dataset.jsonl'), gl = path.join(dir, 'glossary.json'), vp = path.join(dir, 'voiceprint.json'), st = path.join(dir, 'settings.json');
  const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }, wj = (f, v) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 1)); };
  const records = () => { try { return fs.readFileSync(ds, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  const writeAll = rs => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(ds, rs.map(r => JSON.stringify(r)).join('\n') + (rs.length ? '\n' : '')); };
  const api = {
    sentences: () => { const done = new Set(records().filter(r => r.cap === 2).map(r => r.lang + '|' + r.text) ); /* only clean recordings count: pre-fix ones stay as the "before" benchmark */ const out = []; for (let i = 0; i < 30; i++) for (const l of ['fr', 'en']) out.push({ lang: l, text: SENT[l][i], done: done.has(l + '|' + SENT[l][i]) }); return out; },
    settings: () => ({ lang: 'en', engine: 'cohere', voiceprint: false, threshold: 0.45, ...rj(st, {}) }),
    setSettings: p => { const s = { ...api.settings(), ...p }; wj(st, s); return s; },
    glossary: () => rj(gl, {}),
    setGlossary: g => { const o = {}; for (const [k, v] of Object.entries(g || {})) { const a = String(k).trim().slice(0, 60), b = String(v).trim().slice(0, 60); if (a && b && norm(a) !== norm(b)) o[a] = b; } wj(gl, o); return o; },
    /** Applies the personal glossary (heard -> meant, whole words, case-insensitive). */
    /** Command memory: whole-phrase corrections learned from training (what the engines heard for a short command -> the command), then close matches (<=30% of the letters) to a known short command. */
    phrases() { const rs = records().filter(r => r.cap === 2); const key = rs.length + ':' + (rs[rs.length - 1] || {}).id; if (api._pk === key) return api._pm; const m = new Map(), bad = new Set(), cmds = new Map();
      for (const r of rs) { if (norm(r.text).split(' ').length > 6) continue; cmds.set(norm(r.text), r.text); for (const x of Object.values(r.results || {})) { const h = norm(x.text); if (!h || h === norm(r.text)) continue; if (m.has(h) && m.get(h) !== r.text) bad.add(h); else m.set(h, r.text); } }
      bad.forEach(h => m.delete(h)); api._pk = key; api._pm = { m, cmds }; return api._pm; },
    corrected(text) { const n = norm(text); if (!n) return text; const { m, cmds } = api.phrases(); if (m.has(n)) return m.get(n); if (n.split(' ').length <= 5) { let best = null, bd = 9; for (const [c, orig] of cmds) { const d = lev(n, c); if (d < bd) { bd = d; best = orig; } } if (best && bd <= Math.floor(norm(best).length * 0.3) && bd > 0) return best; } return text; },
    apply: text => { text = api.corrected(text); let t = String(text); for (const [a, b] of Object.entries(api.glossary())) t = t.replace(new RegExp('(?<![\\p{L}\\p{N}])' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'giu'), b); return t; },
    hint: () => Object.values(api.glossary()).join(', '),
    async save({ lang, text, wav, peak, zcr }) {
      if (!SENT[lang] || !SENT[lang].includes(text)) throw new Error('unknown sentence'); fs.mkdirSync(wavDir, { recursive: true });
      const id = Date.now().toString(36), file = path.join(wavDir, id + '.wav'); fs.writeFileSync(file, Buffer.from(wav));
      const results = {}; for (const e of await engines.list()) { const t0 = Date.now(); try { const h = await engines.run(e, file, lang, ''); results[e] = { text: h, wer: +wer(text, h).toFixed(3), ms: Date.now() - t0 }; } catch (err) { results[e] = { text: '', wer: 1, error: String(err.message).slice(0, 80) }; } }
      const rec = { id, lang, text, at: new Date().toISOString(), cap: 2, peak, zcr, results }; /* cap 2 = fixed capture (sinc resample, no browser DSP) */ fs.appendFileSync(ds, JSON.stringify(rec) + '\n'); return rec;
    },
    records,
    /** Old (pre-fix) vs new recordings, to prove the fix: average error of the best engine and signal zero-crossing rate. */
    compare() { const f = a => { const e = {}; for (const r of a) for (const [k, x] of Object.entries(r.results || {})) { (e[k] ||= []).push(x.wer); } const best = Object.entries(e).map(([k, v]) => [k, v.reduce((s, y) => s + y, 0) / v.length]).sort((p, q) => p[1] - q[1])[0]; const z = a.filter(r => typeof r.zcr === 'number'); return { n: a.length, best: best ? best[0] : null, wer: best ? +best[1].toFixed(3) : null, zcr: z.length ? +(z.reduce((s, r) => s + r.zcr, 0) / z.length).toFixed(3) : null }; }; const all = records(); return { before: f(all.filter(r => r.cap !== 2)), after: f(all.filter(r => r.cap === 2)) }; },
    remove: id => { writeAll(records().filter(r => r.id !== id)); try { fs.unlinkSync(path.join(wavDir, id + '.wav')); } catch {} return true; },
    clear: () => { try { fs.rmSync(wavDir, { recursive: true, force: true }); fs.rmSync(ds, { force: true }); } catch {} return true; },
    scores: () => { const all = records(), clean = all.filter(r => r.cap === 2), rs = clean.length ? clean : all, by = {}; /* after the capture fix only clean recordings count; old ones stay as the "before" benchmark */ for (const r of rs) for (const [e, x] of Object.entries(r.results || {})) { const b = by[e] ||= { n: 0, w: 0, ms: 0, fr: [0, 0], en: [0, 0] }; b.n++; b.w += x.wer; b.ms += x.ms || 0; const l = b[r.lang]; l[0]++; l[1] += x.wer; } return Object.entries(by).map(([e, b]) => ({ engine: e, n: b.n, wer: +(b.w / b.n).toFixed(3), fr: b.fr[0] ? +(b.fr[1] / b.fr[0]).toFixed(3) : null, en: b.en[0] ? +(b.en[1] / b.en[0]).toFixed(3) : null, ms: Math.round(b.ms / b.n) })).sort((a, b) => a.wer - b.wer); },
    exportTo(to) { const dst = path.join(String(to), 'soundboard-voice-' + new Date().toISOString().slice(0, 10)); fs.cpSync(dir, dst, { recursive: true }); return dst; },
    async enroll() { const rs = records(); if (rs.length < 8) throw new Error('Record at least 8 sentences first'); let sum = null, n = 0; for (const r of rs) { const f = path.join(wavDir, r.id + '.wav'); if (!fs.existsSync(f)) continue; const e = await embed(f); if (!sum) sum = e.map(() => 0); e.forEach((v, i) => { sum[i] += v; }); n++; } if (!n) throw new Error('No recordings'); wj(vp, { n, embedding: sum.map(v => v / n), at: new Date().toISOString() }); return n; },
    enrolled: () => { const v = rj(vp, null); return v ? v.n : 0; },
    /** Similarity (cosine) between a clip and the enrolled voice, or null when not enrolled. */
    async verify(wavFile) { const v = rj(vp, null); if (!v) return null; return cos(v.embedding, await embed(wavFile)); },
    /** Self-test: similarity of every recording to the enrolled average (to pick a threshold). */
    async selfScores() { const v = rj(vp, null); if (!v) return []; const out = []; for (const r of records()) { const f = path.join(wavDir, r.id + '.wav'); if (fs.existsSync(f)) out.push(cos(v.embedding, await embed(f))); } return out; }
  };
  return api;
}
module.exports = { create, wer, norm, SENT };
