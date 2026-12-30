// Preload of the embedded PROne view (sandboxed). Routes <audio>/<video> playback to the app's soundboard engine as PCM.
const { contextBridge, ipcRenderer, webFrame } = require('electron');
if (ipcRenderer.sendSync('prone-route')) {
  contextBridge.exposeInMainWorld('__sbSend', (sr, l, r) => ipcRenderer.send('prone-pcm', { sr, l, r }));
  webFrame.executeJavaScript(`(() => {
    if (window.__sbPatched) return; window.__sbPatched = true;
    let T, proc, quiet = 99; const all = new Set();
    const init = () => { if (T) return; T = new AudioContext({ latencyHint: 'playback' }); proc = T.createScriptProcessor(4096, 2, 2); const z = T.createGain(); z.gain.value = 0; proc.connect(z); z.connect(T.destination);
      proc.onaudioprocess = e => { const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.getChannelData(1); let m = 0; for (let i = 0; i < l.length; i += 8) m = Math.max(m, Math.abs(l[i]), Math.abs(r[i])); quiet = m > 1e-4 ? 0 : quiet + 1; if (quiet > 3) return; window.__sbSend(T.sampleRate, new Float32Array(l), new Float32Array(r)); }; };
    const tap = el => { if (el.__sbTap) return; try { const o = new URL(el.currentSrc || el.src || location.href, location.href).origin; if (o !== location.origin && !el.crossOrigin) return; /* cross-origin without CORS would be silent: leave on default output */
      init(); T.resume(); el.__sbTap = 1; all.add(el); T.createMediaElementSource(el).connect(proc); } catch (e) { el.__sbTap = 0; } };
    const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { tap(this); return play.apply(this, arguments); };
    window.__sbStop = () => all.forEach(e => { try { e.pause(); } catch (x) {} });
  })()`, true).catch(() => {});
}
