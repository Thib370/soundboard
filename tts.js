// Text-to-speech via sherpa-onnx: Kokoro-82M (English, af_heart). sherpa-onnx 2.x has no built-in French phonemizer, so French text is spoken by the Windows voice (voice.js), local CPU. Returns a WAV; the caller plays it (headphones) or feeds it to the virtual mic.
const fs = require('fs'), path = require('path');
const eng = {}; let sherpa = null;
const M = (dataDir, n) => path.join(dataDir, 'models', n);
const isFrench = t => /[àâçéèêëîïôùûüœ]/i.test(t) || /\b(le|la|les|des|un|une|je|tu|nous|vous|est|dans|pour|avec|bonjour|salut|oui|non|envoy\w*|merci)\b/i.test(t);
function make(dataDir, kind) {
  if (eng[kind]) return eng[kind]; sherpa ||= require('sherpa-onnx-node');
  const base = { numThreads: 2, debug: 0, provider: 'cpu' };
  const K = n => M(dataDir, 'kokoro-int8-multi-lang-v1_0/' + n), model = { kokoro: { model: K('model.int8.onnx'), voices: K('voices.bin'), tokens: K('tokens.txt'), dataDir: K('espeak-ng-data'), dictDir: K('dict'), lexicon: kind === 'fr' ? '' : K('lexicon-us-en.txt'), lang: kind === 'fr' ? 'fr' : 'en-us' }, ...base };
  return (eng[kind] = new sherpa.OfflineTts({ model, maxNumSentences: 1 }));
}
const available = dataDir => fs.existsSync(M(dataDir, 'kokoro-int8-multi-lang-v1_0/model.int8.onnx')) && true;
/** Synthesizes text to a WAV file; Throws for French text: the caller falls back to the Windows voice. */
function synth(dataDir, text, outWav) {
  if (isFrench(text)) throw new Error('French: use the Windows voice');
  const kind = 'en', t = make(dataDir, kind), a = t.generate({ text: String(text).slice(0, 500), sid: kind === 'en' ? 3 : 30, /* af_heart / ff_siwis */ speed: 1.0 });
  sherpa.writeWave(outWav, { samples: a.samples, sampleRate: a.sampleRate }); return outWav;
}
module.exports = { synth, available, isFrench };
