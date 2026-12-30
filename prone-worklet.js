// Continuous playback of PROne page audio (PCM chunks via port): ring buffer, linear resampling, clock-drift compensation, rebuffer on underrun.
class PronePcm extends AudioWorkletProcessor {
  constructor() {
    super(); this.cap = 1 << 18; this.l = new Float32Array(this.cap); this.r = new Float32Array(this.cap);
    this.w = 0; this.rp = 0; this.sr = 48000; this.lead = 0.3; this.on = false; this.under = 0; this.drop = 0; this.t = 0;
    this.port.onmessage = e => {
      const d = e.data; if (d.stop) { this.w = this.rp = 0; this.on = false; this.lead = 0.3; return; }
      this.sr = d.sr; const n = d.l.length;
      if (this.w - this.rp + n > this.cap - 8) { this.rp = Math.max(this.rp, this.w - this.lead * this.sr); this.drop++; }
      for (let i = 0; i < n; i++) { const k = (this.w + i) & (this.cap - 1); this.l[k] = d.l[i]; this.r[k] = d.r[i]; } this.w += n;
    };
  }
  process(_i, outs) {
    const o = outs[0], n = o[0].length, base = this.sr / sampleRate, mask = this.cap - 1;
    if (!this.on) { if (this.w - this.rp >= this.lead * this.sr) this.on = true; else return true; }
    const err = ((this.w - this.rp) / this.sr - this.lead), ratio = base * (1 + Math.max(-0.01, Math.min(0.01, err * 0.02)));
    for (let i = 0; i < n; i++) {
      if (this.w - this.rp < 2) { this.on = false; if (i > 0 || this.w > 0) { this.under++; this.lead = Math.min(1, this.lead * 1.3); } break; }
      const i0 = Math.floor(this.rp), f = this.rp - i0, a = i0 & mask, b = (i0 + 1) & mask;
      o[0][i] = this.l[a] + (this.l[b] - this.l[a]) * f; if (o[1]) o[1][i] = this.r[a] + (this.r[b] - this.r[a]) * f;
      this.rp += ratio;
    }
    this.t += n; if (this.t > sampleRate * 10) { this.t = 0; this.port.postMessage({ under: this.under, drop: this.drop, lead: +this.lead.toFixed(2) }); this.under = this.drop = 0; }
    return true;
  }
}
registerProcessor('prone-pcm', PronePcm);
