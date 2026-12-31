// Model: supervises one external service (health check, start if down, exponential backoff).
// It never stops or kills anything: `start` must be idempotent (e.g. `systemctl --user start unit`).
class Supervisor {
  constructor({ name, label, url, health, start, autoStart = true, now = Date.now, log = () => {}, baseDelay = 10000, maxDelay = 600000 }) {
    if (typeof health !== 'function') throw new Error('health() required');
    Object.assign(this, { name, label: label || name, url: url || '', health, start, autoStart, now, log, baseDelay, maxDelay });
    this.failures = 0; this.nextTryAt = 0; this.busy = false;
    this.st = { status: 'unknown', startedByUs: false, starts: 0, lastError: '', checkedAt: 0, upSince: 0 };
  }
  delay(n) { return Math.min(this.maxDelay, this.baseDelay * 2 ** Math.max(0, n)); }
  state() { return { name: this.name, label: this.label, url: this.url, autoStart: !!this.autoStart, canStart: typeof this.start === 'function', ...this.st, nextTryAt: this.st.status === 'up' ? 0 : this.nextTryAt }; }
  async tick() {
    if (this.busy) return this.state(); this.busy = true;
    try {
      let ok = false; try { ok = !!(await this.health()); } catch { ok = false; }
      const t = this.now(); this.st.checkedAt = t;
      if (ok) { if (this.st.status !== 'up') { this.log(this.name + ' up'); this.st.upSince = t; } this.st.status = 'up'; this.failures = 0; this.nextTryAt = 0; this.st.lastError = ''; return this.state(); }
      if (this.st.status === 'up') this.log(this.name + ' went down');
      this.st.upSince = 0;
      if (!this.autoStart || typeof this.start !== 'function') { this.st.status = 'down'; return this.state(); }
      if (t < this.nextTryAt) { this.st.status = this.failures >= 3 ? 'failed' : 'down'; return this.state(); }
      return await this.doStart();
    } finally { this.busy = false; }
  }
  async doStart() {
    const t = this.now(); this.st.status = 'starting'; this.st.starts++; this.st.startedByUs = true;
    this.nextTryAt = t + this.delay(this.failures); this.failures++;
    this.log(this.name + ' starting (attempt ' + this.failures + ', next retry in ' + Math.round(this.delay(this.failures - 1) / 1000) + 's)');
    try { await this.start(); } catch (e) { this.st.lastError = String(e && e.message || e).slice(0, 200); this.log(this.name + ' start failed: ' + this.st.lastError); }
    return this.state();
  }
  // Manual "start now" from the UI: resets the backoff, still never kills.
  async kick() { if (typeof this.start !== 'function') throw new Error('Cannot start ' + this.name); this.failures = 0; this.nextTryAt = 0; this.busy = true; try { return await this.doStart(); } finally { this.busy = false; } }
}
module.exports = { Supervisor };
