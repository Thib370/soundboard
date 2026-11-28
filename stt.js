// Speech-to-text via sherpa-onnx, several interchangeable engines (all local, CPU int8):
//  parakeet = NVIDIA Parakeet TDT 0.6B v3 (25 EU languages), canary = Canary 180M flash (en/es/de/fr), cohere = Cohere Transcribe 2B (14 languages, needs a language).
// The same models run unchanged on a server later (voice-server.js is the HTTP wrapper).
const fs = require('fs'), path = require('path');
let sherpa = null; const recs = {};
const DIRS = { parakeet: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', canary: 'sherpa-onnx-nemo-canary-180m-flash-en-es-de-fr-int8', cohere: 'sherpa-onnx-cohere-transcribe-14-lang-int8-2026-04-01' };
const dirOf = (dataDir, id) => path.join(dataDir, 'models', DIRS[id]);
const available = (dataDir, id = 'parakeet') => !!DIRS[id] && fs.existsSync(path.join(dirOf(dataDir, id), 'tokens.txt'));
const list = dataDir => Object.keys(DIRS).filter(id => available(dataDir, id));
function make(dataDir, id, lang) {
  sherpa ||= require('sherpa-onnx-node'); const d = dirOf(dataDir, id), f = n => path.join(d, n), find = re => fs.readdirSync(d).find(x => re.test(x));
  const base = { numThreads: 4, provider: 'cpu', debug: 0, tokens: f('tokens.txt') };
  let mc;
  if (id === 'parakeet') mc = { ...base, transducer: { encoder: f('encoder.int8.onnx'), decoder: f('decoder.int8.onnx'), joiner: f('joiner.int8.onnx') }, modelType: 'nemo_transducer' };
  else if (id === 'canary') mc = { ...base, canary: { encoder: f(find(/^encoder.*\.onnx$/)), decoder: f(find(/^decoder.*\.onnx$/)), srcLang: lang === 'fr' ? 'fr' : 'en', tgtLang: lang === 'fr' ? 'fr' : 'en', usePnc: 1 } };
  else mc = { ...base, cohereTranscribe: { encoder: f(find(/^encoder.*\.onnx$/)), decoder: f(find(/^decoder.*\.onnx$/)), language: lang === 'fr' ? 'fr' : 'en', usePunct: 1, useItn: 1 } };
  return new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: id === 'cohere' ? 128 : 80 }, modelConfig: mc });
}
async function transcribe(dataDir, wavPath, id = 'parakeet', lang = '') {
  if (!available(dataDir, id)) throw new Error('model not installed: ' + id);
  const key = id + (id === 'parakeet' ? '' : ':' + (lang === 'fr' ? 'fr' : 'en')); const r = recs[key] ||= make(dataDir, id, lang);
  const w = sherpa.readWave(wavPath), s = r.createStream(); s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); await r.decodeAsync(s); return String(r.getResult(s).text || '').trim();
}
// Speaker embedding (voice print)
let ex = null;
const spkModel = dataDir => path.join(dataDir, 'models', 'wespeaker_en_voxceleb_CAM++_LM.onnx');
const spkAvailable = dataDir => fs.existsSync(spkModel(dataDir)) && fs.statSync(spkModel(dataDir)).size > 1e6;
function embed(dataDir, wavPath) {
  sherpa ||= require('sherpa-onnx-node'); ex ||= new sherpa.SpeakerEmbeddingExtractor({ model: spkModel(dataDir), numThreads: 2, debug: 0, provider: 'cpu' });
  const w = sherpa.readWave(wavPath), s = ex.createStream(); s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); return Array.from(ex.compute(s));
}
// Voice activity detection (Silero): keeps only the speech of a clip; empty result = nobody spoke (no invented text, no wasted decode)
const vadModel = dataDir => path.join(dataDir, 'models', 'silero_vad.onnx');
const vadAvailable = dataDir => fs.existsSync(vadModel(dataDir)) && fs.statSync(vadModel(dataDir)).size > 1e5;
/** Returns { speech: Float32Array|null, seconds, total } : speech segments joined with 0.15 s gaps, padded 0.3 s each side. */
function vad(dataDir, wavPath) {
  sherpa ||= require('sherpa-onnx-node'); const w = sherpa.readWave(wavPath); if (w.sampleRate !== 16000) throw new Error('16 kHz wav expected');
  const v = new sherpa.Vad({ sileroVad: { model: vadModel(dataDir), threshold: 0.5, minSilenceDuration: 0.35, minSpeechDuration: 0.2, windowSize: 512, maxSpeechDuration: 25 }, sampleRate: 16000, numThreads: 1, provider: 'cpu', debug: 0 }, 30);
  const s = w.samples; for (let i = 0; i < s.length; i += 512) v.acceptWaveform(s.subarray(i, Math.min(i + 512, s.length))); v.flush();
  const segs = []; while (!v.isEmpty()) { const f = v.front(); segs.push({ start: f.start, samples: f.samples }); v.pop(); }
  if (!segs.length) return { speech: null, seconds: 0, total: s.length / 16000 };
  const pad = 4800, gap = new Float32Array(2400), parts = [new Float32Array(pad)]; segs.forEach((g, i) => { if (i) parts.push(gap); parts.push(g.samples); }); parts.push(new Float32Array(pad));
  const n = parts.reduce((a, p) => a + p.length, 0), out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return { speech: out, seconds: segs.reduce((a, g) => a + g.samples.length, 0) / 16000, total: s.length / 16000 };
}
function vadWav(dataDir, wavPath, outPath) { const r = vad(dataDir, wavPath); if (!r.speech) return { ...r, speech: null }; sherpa.writeWave(outPath, { samples: r.speech, sampleRate: 16000 }); return { seconds: r.seconds, total: r.total, file: outPath }; }
module.exports = { transcribe, available, list, embed, spkAvailable, vadAvailable, vadWav };
