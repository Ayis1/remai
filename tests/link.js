// "Test the link" and the check of Claude Code's own files, without a model and without Claude.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-link-'));
process.env.REMAI_CLAUDE_HOME = home;
process.env.REMAI_DATA = path.join(home, 'data');
fs.mkdirSync(process.env.REMAI_DATA);
const files = require('../lib/claudefiles');
const { Projects } = require('../lib/projects');
const { test, startConnector } = require('../lib/linktest');
const { head, version } = require('../lib/version');

(async () => {
  const folder = path.join(home, 'game');
  fs.mkdirSync(folder);
  const by = list => Object.fromEntries(list.map(r => [r.name, r.ok]));

  // Nothing of Claude Code is there.
  let r = by(files.check(folder));
  assert.equal(r['Claude Code keeps its conversations where RemAI looks'], false);
  assert.equal(r['Open sessions of Claude can be seen'], false);

  // Claude Code as it is today.
  const dir = files.transcriptsOf(folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'abc-1.jsonl'), JSON.stringify({ type: 'user', sessionId: 'abc-1', cwd: folder }) + '\n');
  fs.mkdirSync(files.sessionsDir(), { recursive: true });
  fs.writeFileSync(path.join(files.sessionsDir(), '123.json'), JSON.stringify({ sessionId: 'abc-1', cwd: folder, pid: 123 }));
  r = files.check(folder);
  assert.ok(
    r.every(x => x.ok === true),
    JSON.stringify(r)
  );

  // A version of Claude Code that writes its conversations in another form.
  fs.writeFileSync(path.join(dir, 'abc-2.jsonl'), JSON.stringify({ kind: 'user', session: 'abc-2' }) + '\n');
  fs.utimesSync(path.join(dir, 'abc-2.jsonl'), new Date(Date.now() + 5000), new Date(Date.now() + 5000));
  assert.equal(by(files.check(folder))['A conversation can be read'], false);
  console.log('ok - a change in how Claude Code keeps its files is noticed');

  // The whole test for a project: not connected, then connected.
  const projects = new Projects(process.env.REMAI_DATA),
    p = projects.add(folder);
  r = by(await test(projects, p));
  assert.equal(r['Claude knows RemAI in this folder'], false);
  assert.equal(r['Claude is told what you write here'], false);
  const server = path.join(__dirname, '..', 'bridge', 'server.js');
  fs.writeFileSync(
    files.setupFile(),
    JSON.stringify({ projects: { [folder]: { mcpServers: { remai: { command: 'node', args: [server] } } } } })
  );
  projects.hear(folder);
  r = await test(projects, p);
  assert.equal(by(r)['Claude knows RemAI in this folder'], true);
  assert.equal(by(r)['It points at this RemAI'], true);
  assert.equal(by(r)['The connector starts'], true, JSON.stringify(r));
  assert.match(r.find(x => x.name === 'The connector starts').why, /offers 13 tools/);
  assert.equal(by(r)['Claude is told what you write here'], true);

  // A connector that was moved away.
  fs.writeFileSync(
    files.setupFile(),
    JSON.stringify({ mcpServers: { remai: { command: 'node', args: [path.join(home, 'gone', 'server.js')] } } })
  );
  assert.equal(by(await test(projects, p))['It points at this RemAI'], false);
  assert.equal((await startConnector(path.join(home, 'gone', 'server.js'), folder, process.env, 5000)).ok, false);
  console.log('ok - the link is tested from both sides, and a connector that is gone is named');

  // Which commit this is, read from .git without starting git.
  assert.match(head(path.join(__dirname, '..')), /^[0-9a-f]{7}$/);
  assert.equal(version(), head(path.join(__dirname, '..')));
  assert.equal(head(home), '');
  console.log('ok - the version is the commit of the folder');

  // Claude Code keeps a git worktree under its repository, so a worktree is connected when the repository is.
  const repo = path.join(home, 'repo'),
    tree = path.join(repo, 'copy');
  fs.mkdirSync(tree, { recursive: true });
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${repo.replaceAll('\\', '/')}/.git/worktrees/copy\n`);
  const setup = { projects: { [repo.replaceAll('\\', '/')]: { mcpServers: { remai: { command: 'node' } } } } };
  const ps = new Projects(process.env.REMAI_DATA);
  assert.equal(ps.linked(tree, setup), true);
  assert.equal(ps.linked(folder, setup), false);
  console.log('ok - a worktree is connected when its repository is');

  // The skills that come along are given once. One that the user removed stays away.
  const { Skills } = require('../lib/skills');
  const { give } = require('../lib/gifts');
  const mine = new Skills(process.env.REMAI_DATA),
    kept = {},
    box = { settings: patch => Object.assign(kept, patch) };
  give(mine, box);
  const names = mine.list().map(x => x.name);
  for (const n of ['ponytail', 'ponytail-review', 'ponytail-audit', 'ponytail-debt', 'ponytail-help']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('ponytail-task-to-pr'));
  assert.match(mine.read('ponytail'), /lazy senior developer/);
  fs.rmSync(mine.remove('ponytail-debt'), { recursive: true });
  give(mine, box);
  assert.ok(
    !mine
      .list()
      .map(x => x.name)
      .includes('ponytail-debt')
  );
  console.log('ok - the skills of Ponytail are given once');

  // What GitHub says about the tests of a commit, without signing in.
  const { tested, place } = require('../lib/update');
  const says = runs => async () => ({ ok: true, json: async () => ({ check_runs: runs }) });
  assert.equal(place('https://github.com/someone/remai.git'), 'someone/remai');
  assert.equal(place('git@github.com:someone/remai'), 'someone/remai');
  assert.equal(await tested('a/b', 'c', says([{ status: 'completed', conclusion: 'success' }])), 'passed');
  assert.equal(await tested('a/b', 'c', says([{ status: 'in_progress', conclusion: null }])), 'running');
  assert.equal(await tested('a/b', 'c', says([{ status: 'completed', conclusion: 'failure' }])), 'failed');
  assert.equal(await tested('a/b', 'c', says([])), 'none');
  assert.equal(await tested('a/b', 'c', async () => ({ ok: false })), 'unknown');
  console.log('ok - a newer version counts only when its tests passed\nall passed');
})().catch(e => {
  console.error('FAILED', e);
  process.exit(1);
});
