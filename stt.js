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
module.exports = { transcribe, available, list, embed, spkAvailable };
