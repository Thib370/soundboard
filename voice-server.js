// Local speech service (plain Node, because sherpa-onnx's native addon cannot run inside Electron: "External buffers are not allowed").
// POST /stt  body = WAV  -> { text }        POST /tts  body = { text } -> WAV (Kokoro EN, Piper FR)        GET /health
// Loopback only by default. The same service can run on a mini-PC/server later: set voice.sttUrl / voice.ttsUrl in the app config and a shared token.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const dataDir = process.argv[2] || path.join(process.env.APPDATA || os.homedir(), 'soundboard-mic'), port = +(process.argv[3] || 8795), host = process.env.SB_VOICE_HOST || '127.0.0.1', token = process.env.SB_VOICE_TOKEN || '';
const stt = require('./stt.js'), tts = require('./tts.js');
const body = req => new Promise((res, rej) => { const c = []; let n = 0; req.on('data', d => { n += d.length; if (n > 40e6) { rej(new Error('too large')); req.destroy(); } else c.push(d); }); req.on('end', () => res(Buffer.concat(c))); req.on('error', rej); });
http.createServer(async (req, res) => {
  try {
    if (token && req.headers['x-sb-token'] !== token) { res.writeHead(401); return res.end(); }
    if (req.method === 'GET' && req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, stt: stt.available(dataDir), tts: tts.available(dataDir), engines: stt.list(dataDir), speaker: stt.spkAvailable(dataDir), vad: stt.vadAvailable(dataDir) })); }
    const tmp = path.join(os.tmpdir(), 'sbv-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.wav');
    if (req.method === 'POST' && req.url.startsWith('/vad')) { fs.writeFileSync(tmp, await body(req)); const out = tmp + '.v.wav'; try { const r = stt.vadWav(dataDir, tmp, out); if (!r.file) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ speech: false, total: r.total })); } const b = fs.readFileSync(out); res.writeHead(200, { 'content-type': 'audio/wav', 'x-speech-seconds': String(r.seconds.toFixed(2)), 'x-total-seconds': String(r.total.toFixed(2)) }); return res.end(b); } finally { fs.unlink(tmp, () => {}); fs.unlink(out, () => {}); } }
    if (req.method === 'POST' && req.url.startsWith('/embed')) { fs.writeFileSync(tmp, await body(req)); try { const e = stt.embed(dataDir, tmp); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ embedding: e })); } finally { fs.unlink(tmp, () => {}); } }
    if (req.method === 'POST' && req.url.startsWith('/stt')) { const q = new URL(req.url, 'http://x').searchParams; fs.writeFileSync(tmp, await body(req)); try { const text = await stt.transcribe(dataDir, tmp, q.get('engine') || 'parakeet', q.get('lang') || ''); res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ text })); } finally { fs.unlink(tmp, () => {}); } }
    if (req.method === 'POST' && req.url === '/tts') { const { text } = JSON.parse((await body(req)).toString()); tts.synth(dataDir, String(text), tmp); const b = fs.readFileSync(tmp); fs.unlink(tmp, () => {}); res.writeHead(200, { 'content-type': 'audio/wav' }); return res.end(b); }
    res.writeHead(404); res.end();
  } catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message).slice(0, 200) })); }
}).listen(port, host, () => { console.log('voice-server on ' + host + ':' + port);
  // warm up the language-aware engines so the first real command is fast
  setTimeout(async () => { try { const w = path.join(os.tmpdir(), 'sbv-warm.wav'), n = 16000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); fs.writeFileSync(w, b); for (const [e, l] of [['cohere', 'fr'], ['cohere', 'en']]) await stt.transcribe(dataDir, w, e, l).catch(() => {}); fs.unlink(w, () => {}); console.log('warm'); } catch {} }, 1500); });
