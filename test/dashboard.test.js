const test = require('node:test'), assert = require('node:assert');
const { Supervisor } = require('../src/models/supervisor.js');
const { AlertStore, proneAlerts } = require('../src/models/alerts.js');
const { createGithub, scrub, ghUrl } = require('../src/models/github.js');
const { unitStarter } = require('../src/models/services.js');
const { iconBitmap, loginArgs } = require('../src/controllers/tray.js');
const { setupDashboard } = require('../src/controllers/dashboard.js');

test('supervisor: up service is never started', async () => {
  let starts = 0; const s = new Supervisor({ name: 'x', health: async () => true, start: async () => starts++ });
  assert.equal((await s.tick()).status, 'up'); assert.equal(starts, 0); assert.equal(s.state().startedByUs, false);
});
test('supervisor: down -> start, then exponential backoff', async () => {
  let t = 0, starts = 0; const s = new Supervisor({ name: 'x', health: async () => false, start: async () => starts++, now: () => t, baseDelay: 1000, maxDelay: 4000 });
  assert.equal((await s.tick()).status, 'starting'); assert.equal(starts, 1);
  t = 500; await s.tick(); assert.equal(starts, 1, 'waits during backoff');
  t = 1000; await s.tick(); assert.equal(starts, 2);
  t = 2999; await s.tick(); assert.equal(starts, 2); t = 3000; await s.tick(); assert.equal(starts, 3);
  t = 6999; await s.tick(); assert.equal(starts, 3); assert.equal(s.state().status, 'failed');
  t = 7000; await s.tick(); assert.equal(starts, 4, 'delay capped at maxDelay');
});
test('supervisor: recovers, resets backoff; health throw = down; start error recorded', async () => {
  let ok = false, t = 0; const s = new Supervisor({ name: 'x', health: async () => { if (ok === 'throw') throw new Error('x'); return ok; }, start: async () => { throw new Error('boom'); }, now: () => t });
  const r = await s.tick(); assert.equal(r.lastError, 'boom'); ok = true; t = 1; assert.equal((await s.tick()).status, 'up'); assert.equal(s.failures, 0);
  ok = 'throw'; t = 2; assert.equal((await s.tick()).status, 'starting');
});
test('supervisor: autoStart off only monitors; kick resets backoff', async () => {
  let starts = 0; const s = new Supervisor({ name: 'x', health: async () => false, start: async () => starts++, autoStart: false });
  assert.equal((await s.tick()).status, 'down'); assert.equal(starts, 0); await s.kick(); assert.equal(starts, 1);
  const n = new Supervisor({ name: 'y', health: async () => false }); await assert.rejects(n.kick());
});
test('unitStarter: wsl on Windows, no shell, validated unit', async () => {
  const calls = []; const exec = (c, a, o, cb) => { calls.push([c, a]); cb(null, '', ''); };
  await unitStarter('prone-backend', { platform: 'win32', exec })();
  await unitStarter('opencode-serve', { platform: 'linux', exec })();
  assert.deepEqual(calls, [['wsl.exe', ['-e', 'systemctl', '--user', 'start', 'prone-backend']], ['systemctl', ['--user', 'start', 'opencode-serve']]]);
  assert.throws(() => unitStarter('x; rm -rf /'));
  await assert.rejects(unitStarter('u', { exec: (c, a, o, cb) => cb(new Error('e'), '', 'Unit not found') })(), /Unit not found/);
});
test('alerts: dedupe, cap, replaceSource, validation', () => {
  const a = new AlertStore({ max: 3, now: () => 5 });
  assert.equal(a.add({ text: '' }), null); a.add({ source: 'teams', text: 'hi' }); a.add({ source: 'teams', text: 'hi' });
  assert.equal(a.list().length, 1); ['a', 'b', 'c'].forEach(t => a.add({ source: 's', text: t })); assert.equal(a.list().length, 3); assert.equal(a.list()[0].text, 'c');
  a.replaceSource('prone', [{ text: 'disk', level: 'crit' }]); assert.equal(a.list().filter(x => x.source === 'prone').length, 1); assert.equal(a.add({ text: 'x', level: 'evil' }).level, 'info');
  a.clear('prone'); assert.ok(!a.list().some(x => x.source === 'prone'));
});
test('proneAlerts: picks warn/crit and failed probes only', () => {
  const r = proneAlerts({ pc: { disk_d: { pct: 77, level: 'ok' } }, nas: { reachable: true, disk: { pct: 89.4, level: 'warn' }, backup: { level: 'ok' } }, services: [{ name: 'Video', ok: false }, { name: 'A', ok: true }] });
  assert.deepEqual(r.map(x => x.text), ['NAS disk 89.4%', 'Video down']); assert.deepEqual(proneAlerts(null), []);
});
test('github: scrubs tokens, only github.com urls', () => {
  assert.equal(scrub('bad ghp_abcDEF123 and github_pat_X_y'), 'bad *** and ***');
  assert.equal(ghUrl('https://github.com/a/b/pull/1'), 'https://github.com/a/b/pull/1'); assert.equal(ghUrl('javascript:alert(1)'), ''); assert.equal(ghUrl('https://evil.com/github.com/'), '');
});
test('github: summary with fake gh, cache, invalid repos ignored', async () => {
  const calls = []; let t = 0;
  const run = async args => { calls.push(args.join(' ')); const k = args.slice(0, 2).join(' ');
    if (k === 'api user') return 'me\n';
    if (k === 'search prs') return JSON.stringify(args.includes('--author') ? [{ number: 3, title: 'Mine', url: 'https://github.com/o/r/pull/3', repository: { nameWithOwner: 'o/r' } }] : []);
    if (k === 'run list') return JSON.stringify(args[3] === 'o/bad' ? [] : [{ status: 'completed', conclusion: 'failure', workflowName: 'CI', headBranch: 'main', url: 'https://github.com/o/r/actions/runs/1' }, { status: 'in_progress' }]);
    throw new Error('unexpected ' + args.join(' ')); };
  const g = createGithub({ run, repos: () => ['o/r', 'bad repo; x', 'o/bad'], now: () => t, ttl: 100 });
  const s = await g.summary(); assert.equal(s.ok, true); assert.equal(s.login, 'me'); assert.equal(s.mine[0].number, 3); assert.deepEqual(s.repos, ['o/r', 'o/bad']);
  assert.deepEqual(s.runs.map(r => r.state), ['failed', 'running']); assert.equal(s.failing, 1);
  const n = calls.length; await g.summary(); assert.equal(calls.length, n, 'cached'); t = 200; await g.summary(); assert.ok(calls.length > n);
  const bad = createGithub({ run: async () => { throw new Error('HTTP 401 token ghp_SECRET123'); } }); const b = await bad.summary(); assert.equal(b.ok, false); assert.ok(!b.error.includes('SECRET'));
});
test('github: default repos = most recently pushed', async () => {
  const run = async args => args[0] === 'repo' ? JSON.stringify([{ nameWithOwner: 'o/old', pushedAt: '2020' }, { nameWithOwner: 'o/new', pushedAt: '2026' }]) : args[0] === 'api' ? 'me' : '[]';
  assert.deepEqual((await createGithub({ run }).summary()).repos, ['o/new', 'o/old']);
});
test('tray: icon bitmap and login args', () => {
  const b = iconBitmap(32); assert.equal(b.length, 32 * 32 * 4); assert.equal(b[3], 0, 'corner transparent'); assert.equal(b[(16 * 32 + 16) * 4 + 3], 255);
  const app = { getAppPath: () => 'D:\\app' }; assert.deepEqual(loginArgs(app, false), ['D:\\app', '--hidden']); assert.deepEqual(loginArgs(app, true), ['--hidden']);
});
function dashFixture() {
  const handlers = {}, sent = [], opened = []; let acted = 0;
  const svc = new Supervisor({ name: 'prone', label: 'PROne', health: async () => true, start: async () => {} });
  const d = setupDashboard({ ipcMain: { handle: (ch, f) => { handlers[ch] = f; } }, send: (c, x) => sent.push([c, x]), services: [svc], alerts: new AlertStore(),
    github: { summary: async () => ({ ok: true }), cached: () => null }, teamsState: () => ({ state: 'connected', detail: '' }), bridgeInfo: () => ({ port: 8790, clients: 2, token: 'SECRET' }),
    proneStatus: async () => ({ services: [{ name: 'NAS', ok: false }] }), openExternal: u => opened.push(u), actions: { go: () => ++acted } });
  return { d, call: (m, a) => handlers.dash({}, m, a), sent, opened, acted: () => acted };
}
test('dashboard: state snapshot never leaks bridge token', async () => {
  const { call } = dashFixture(); const s = await call('state');
  assert.deepEqual(s.bridge, { status: 'up', port: 8790, clients: 2 }); assert.ok(!JSON.stringify(s).includes('SECRET')); assert.equal(s.teams.state, 'connected');
});
test('dashboard: rejects unknown calls, actions and urls', async () => {
  const { call, opened, acted } = dashFixture();
  await assert.rejects(call('evil'), /Unknown dashboard/); await assert.rejects(call('__proto__'), /Unknown/); await assert.rejects(call(42), /Unknown/);
  await assert.rejects(call('action', { name: 'toString' }), /Unknown action/); await call('action', { name: 'go' }); assert.equal(acted(), 1);
  await assert.rejects(call('open', { url: 'file:///C:/x' }), /not allowed/); await assert.rejects(call('open', { url: 'http://127.0.0.1:8000/x y' }), /not allowed/);
  await call('open', { url: 'https://github.com/o/r' }); assert.deepEqual(opened, ['https://github.com/o/r']);
  await assert.rejects(call('start', { name: 'nope' }), /Unknown service/);
});
test('dashboard: ticks push state and PROne alerts', async () => {
  const { d, sent } = dashFixture(); await d.tickServices(); await d.tickProne();
  const last = sent.at(-1)[1]; assert.equal(sent.at(-1)[0], 'dash-state'); assert.equal(last.services[0].status, 'up'); assert.equal(last.alerts[0].text, 'NAS down');
});
