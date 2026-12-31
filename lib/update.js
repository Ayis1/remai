// @ts-check
// Whether there is a newer version of RemAI on GitHub, and whether its tests passed there.
// Used by the app, which offers the update, and by tools/update.mjs, which installs it. GitHub is asked without signing in.
const { execFile } = require('child_process');

const git = (root, ...args) =>
  /** @type {Promise<string>} */ (
    new Promise((ok, no) =>
      execFile('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60000 }, (e, out) => (e ? no(e) : ok(String(out).trim())))
    )
  );
// owner/name from the address of the repository, in either form git knows.
const place = url => /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(String(url).trim())?.[1] || '';

/**
 * What GitHub says about the tests of a commit.
 * @param {string} repo owner/name
 * @param {string} sha
 * @param {typeof fetch} [ask]
 * @returns {Promise<'passed' | 'running' | 'failed' | 'none' | 'unknown'>}
 */
async function tested(repo, sha, ask = fetch) {
  try {
    const r = await ask(`https://api.github.com/repos/${repo}/commits/${sha}/check-runs`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'RemAI' },
      signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) return 'unknown';
    const runs = (await r.json()).check_runs || [];
    if (runs.some(c => c.conclusion === 'success')) return 'passed';
    if (runs.some(c => c.status !== 'completed')) return 'running';
    return runs.length ? 'failed' : 'none';
  } catch {
    return 'unknown';
  }
}

/**
 * Fetches, and says what is new. null when this folder is the newest version, or is not a copy from GitHub.
 * @param {string} root the folder of the source
 * @param {{ ask?: typeof fetch }} [how]
 * @returns {Promise<{ sha: string, state: 'passed' | 'running' | 'failed' | 'none' | 'unknown', news: string[] } | null>}
 */
async function look(root, { ask } = {}) {
  const repo = place(await git(root, 'remote', 'get-url', 'origin'));
  if (!repo) return null;
  await git(root, 'fetch', '-q', 'origin', 'main');
  const sha = await git(root, 'rev-parse', 'FETCH_HEAD');
  // Only what is ahead of this folder counts. A folder with work of its own that GitHub does not have is left alone.
  const news = (await git(root, 'log', '--format=%s', 'HEAD..FETCH_HEAD')).split('\n').filter(Boolean);
  if (!news.length) return null;
  return { sha, state: await tested(repo, sha, ask), news };
}
module.exports = { look, tested, place };
