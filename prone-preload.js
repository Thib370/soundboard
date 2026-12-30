// Preload of the embedded PROne view (sandboxed). Routes <audio>/<video> playback to the app's soundboard engine as PCM.
const { contextBridge, ipcRenderer, webFrame } = require('electron');
if (ipcRenderer.sendSync('prone-route')) {
  contextBridge.exposeInMainWorld('__sbSend', (sr, l, r) => ipcRenderer.send('prone-pcm', { sr, l, r }));
  webFrame.executeJavaScript(`(() => {
    if (window.__sbPatched) return; window.__sbPatched = true;
    let T, proc, node, ready, quiet = 99; const all = new Set();
    const WK = 'class C extends AudioWorkletProcessor{constructor(){super();this.q=[];this.q0=[];this.n=0;this.quiet=99}process(i){const c=i[0];if(!c||!c[0])return true;const l=c[0],r=c[1]||c[0];let m=0;for(let k=0;k<l.length;k+=4)m=Math.max(m,Math.abs(l[k]),Math.abs(r[k]));this.quiet=m>1e-4?0:this.quiet+1;if(this.quiet>40)return true;this.q.push(new Float32Array(l));this.q0.push(new Float32Array(r));if(++this.n>=16){const L=new Float32Array(2048),R=new Float32Array(2048);this.q.forEach((a,j)=>L.set(a,j*128));this.q0.forEach((a,j)=>R.set(a,j*128));this.port.postMessage({l:L,r:R},[L.buffer,R.buffer]);this.q=[];this.q0=[];this.n=0}return true}}registerProcessor("sb-tap",C)';
    const init = () => { if (T) return; T = new AudioContext({ latencyHint: 'playback' }); node = T.createGain(); ready = (T.audioWorklet ? T.audioWorklet.addModule(URL.createObjectURL(new Blob([WK], { type: 'text/javascript' }))) : Promise.reject(new Error('no AudioWorklet (insecure http page)'))).then(() => { const w = new AudioWorkletNode(T, 'sb-tap'); const z = T.createGain(); z.gain.value = 0; w.connect(z); z.connect(T.destination); console.log('[sb] worklet ok'); w.port.onmessage = e => window.__sbSend(T.sampleRate, e.data.l, e.data.r); node.connect(w); })
      .catch(e => { console.log('[sb] worklet failed: ' + e.message); proc = T.createScriptProcessor(4096, 2, 2); const z = T.createGain(); z.gain.value = 0; proc.connect(z); z.connect(T.destination); node.connect(proc);
        proc.onaudioprocess = e => { const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.getChannelData(1); let m = 0; for (let i = 0; i < l.length; i += 8) m = Math.max(m, Math.abs(l[i]), Math.abs(r[i])); quiet = m > 1e-4 ? 0 : quiet + 1; if (quiet > 3) return; window.__sbSend(T.sampleRate, new Float32Array(l), new Float32Array(r)); }; }); };
    const tap = el => { if (el.__sbTap) return; try { const o = new URL(el.currentSrc || el.src || location.href, location.href).origin; if (o !== location.origin && !el.crossOrigin) return; /* cross-origin without CORS would be silent: leave on default output */
      init(); T.resume(); el.__sbTap = 1; all.add(el); T.createMediaElementSource(el).connect(node); console.log('[sb] tapped'); } catch (e) { console.log('[sb] tap failed ' + e.message); el.__sbTap = 0; } };
    const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { tap(this); return play.apply(this, arguments); };
    window.__sbStop = () => all.forEach(e => { try { e.pause(); } catch (x) {} });
  })()`, true).catch(() => {});
}
