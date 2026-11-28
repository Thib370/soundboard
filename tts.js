// Text-to-speech via sherpa-onnx: Kokoro-82M (English, af_heart) and Piper fr_FR-siwis-medium (French), local CPU. If the French model is missing, French falls back to the Windows voice (voice.js). Returns a WAV; the caller plays it (headphones) or feeds it to the virtual mic.
const fs = require('fs'), path = require('path');
const eng = {}; let sherpa = null;
const M = (dataDir, n) => path.join(dataDir, 'models', n);
const isFrench = t => /[àâçéèêëîïôùûüœ]/i.test(t) || /\b(le|la|les|des|un|une|je|tu|nous|vous|est|dans|pour|avec|bonjour|salut|oui|non|envoy\w*|merci)\b/i.test(t);
function make(dataDir, kind) {
  if (eng[kind]) return eng[kind]; sherpa ||= require('sherpa-onnx-node');
  const base = { numThreads: 2, debug: 0, provider: 'cpu' };
  if (kind === 'fr') { const P = n => M(dataDir, 'vits-piper-fr_FR-siwis-medium-int8/' + n); return (eng.fr = new sherpa.OfflineTts({ model: { vits: { model: P('fr_FR-siwis-medium.onnx'), tokens: P('tokens.txt'), dataDir: P('espeak-ng-data'), noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1.0 }, ...base }, maxNumSentences: 1 })); }
  const K = n => M(dataDir, 'kokoro-int8-multi-lang-v1_0/' + n), model = { kokoro: { model: K('model.int8.onnx'), voices: K('voices.bin'), tokens: K('tokens.txt'), dataDir: K('espeak-ng-data'), dictDir: K('dict'), lexicon: kind === 'fr' ? '' : K('lexicon-us-en.txt'), lang: kind === 'fr' ? 'fr' : 'en-us' }, ...base };
  return (eng[kind] = new sherpa.OfflineTts({ model, maxNumSentences: 1 }));
}
const availableFr = dataDir => fs.existsSync(M(dataDir, 'vits-piper-fr_FR-siwis-medium-int8/fr_FR-siwis-medium.onnx'));
const available = dataDir => fs.existsSync(M(dataDir, 'kokoro-int8-multi-lang-v1_0/model.int8.onnx')) && true;
/** Synthesizes text to a WAV file: Kokoro for English, Piper (siwis) for French. Throws if the French model is missing: the caller falls back to the Windows voice. */
function synth(dataDir, text, outWav) {
  const fr = isFrench(text); if (fr && !availableFr(dataDir)) throw new Error('French model missing: use the Windows voice');
  const kind = fr ? 'fr' : 'en', t = make(dataDir, kind), a = t.generate({ text: String(text).slice(0, 500), sid: fr ? 0 : 3, speed: 1.0 });
  sherpa.writeWave(outWav, { samples: a.samples, sampleRate: a.sampleRate }); return outWav;
}
module.exports = { synth, available, isFrench };
