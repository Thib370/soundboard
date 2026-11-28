// Shared capture helpers: clean 16 kHz mono WAV from raw Float32 audio (voice commands, Assistant tab, Training tab).
/** Band-limited resample with a windowed-sinc low-pass (no aliasing). */
export function resample(all, from, to = 16000) {
  if (from === to) return all;
  const ratio = from / to, n = Math.floor(all.length / ratio), out = new Float32Array(n), fc = Math.min(1, to / from) * 0.95, half = 16;
  const win = x => 0.5 + 0.5 * Math.cos(Math.PI * x / half); // Hann window on [-half, half]
  for (let i = 0; i < n; i++) {
    const c = i * ratio, lo = Math.max(0, Math.ceil(c - half / fc)), hi = Math.min(all.length - 1, Math.floor(c + half / fc)); let s = 0, w = 0;
    for (let j = lo; j <= hi; j++) { const x = (j - c) * fc, sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x), k = sinc * win(x); s += all[j] * k; w += k; }
    out[i] = w ? s / w : 0;
  }
  return out;
}
/** Removes DC offset, then raises a quiet signal to a peak of ~0.7 (gain capped at 6x so noise is not blown up). */
export function level(x) {
  let m = 0; for (const v of x) m += v; m /= x.length || 1; let pk = 0; for (let i = 0; i < x.length; i++) { x[i] -= m; const a = Math.abs(x[i]); if (a > pk) pk = a; }
  if (pk > 0.005 && pk < 0.5) { const g = Math.min(0.7 / pk, 6); for (let i = 0; i < x.length; i++) x[i] *= g; }
  return pk;
}
export const zcr = x => { let c = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) c++; return c / (x.length || 1); };
/** Float32 chunks (at `rate`) -> { buf: 16 kHz WAV with 0.4 s silence padding, peak, zcr, seconds }. */
export function toWav(chunks, rate) {
  const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  const x = resample(all, rate, 16000), peak = level(x), z = zcr(x), pad = 6400, m = x.length + 2 * pad, pcm = new Int16Array(m);
  for (let i = 0; i < x.length; i++) pcm[pad + i] = Math.max(-1, Math.min(1, x[i])) * 32767;
  const buf = new ArrayBuffer(44 + m * 2), v = new DataView(buf), w = (p, s) => [...s].forEach((ch, i) => v.setUint8(p + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + m * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, m * 2, true); new Int16Array(buf, 44).set(pcm);
  return { buf, peak, zcr: z, seconds: x.length / 16000 };
}
/** getUserMedia constraints for speech: no browser DSP (it distorts speech for recognition). */
export const micConstraints = id => ({ audio: { deviceId: id && id !== 'default' ? { exact: id } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
