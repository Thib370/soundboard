// Speech-to-text via sherpa-onnx: NVIDIA Parakeet TDT 0.6B v3 (25 European languages incl. FR/EN), int8, local CPU.
// Same models run unchanged on a server later (point voice.sttUrl at a remote service, see voice.js).
const fs = require('fs'), path = require('path');
let rec = null, sherpa = null;
const modelDir = dataDir => path.join(dataDir, 'models', 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8');
const available = dataDir => fs.existsSync(path.join(modelDir(dataDir), 'tokens.txt'));
function load(dataDir) {
  if (rec) return rec; sherpa = require('sherpa-onnx-node'); const d = modelDir(dataDir), f = n => path.join(d, n);
  rec = new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: f('encoder.int8.onnx'), decoder: f('decoder.int8.onnx'), joiner: f('joiner.int8.onnx') }, tokens: f('tokens.txt'), numThreads: 4, provider: 'cpu', debug: 0, modelType: 'nemo_transducer' } });
  return rec;
}
async function transcribe(dataDir, wavPath) {
  const r = load(dataDir), w = sherpa.readWave(wavPath), s = r.createStream();
  s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); await r.decodeAsync(s); return String(r.getResult(s).text || '').trim();
}
module.exports = { transcribe, available };
