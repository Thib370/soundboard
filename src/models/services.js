// Model: the background services DAMY keeps alive. Both run in WSL as systemd --user units (see COMMANDS/prone.sh);
// DAMY only health-checks them and runs `systemctl --user start <unit>` when down (idempotent, never stop/kill).
// Exposure is unchanged: the units keep their own bind addresses (PROne :8000, opencode 127.0.0.1:4096).
const { execFile } = require('child_process');
const { Supervisor } = require('./supervisor.js');

const UNIT = /^[\w@.-]{1,60}$/;
function unitStarter(unit, { platform = process.platform, exec = execFile } = {}) {
  if (!UNIT.test(unit)) throw new Error('bad unit');
  const [cmd, args] = platform === 'win32' ? ['wsl.exe', ['-e', 'systemctl', '--user', 'start', unit]] : ['systemctl', ['--user', 'start', unit]];
  return () => new Promise((res, rej) => exec(cmd, args, { windowsHide: true, timeout: 45000 }, (e, _o, err) => e ? rej(new Error(String(err || e.message).trim().slice(0, 200))) : res()));
}
const httpOk = (url, ms = 3000) => async () => { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); return r.status < 500; };

const DEFS = [
  { name: 'prone', label: 'PROne backend', unit: 'prone-backend', url: 'http://127.0.0.1:8000/api/health' },
  { name: 'opencode', label: 'opencode serve', unit: 'opencode-serve', url: 'http://127.0.0.1:4096/' },
];
function createServices({ cfg = () => ({}), log = () => {}, platform, exec } = {}) {
  return DEFS.map(d => new Supervisor({ name: d.name, label: d.label, url: d.url, health: httpOk(d.url), start: unitStarter(d.unit, { platform, exec }), autoStart: (cfg()[d.name] || {}).autoStart !== false, log }));
}
module.exports = { createServices, unitStarter, DEFS };
