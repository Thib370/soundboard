// Voice side (platform-agnostic): local Whisper speech-to-text, command parsing (regex first, local Ollama fallback), Windows text-to-speech.
const { spawn, execFile } = require('child_process'), fs = require('fs'), path = require('path');
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let dataRef = null, vcfg = () => ({}), srv = null;
const configure = (d, getCfg) => { dataRef = d; if (getCfg) vcfg = getCfg; };
const base = () => String(vcfg().sttUrl || 'http://127.0.0.1:8795').replace(/\/$/, ''), tbase = () => String(vcfg().ttsUrl || vcfg().sttUrl || 'http://127.0.0.1:8795').replace(/\/$/, '');
const hdr = () => vcfg().token ? { 'x-sb-token': vcfg().token } : {};
/** Starts the local speech service (plain Node) unless a remote URL is configured or it already answers. */
async function startServer(dir, nodeHint) {
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)/.test(base()); if (!local) return 'remote';
  try { const r = await fetch(base() + '/health', { signal: AbortSignal.timeout(1500) }); if (r.ok) return 'running'; } catch {}
  const cands = [nodeHint, 'D:\\DEV\\node26-13-1\\node.exe', 'node'].filter(Boolean); const node = cands.find(c => c === 'node' || fs.existsSync(c));
  srv = spawn(node, [path.join(__dirname, 'voice-server.js'), dir, '8795'], { windowsHide: true, stdio: 'ignore' }); srv.on('error', () => { srv = null; }); srv.on('exit', () => { srv = null; }); return 'started';
}
const stopServer = () => { stopWhisper(); if (srv) { try { srv.kill(); } catch {} srv = null; } };
const WS_PORT = 8796; let wsrv = null;
const wsDir = d => path.join(d, 'whisper'), wsExe = d => path.join(wsDir(d), 'cuda', 'Release', 'whisper-server.exe'), wsModel = d => path.join(wsDir(d), 'ggml-large-v3-turbo-q5_0.bin');
/** Persistent Whisper large-v3-turbo (GPU, CUDA build): far better than Parakeet/small on accented English and mixed FR/EN. */
async function startWhisper(dataDir) {
  if (!fs.existsSync(wsExe(dataDir)) || !fs.existsSync(wsModel(dataDir))) return 'missing';
  try { const r = await fetch(`http://127.0.0.1:${WS_PORT}/`, { signal: AbortSignal.timeout(1000) }); if (r) return 'running'; } catch {}
  wsrv = spawn(wsExe(dataDir), ['-m', wsModel(dataDir), '--host', '127.0.0.1', '--port', String(WS_PORT), '-l', 'auto', '-sns', '-nth', '0.5'], { windowsHide: true, stdio: 'ignore', cwd: path.dirname(wsExe(dataDir)) });
  wsrv.on('error', () => { wsrv = null; }); wsrv.on('exit', () => { wsrv = null; }); return 'started';
}
const stopWhisper = () => { if (wsrv) { try { wsrv.kill(); } catch {} wsrv = null; } };
const DEFAULT_PROMPT = 'Français ou English.';
// Whisper invents these on silence/noise: treat them as "nothing heard".
const HALLU = /^(?:thank you[.!]?|thanks for watching[.!]?|merci[.!]?|merci d'avoir regard[ée][^.]*[.!]?|sous-titr\w*[^.]*|voice of the audience[^.]*|you|bye[.!]?|\.+|\[[^\]]*\]|\([^)]*\))\W*$/i;
async function wsCall(wavPath, lang, hint) {
  const fd = new FormData(); fd.append('file', new Blob([fs.readFileSync(wavPath)]), 'a.wav'); fd.append('response_format', 'verbose_json'); fd.append('temperature', '0'); fd.append('prompt', (hint ? hint + ' ' : '') + DEFAULT_PROMPT); if (lang) fd.append('language', lang);
  const r = await fetch(`http://127.0.0.1:${WS_PORT}/inference`, { method: 'POST', body: fd, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('whisper ' + r.status);
  const j = await r.json(), w = (j.segments || []).flatMap(s => s.words || []).filter(x => typeof x.probability === 'number'), conf = w.length ? w.reduce((a, x) => a + x.probability, 0) / w.length : 0;
  return { text: String(j.text || '').replace(/\s+/g, ' ').trim(), lang: String(j.language || ''), p: +j.detected_language_probability || 0, conf };
}
/** Whisper turbo; the language is auto-detected but limited to French/English: a wrong guess (e.g. Icelandic on an accented clip) is retried in both and the more confident wins. */
async function whisperTurbo(wavPath, lang, hint) {
  if (lang && lang !== 'auto') return (await wsCall(wavPath, lang, hint)).text;
  let r = await wsCall(wavPath, '', hint);
  if (!/^(english|french)$/i.test(r.lang) || r.p < 0.6) { const [fr, en] = await Promise.all([wsCall(wavPath, 'fr', hint), wsCall(wavPath, 'en', hint)]); r = fr.conf >= en.conf ? fr : en; }
  return r.text;
}
let post = t => t, extraHint = () => '';
/** Personal glossary hooks (train.js): corrections applied to every transcript, glossary words fed to the model as a hint. */
const setPersonal = (apply, hint) => { post = apply; extraHint = hint; };
/** One engine by id: turbo (Whisper large-v3-turbo GPU), parakeet / canary / cohere (sherpa-onnx service), cli (Whisper CLI). */
async function engineRun(id, dataDir, wavPath, lang, hint) {
  if (id === 'turbo') return whisperTurbo(wavPath, lang, hint);
  if (id === 'cli') return transcribeWhisper(dataDir, wavPath, lang, hint, false);
  const q = `?engine=${id}&lang=${lang && lang !== 'auto' ? lang : ''}`, r = await fetch(base() + '/stt' + q, { method: 'POST', headers: hdr(), body: fs.readFileSync(wavPath), signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('speech service ' + r.status); return String((await r.json()).text || '').trim();
}
async function engineList(dataDir) {
  const out = []; if (fs.existsSync(wsModel(dataDir))) out.push('turbo');
  try { const r = await fetch(base() + '/health', { headers: hdr(), signal: AbortSignal.timeout(2000) }); if (r.ok) out.push(...((await r.json()).engines || [])); } catch {}
  return out;
}
async function transcribe(dataDir, wavPath, lang, hint, fast) {
  try { const b = fs.readFileSync(wavPath); let pk = 0; for (let i = 44; i + 1 < b.length; i += 2) { const s = Math.abs(b.readInt16LE(i)); if (s > pk) pk = s; } if (pk < 400) return ''; } catch {} // essentially silent: nothing to transcribe (models invent text on silence)
  let tmpClean = null; // Silero VAD: nobody spoke -> nothing; otherwise only the speech goes to the model (no invented text on noise/silence)
  try { const r = await fetch(base() + '/vad', { method: 'POST', headers: hdr(), body: fs.readFileSync(wavPath), signal: AbortSignal.timeout(8000) }); if (r.ok) { if (/json/.test(r.headers.get('content-type') || '')) return ''; tmpClean = path.join(require('os').tmpdir(), 'sb-vad-' + Date.now() + '.wav'); fs.writeFileSync(tmpClean, Buffer.from(await r.arrayBuffer())); wavPath = tmpClean; } } catch {}
  try { return await transcribeClean(dataDir, wavPath, lang, hint, fast); } finally { if (tmpClean) fs.unlink(tmpClean, () => {}); }
}
async function transcribeClean(dataDir, wavPath, lang, hint, fast) {
  const h = [hint, extraHint()].filter(Boolean).join(' '), chosen = vcfg().engine || 'turbo';
  // Language-aware engines (cohere, canary) need the language: Whisper turbo detects it (French/English only), then the chosen engine transcribes.
  let det = null; const needsLang = id => id === 'cohere' || id === 'canary';
  const detect = async () => { if (det) return det; if (lang && lang !== 'auto') return (det = { lang, text: '' }); if (!fs.existsSync(wsModel(dataDir))) return (det = { lang: 'fr', text: '' });
    let r = await wsCall(wavPath, '', h); if (!/^(english|french)$/i.test(r.lang) || r.p < 0.6) { const [fr, en] = await Promise.all([wsCall(wavPath, 'fr', h), wsCall(wavPath, 'en', h)]); r = fr.conf >= en.conf ? { ...fr, lang: 'french' } : { ...en, lang: 'english' }; }
    return (det = { lang: /^fr/i.test(r.lang) ? 'fr' : 'en', text: r.text }); };
  for (const id of [...new Set([chosen, 'turbo', 'parakeet'])]) {
    if (id === 'turbo' && !fs.existsSync(wsModel(dataDir))) continue;
    try {
      let t; if (needsLang(id)) { const d = await detect(); t = await engineRun(id, dataDir, wavPath, d.lang, h); } else if (id === 'turbo') { const d = await detect(); t = d.text || await engineRun('turbo', dataDir, wavPath, d.lang, h); } else t = await engineRun(id, dataDir, wavPath, lang && lang !== 'auto' ? lang : 'fr', h);
      if (HALLU.test(String(t).trim())) return ''; if (t && !/^\W*$/.test(t)) return post(t);
    } catch (e) { console.error('Engine ' + id + ' failed:', e.message); }
  }
  return post(await transcribeWhisper(dataDir, wavPath, lang, hint, fast));
}
function transcribeWhisper(dataDir, wavPath, lang, hint, fast) {
  const dir = path.join(dataDir, 'whisper'), cli = path.join(dir, 'Release', 'whisper-cli.exe'), model = (fast ? ['ggml-base.bin'] : ['ggml-small.bin', 'ggml-base.bin']).map(f => path.join(dir, f)).find(f => fs.existsSync(f) && fs.statSync(f).size > 1e8) || path.join(dir, 'ggml-base.bin'), prompt = fast ? (hint || '') : 'Commands: envoie, dis, dans le chat, in the chat say, joue, play, mute, unmute, raccroche, leave, join. ' + (hint || '');
  if (!fs.existsSync(cli) || !fs.existsSync(model)) return Promise.reject(new Error('Whisper not installed in ' + dir));
  const run = l => new Promise((res, rej) => execFile(cli, ['-m', model, '-f', wavPath, '-l', l, '-nt', '-np', '--prompt', prompt], { windowsHide: true, timeout: 60000 }, (e, out) => e ? rej(e) : res(String(out).trim())));
  return run(lang || 'auto').then(t => /[^\u0000-\u024F\u2000-\u206F]/.test(t) ? run('fr') : t); // auto-detect picked a non-Latin language on a short clip: retry in French
}

/** Spoken command -> intent, or null. */
function parse(text) {
  const t = String(text).replace(/\s+/g, ' ').trim().replace(/\.+$/, ''), n = norm(t);
  if (!t) return null;
  let m;
  const SAY = '(?:say|tell|write|send|type|dis|dit|ecris|envoie|ecrit)', same = n.length === t.length; // same: indexes of n map onto t, so the message keeps its case and accents
  const cut = (mm, g) => same ? t.slice(mm.indices[g][0], mm.indices[g][1]).trim() : mm[g].trim();
  const P1 = new RegExp('^(?:please |s.il te plait )?(?:in|on|to|dans|sur|a)\\s+(?:the |le |la |les )?(.+?)\\s+(?:chat|conversation|discussion|channel)\\s*,?\\s*' + SAY + '\\s*:?\\s*(.+)$', 'd');
  const P2 = new RegExp('^(?:in|on|to|dans|sur|a)\\s+(?:the |le |la )?(?:chat|conversation|discussion)\\s+(?:de |du |des |named |called )?(.+?)\\s*,?\\s*' + SAY + '\\s*:?\\s*(.+)$', 'd');
  if ((m = n.match(P1) || n.match(P2))) return { action: 'chat', target: m[1].trim(), text: cut(m, 2) };
  if ((m = n.match(new RegExp('^' + SAY + '\\s+(.+?)\\s+(?:to|a)\\s+(?:the |le |la |les )?(.+?)\\s+(?:chat|conversation)$', 'd')))) return { action: 'chat', target: m[2].trim(), text: cut(m, 1) };
  if ((m = n.match(/^(?:play|joue|lance|launch)\s+(?:the |le |la )?(.+)$/))) return { action: 'play', name: m[1].trim() };
  if (/\b(?:check|verifie|regarde|resume|brief|quoi de neuf|what.s new|anything new)\b.*\b(?:teams|messages?|mentions?|notifs?|notifications?)\b/.test(n) || /^(?:mon |my )?(?:brief|resume)$/.test(n)) return { action: 'brief' };
  if (/^(?:stop|arrete|silence)\b/.test(n)) return { action: 'stop' };
  if (/^(?:un ?mute|unmute|reactive|active) (?:my |mon |ma |the |le )?(?:real )?(?:mic|micro|microphone)\b.*(?:app|soundboard|virtual|virtuel|call|appel)?/.test(n) && /^un/.test(n)) return { action: 'micunmute' };
  if (/^(?:mute|coupe|couper) (?:my |mon |ma |the |le )?(?:real )?(?:mic|micro|microphone)\b/.test(n)) return { action: 'micmute' };
  if (/^(?:un ?mute|unmute|reactive|active (?:le )?(?:micro|mic))/.test(n)) return { action: 'unmute' };
  if (/^(?:mute|coupe|desactive|mets? (?:le )?(?:micro|mic) (?:en )?(?:muet|sourdine))/.test(n)) return { action: 'mute' };
  if (/^(?:leave|quit|quitte|raccroche|hang up)/.test(n)) return { action: 'leave' };
  if ((m = n.match(/^(?:join|rejoins?|rejoindre|connect)\s+(?:the |le |la )?(.+)$/))) return { action: 'join', target: m[1].replace(/\s+(?:meeting|reunion|call)$/, '').trim() };
  return null;
}
const yesNo = text => { const n = norm(text).replace(/[^a-z ]/g, ' '); return /\b(yes|yeah|yep|oui|ok|okay|send|envoie|confirm|go)\b/.test(n) ? true : /\b(no|non|cancel|annule|stop|nope)\b/.test(n) ? false : null; };

/** Local LLM fallback when the regex parser does not understand the sentence. */
async function parseLLM(text, model, names, chats, url) {
  const sys = 'You convert a (possibly mis-transcribed, French or English) spoken command into JSON. Actions: {"action":"chat","target":"<chat name>","text":"<message>"}, {"action":"play","name":"<sample>"}, {"action":"stop"}, {"action":"mute"}, {"action":"unmute"}, {"action":"leave"}, {"action":"join","target":"<meeting>"}, {"action":"none"}. '
    + 'Sending a message to a chat/group/person = chat. Fix speech-recognition errors using the known names. Known chats: ' + (chats || []).slice(0, 40).join('; ') + '. Known samples: ' + names.slice(0, 40).join(', ') + '. '
    + 'Examples: "envoie dans les guignols à Kekar" -> {"action":"chat","target":"guignols","text":"Kekar"}; "dis bonjour dans le daily" -> {"action":"chat","target":"daily","text":"bonjour"}; "message to Jerome: ok" -> {"action":"chat","target":"Jerome","text":"ok"}. Reply with JSON only.';
  const r = await fetch((url || 'http://localhost:11434') + '/api/chat', { method: 'POST', body: JSON.stringify({ model: model || 'qwen2.5:7b', stream: false, format: 'json', messages: [{ role: 'system', content: sys }, { role: 'user', content: text }], options: { temperature: 0 } }), signal: AbortSignal.timeout(30000) });
  const o = JSON.parse((await r.json()).message.content); return o && o.action && o.action !== 'none' ? o : null;
}

/** FR<->EN translation through local Ollama (same service as parseLLM). to = 'en' | 'fr'. Returns the translated text only. */
async function translate(text, to, model, url) {
  const lang = to === 'fr' ? 'French' : 'English', sys = 'You are a translator. The input may contain speech-recognition errors: fix them silently. Translate it into natural ' + lang + '. Reply with the translation only, no quotes, no comments. If it is already in ' + lang + ', return it corrected.';
  const r = await fetch((url || 'http://localhost:11434') + '/api/chat', { method: 'POST', body: JSON.stringify({ model: model || 'qwen2.5:7b', stream: false, messages: [{ role: 'system', content: sys }, { role: 'user', content: String(text).slice(0, 2000) }], options: { temperature: 0 } }), signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('ollama ' + r.status); return String((await r.json()).message.content || '').trim().replace(/^["«]\s*|\s*["»]$/g, '');
}
const TRANS = /^\s*(?:traduis|traduire|traduit|translate)\s+(?:(?:en|to|into)\s+(anglais|english|fran[çc]ais|french)\s*[:,]?\s+(.+)|(.+?)\s+(?:en|to|into|vers)\s+(anglais|english|fran[çc]ais|french))\W*$/is;
/** "traduis bonjour en anglais" / "translate X to French" -> { to, text } or null. */
function parseTranslate(t) { const m = TRANS.exec(String(t)); if (!m) return null; const l = (m[1] || m[4]).toLowerCase(); return { to: /^(fr|french)/.test(l) ? 'fr' : 'en', text: (m[2] || m[3]).trim() }; }

let q = Promise.resolve();
/** Reads the text aloud on the default output (your headphones), queued. The text goes through an env var, never the command line. */
const speechProcs = new Set();
/** Cuts any speech in progress and drops the queued ones. */
function stopSpeaking() { halted = true; speechProcs.forEach(p => { try { p.kill(); } catch {} }); speechProcs.clear(); setTimeout(() => { halted = false; }, 400); }
let halted = false;
function speak(text, wavOut) {
  const fr = /[àâçéèêëîïôùûüœ]/i.test(text) || /\b(le|la|les|des|un|une|je|tu|nous|vous|est|dans|pour|avec|bonjour|salut|oui|non|envoy\w*|merci)\b/i.test(text);
  const run = (ps, env) => new Promise(res => { const p = spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, env: { ...process.env, ...env }, stdio: 'ignore' }); speechProcs.add(p); p.on('exit', () => { speechProcs.delete(p); res(); }); p.on('error', () => { speechProcs.delete(p); res(); }); });
  const windows = () => run("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; " + (fr ? "try { $s.SelectVoiceByHints('NotSet','NotSet',0,[Globalization.CultureInfo]'fr-FR') } catch {} ; " : '') + (wavOut ? "$s.SetOutputToWaveFile($env:SBOUT); " : '') + "$s.Speak($env:SBTEXT); $s.Dispose()", { SBTEXT: String(text).slice(0, 500), SBOUT: wavOut || '' });
  const job = async () => { if (halted && !wavOut) return; // English: Kokoro, French: Piper siwis (local, via the voice server); any failure: Windows voice (Hortense fr-FR)
    if (dataRef) { try { const r = await fetch(tbase() + '/tts', { method: 'POST', headers: hdr(), body: JSON.stringify({ text: String(text).slice(0, 500) }), signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('tts ' + r.status); const f = wavOut || path.join(require('os').tmpdir(), 'sb-tts-' + Date.now() + '.wav'); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); if (wavOut) return; await run("(New-Object Media.SoundPlayer $env:SBWAV).PlaySync()", { SBWAV: f }); fs.unlink(f, () => {}); return; } catch (e) { console.error('TTS failed, Windows voice:', e.message); } }
    return windows();
  };
  return (q = q.then(job, job));
}
module.exports = { translate, parseTranslate, engineRun, engineList, setPersonal, startWhisper, stopSpeaking, startServer, stopServer, configure, transcribe, parse, parseLLM, yesNo, speak };
