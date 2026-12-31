// Model: read-only GitHub summary through the `gh` CLI (its own stored login; the token never enters this app).
// `run(args)` -> Promise<stdout string>. Only fixed argument lists are used; repo names come from config and are validated.
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
const scrub = s => String(s || '').replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, '***').replace(/\s+/g, ' ').trim().slice(0, 200);
const ghUrl = u => typeof u === 'string' && /^https:\/\/github\.com\//.test(u) ? u : '';
const slimPr = p => ({ repo: (p.repository && (p.repository.nameWithOwner || p.repository.name)) || '', number: p.number | 0, title: String(p.title || '').slice(0, 200), url: ghUrl(p.url), draft: !!p.isDraft, updatedAt: p.updatedAt || '' });
const runState = r => r.status !== 'completed' ? 'running' : r.conclusion === 'success' ? 'ok' : ['skipped', 'neutral'].includes(r.conclusion) ? 'skipped' : r.conclusion === 'cancelled' ? 'cancelled' : 'failed';
const slimRun = (repo, r) => ({ repo, workflow: String(r.workflowName || '').slice(0, 80), title: String(r.displayTitle || '').slice(0, 120), branch: String(r.headBranch || '').slice(0, 80), state: runState(r), url: ghUrl(r.url), createdAt: r.createdAt || '' });
const PR_FIELDS = 'number,title,url,repository,isDraft,updatedAt';

function createGithub({ run, repos = () => [], now = Date.now, ttl = 120000 }) {
  let cache = null, inflight = null;
  const json = async args => { const o = await run(args); try { return JSON.parse(o || 'null'); } catch { throw new Error('gh: bad JSON'); } };
  async function pickRepos() {
    const cfg = (repos() || []).filter(r => REPO.test(r)).slice(0, 6); if (cfg.length) return cfg;
    const l = await json(['repo', 'list', '--limit', '20', '--json', 'nameWithOwner,pushedAt']);
    return (Array.isArray(l) ? l : []).filter(r => r && REPO.test(r.nameWithOwner)).sort((a, b) => String(b.pushedAt).localeCompare(String(a.pushedAt))).slice(0, 4).map(r => r.nameWithOwner);
  }
  async function fetchAll() {
    const t = now();
    try {
      const login = String(await run(['api', 'user', '--jq', '.login'])).trim().slice(0, 60);
      const [mine, review] = await Promise.all([
        json(['search', 'prs', '--author', '@me', '--state', 'open', '--limit', '20', '--json', PR_FIELDS]),
        json(['search', 'prs', '--review-requested', '@me', '--state', 'open', '--limit', '20', '--json', PR_FIELDS])]);
      const rs = await pickRepos();
      const runs = (await Promise.all(rs.map(r => json(['run', 'list', '-R', r, '--limit', '3', '--json', 'status,conclusion,workflowName,displayTitle,headBranch,url,createdAt']).then(l => (Array.isArray(l) ? l : []).map(x => slimRun(r, x)), e => [{ repo: r, workflow: '', title: scrub(e.message), branch: '', state: 'error', url: '', createdAt: '' }])))).flat();
      return { ok: true, at: t, login, mine: (mine || []).map(slimPr), review: (review || []).map(slimPr), repos: rs, runs, failing: runs.filter(r => r.state === 'failed').length };
    } catch (e) { return { ok: false, at: t, error: scrub(e.message) || 'gh failed' }; }
  }
  return {
    async summary(force) {
      if (!force && cache && now() - cache.at < ttl) return cache;
      if (!inflight) inflight = fetchAll().then(r => { cache = r; return r; }).finally(() => { inflight = null; });
      return inflight;
    },
    cached: () => cache,
  };
}
module.exports = { createGithub, scrub, ghUrl, REPO, runState };
