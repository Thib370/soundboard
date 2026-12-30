const $ = id => document.getElementById(id); let d = null, sig = '';
const draw = x => {
  if (!x) return; const s = JSON.stringify(x); if (s === sig) return; sig = s; d = x;
  const sel = $('f'); sel.replaceChildren(new Option('All sounds', '*'), new Option('Unsorted', ''), ...x.folders.map(f => new Option(f, f))); sel.value = x.folder;
  const g = $('g'); g.replaceChildren(); x.sounds.filter(v => x.folder === '*' || v.folder === x.folder).forEach(v => { const b = document.createElement('button'); b.textContent = v.name; b.title = v.name; b.onclick = () => window.pad.play(v.id); g.append(b); });
};
$('f').onchange = e => { window.pad.folder(e.target.value); sig = ''; window.pad.data().then(draw); };
$('x').onclick = () => window.pad.stop();
const tick = () => window.pad.data().then(draw).catch(() => {}); tick(); setInterval(tick, 2000);
$('m').onclick = () => window.pad.collapse(); $('c').onclick = () => window.pad.close();
