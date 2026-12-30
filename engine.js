// Audio engine: plays each sound in two AudioContexts (virtual mic + monitor headphones).
export class Engine {
  constructor() { this.micCtx = new AudioContext(); this.monCtx = new AudioContext();
    this.micGain = this.micCtx.createGain(); this.monGain = this.monCtx.createGain();
    this.micBus = this.micCtx.createGain(); this.mixGate = this.micCtx.createGain(); this.mixGate.connect(this.micBus); this.micGain.connect(this.micBus); this.limiter = this.micCtx.createDynamicsCompressor(); this.limiter.threshold.value = -2; this.limiter.knee.value = 0; this.limiter.ratio.value = 20; this.limiter.attack.value = 0.002; this.limiter.release.value = 0.1; this.micBus.connect(this.limiter); this.micOutG = this.micCtx.createGain(); this.limiter.connect(this.micOutG); this.micOutG.connect(this.micCtx.destination); this.tapG = this.micCtx.createGain(); this.tapG.gain.value = 0; this.tapDest = this.micCtx.createMediaStreamDestination(); this.micOutG.connect(this.tapG); this.tapG.connect(this.tapDest); this.anTap = this.micCtx.createAnalyser(); this.anTap.fftSize = 512; this.tapG.connect(this.anTap); this.callMon = false; this.gains = new Map(); this.monOutG = this.monCtx.createGain(); this.monGain.connect(this.monOutG); this.monOutG.connect(this.monCtx.destination);
    const an = c => { const a = c.createAnalyser(); a.fftSize = 512; return a; };
    this.anMic = an(this.micCtx); this.anMon = an(this.monCtx); this.anIn = an(this.micCtx);
    this.micBus.connect(this.anMic); this.monGain.connect(this.anMon); this.anSb = an(this.micCtx); this.micGain.connect(this.anSb);
    this.sendToMic = false; this.monitor = true; this.buffers = new Map(); this.active = new Set(); this.byKey = new Map(); this.onChange = () => {}; this.micStream = null; this.micSrc = null;
  }
  async devices() {
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch {}
    const all = await navigator.mediaDevices.enumerateDevices();
    return { outputs: all.filter(d => d.kind === 'audiooutput'), inputs: all.filter(d => d.kind === 'audioinput') };
  }
  async setMicSink(id) { if (this.micCtx.setSinkId) await this.micCtx.setSinkId(id || ''); }
  async setMonSink(id) { if (this.monCtx.setSinkId) await this.monCtx.setSinkId(id || ''); }
  /** Enable/disable a whole output (virtual mic / headphones) without touching routing. */
  setOutputs(call, hp) { this.micOutG.gain.setTargetAtTime(call ? (this.vCall ?? 1) : 0, this.micCtx.currentTime, 0.01); this.monOutG.gain.setTargetAtTime(hp ? (this.vHp ?? 1) : 0, this.monCtx.currentTime, 0.01); }
  /** Call monitor: plays exactly what the virtual mic receives (after mix, mute, volume, limiter) on a chosen device. */
  async setCallMonitor(on, vol, deviceId) {
    this.callMon = !!on; this.tapG.gain.setTargetAtTime(on ? vol : 0, this.micCtx.currentTime, 0.01);
    if (!this.tapEl) { this.tapEl = new Audio(); this.tapEl.srcObject = this.tapDest.stream; }
    if (on) { if (deviceId !== null && this.tapEl.setSinkId) await this.tapEl.setSinkId(deviceId && deviceId !== 'default' ? deviceId : ''); await this.tapEl.play().catch(() => {}); } else this.tapEl.pause();
    this.setMicMute(this.micMuted, this.monMuted);
  }
  setVolume(v) { this.vol = v; const g = this.sbMuted ? 0 : v; this.micGain.gain.value = g; this.monGain.gain.value = g; }
  setSbMute(m) { this.sbMuted = !!m; this.setVolume(this.vol ?? 0.8); }
  /** My output -> custom output: copy of what the default output plays (loopback stream) into the virtual-mic path. */
  setLoopToMic(stream, on) {
    this.loopSrc?.disconnect(); this.loopSrc = null; if (!on || !stream || !stream.getAudioTracks().length) return;
    if (this.micCtx.state === 'suspended') this.micCtx.resume(); this.loopSrc = this.micCtx.createMediaStreamSource(stream); this.loopSrc.connect(this.micBus);
  }
  async decode(key, bytes) { const b = await this.micCtx.decodeAudioData(bytes.slice(0)); this.buffers.set(key, b); return b; }
  level(an) { const d = new Uint8Array(an.fftSize); an.getByteTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v - 128)); return Math.min(1, m / 90); }
  forget(key) { this.stop(key); this.buffers.delete(key); this.gains.delete(key); this.byKey.delete(key); }
  isPlaying(key) { return (this.byKey.get(key)?.size || 0) > 0; }
  // Toggle: clicking a playing sound stops it, otherwise starts it.
  play(key) {
    const now = Date.now(); if (now - (this.lastPlay?.get(key) || 0) < 250) return; (this.lastPlay ||= new Map()).set(key, now); // ignore double-clicks
    if (this.isPlaying(key)) return this.stop(key);
    const buf = this.buffers.get(key); if (!buf) return;
    const targets = [];
    if (this.sendToMic) targets.push([this.micCtx, this.micGain]);
    if (this.monitor && !this.callMon) targets.push([this.monCtx, this.monGain]);
    const set = new Set(); this.byKey.set(key, set);
    for (const [ctx, gain] of targets) {
      if (ctx.state === 'suspended') ctx.resume();
      const s = ctx.createBufferSource(); s.buffer = buf; const g = ctx.createGain(); g.gain.value = this.gains.get(key) ?? 1.2; s.connect(g); g.connect(gain); s._g = g;
      set.add(s); this.active.add(s);
      s.onended = () => { set.delete(s); this.active.delete(s); if (!set.size) this.byKey.delete(key); this.onChange(); };
      s.start();
    }
    if (!set.size) this.byKey.delete(key);
    this.onChange();
  }
  // Per-sound boost (1 = normal, up to 4); applies live to a playing sound. A limiter on the mic path avoids clipping.
  setGain(key, v) { this.gains.set(key, v); (this.byKey.get(key) || []).forEach(s => s._g && (s._g.gain.value = v)); }
  stop(key) { (this.byKey.get(key) || []).forEach(s => { try { s.stop(); } catch {} }); }
  stopAll() { [...this.active].forEach(s => { try { s.stop(); } catch {} }); this.stopProne(); }
  /** PROne page audio (PCM chunks from the embedded view): scheduled gaplessly into the same paths as samples, so Send to mic / Monitor / volume / mute apply. */
  pushProne(sr, l, r) {
    const t = this.pn ||= {}; this.pnSrc ||= new Set();
    for (const [ctx, gain, on, k] of [[this.micCtx, this.micGain, this.sendToMic, 'mic'], [this.monCtx, this.monGain, this.monitor && !this.callMon, 'mon']]) {
      if (!on) continue; if (ctx.state === 'suspended') ctx.resume();
      const b = ctx.createBuffer(2, l.length, sr); b.copyToChannel(l, 0); b.copyToChannel(r, 1);
      const s = ctx.createBufferSource(); s.buffer = b; s.connect(gain);
      const lead = this.pnLead ||= { mic: 0.3, mon: 0.3 }; let at = t[k] || 0, now = ctx.currentTime;
      if (at < now + 0.01) { if (at > 0 && now - at < 0.25) lead[k] = Math.min(1, lead[k] * 1.4); at = now + lead[k]; } // underrun: rebuffer, with a bigger cushion next time
      else if (at - now > lead[k] + 0.5) continue; // source clock faster than the output: drop a chunk instead of drifting into latency
      s.start(at); t[k] = at + b.duration;
      this.pnSrc.add(s); s.onended = () => this.pnSrc.delete(s);
    }
  }
  stopProne() { (this.pnSrc || []).forEach(s => { try { s.stop(); } catch {} }); this.pnSrc?.clear(); this.pn = {}; this.pnLead = { mic: 0.3, mon: 0.3 }; window.api?.prone('stopAudio').catch(() => {}); }
  /** Mute the real mic independently on the virtual-mic path (what the call hears) and/or the headphone sidetone. Samples are unaffected. */
  setMicMute(toCall, toHeadphones) { this.micMuted = !!toCall; this.monMuted = !!toHeadphones; const f = (g, c, v) => g && g.gain.setTargetAtTime(v, c.currentTime, 0.01); f(this.micMuteG, this.micCtx, toCall ? 0 : (this.vMic ?? 1)); f(this.monMuteG, this.monCtx, (toHeadphones || this.callMon) ? 0 : (this.vMic ?? 1)); }
  // Real mic: `mix` sends it to the virtual mic; `hear` plays it in the headphones (sidetone). Independent toggles, one shared stream.
  async setMic(mix, hear, deviceId) {
    const seq = this.micSeq = (this.micSeq || 0) + 1;
    this.micSrc?.disconnect(); this.monSrc?.disconnect(); this.micSrc = this.monSrc = null;
    this.mixOn = mix; this.hearOn = hear;
    if (!mix && !hear) { this.micStream?.getTracks().forEach(t => t.stop()); this.micStream = null; return; }
    if (this.micStreamId !== (deviceId || '') || !this.micStream?.active) {
      this.micStream?.getTracks().forEach(t => t.stop());
      const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false } });
      if (seq !== this.micSeq) { s.getTracks().forEach(t => t.stop()); return; } // a newer call took over
      this.micStream = s; this.micStreamId = deviceId || '';
    }
    if (mix) { this.micSrc = this.micCtx.createMediaStreamSource(this.micStream); this.micMuteG = this.micCtx.createGain(); this.micMuteG.gain.value = this.micMuted ? 0 : (this.vMic ?? 1); this.micSrc.connect(this.micMuteG); this.micMuteG.connect(this.mixGate); this.micMuteG.connect(this.anIn); }
    if (hear) { this.monSrc = this.monCtx.createMediaStreamSource(this.micStream); this.monMuteG = this.monCtx.createGain(); this.monMuteG.gain.value = (this.monMuted || this.callMon) ? 0 : (this.vMic ?? 1); this.monSrc.connect(this.monMuteG); this.monMuteG.connect(this.monOutG); }
  }
}
