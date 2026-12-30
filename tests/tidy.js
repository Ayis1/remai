// The project's formatter on what a model changed: only around the change, and
// never at the cost of the work. No app and no model. Usage: node tests/tidy.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');

// Puts spaces around =, wraps a file that says WRAP, fails on BROKEN, and takes forever on SLOW.
const FORMAT = `const fs = require('fs'); for (const f of process.argv.slice(2)) { let t = fs.readFileSync(f, 'latin1'); if (t.includes('BROKEN')) { fs.writeFileSync(f, 'half'); console.error('cannot read ' + f); process.exit(2); }
t = t.replace(/ *= */g, ' = '); if (t.includes('WRAP')) t = t.replace('WRAP', 'WRAP(') + ')\\n'; fs.writeFileSync(f, t, 'latin1'); }`;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body),
    did = b.messages.filter(m => m.role === 'tool').length,
    out = m => res.write(JSON.stringify({ message: { role: 'assistant', content: '', ...m }, done: false }) + '\n');
  if (!b.tools) out({ content: 'FILE: a.js\n<<<<<<< OLD\ntwo = 2\n=======\ntwo=22\n>>>>>>> NEW\n' });
  else if (!did) out({ tool_calls: [{ function: { name: 'edit_file', arguments: { path: 'a.js', old: 'two = 22', new: 'two=222' } } }] });
  else out({ content: 'Did it.' });
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 100,
      eval_count: 30,
      eval_duration: 1e9
    }) + '\n'
  );
});
server.listen(0, '127.0.0.1', async () => {
  try {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
      home = path.join(dir, 'game folder'),
      root = path.join(dir, 'data');
    fs.mkdirSync(home);
    fs.mkdirSync(root);
    process.env.REMAI_OLLAMA = `http://127.0.0.1:${server.address().port}`;
    process.env.REMAI_CLAUDE_HOME = dir;
    const { tidy, likely } = require('../lib/tidy');
    const tool = path.join(dir, 'format.js'),
      how = { command: `node "${tool}" {files}`, files: ['*.js'] };
    fs.writeFileSync(tool, FORMAT);
    const at = f => path.join(home, f),
      read = f => fs.readFileSync(at(f), 'latin1'),
      one = async (f, before, after, h = how) => {
        fs.writeFileSync(at(f), after, 'latin1');
        return tidy(
          [{ path: at(f), before: before == null ? null : Buffer.from(before, 'latin1'), after: Buffer.from(after, 'latin1') }],
          home,
          h
        );
      };
    let r = await one('x.js', 'a=1\r\nb=2\r\nc\r\nd\r\ne=5\r\n', 'a=1\r\nb=3\r\nc\r\nd\r\ne=5\r\n');
    assert.equal(read('x.js'), 'a = 1\r\nb = 3\r\nc\r\nd\r\ne=5\r\n');
    assert.equal(r.done.length, 1);
    assert.ok(!r.problem);
    await one('x.js', null, 'a=1\ne=5\n');
    assert.equal(read('x.js'), 'a = 1\ne = 5\n', 'a new file is tidied as a whole');
    await one('l.js', 'x\n\xe6\n', 'x=1\n\xe6\n');
    assert.equal(read('l.js'), 'x = 1\n\xe6\n');
    r = await one('w.js', 'a\nb\nc=1\nd\n', 'WRAP\nb\nc=1\nd\n');
    assert.equal(read('w.js'), 'WRAP\nb\nc=1\nd\n', 'half of what belongs together is not kept');
    assert.equal(r.done.length, 0);
    r = await one('b.js', 'a\n', 'BROKEN=1\n');
    assert.equal(read('b.js'), 'BROKEN=1\n');
    assert.match(r.problem, /cannot read/);
    r = await one('t.txt', 'a\n', 'a=1\n');
    assert.equal(read('t.txt'), 'a=1\n');
    r = await one('y.js', 'a\n', 'a=1\n', { command: 'no-such-tool {files}', files: ['*.js'] });
    assert.equal(read('y.js'), 'a=1\n');
    assert.ok(r.problem);
    fs.writeFileSync(at('package.json'), '{"devDependencies":{"prettier":"3"}}');
    assert.match(likely(home)[0].command, /prettier/);
    fs.rmSync(at('package.json'));
    console.log('ok - only what stands around the change is tidied, and a formatter that fails leaves the work alone');

    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: home, encoding: 'utf8' });
    for (const f of fs.readdirSync(home)) fs.rmSync(at(f));
    fs.writeFileSync(at('a.js'), 'one=1\n\n\ntwo = 2\n\n\nthree=3\n');
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'one');
    const { Projects } = require('../lib/projects'),
      projects = new Projects(root),
      p = projects.add(home, true);
    projects.setFormat(p.id, how);
    assert.throws(() => projects.setFormat(p.id, { command: 'x', files: [] }), /which files/);
    fs.writeFileSync(path.join(root, 'shared.json'), JSON.stringify({ folders: [home] }));
    const { Jobs } = require('../bridge/jobs'),
      jobs = new Jobs(root, { folder: home }),
      { undo } = require('../lib/edits');
    let got = await jobs.wait(await jobs.submit({ task: 'change it', files: [at('a.js')], kind: 'code', change: true }));
    assert.equal(read('a.js'), 'one=1\n\n\ntwo = 22\n\n\nthree=3\n');
    assert.match(got.text, /\+two = 22/);
    assert.equal(jobs.store.load(got.id).job.tidy.files, 1);
    git('commit', '-qam', 'two');
    got = await jobs.wait(await jobs.submit({ task: 'change it again', kind: 'code', tools: 'work' }));
    assert.equal(read('a.js'), 'one=1\n\n\ntwo = 222\n\n\nthree=3\n', JSON.stringify(got));
    undo(path.join(root, 'undo', got.id + '.json'));
    assert.equal(read('a.js'), 'one=1\n\n\ntwo = 22\n\n\nthree=3\n');
    const { Toolbox } = require('../lib/toolbox'),
      { Shared } = require('../lib/shared'),
      box = { step: 'aaaa' },
      said = await new Toolbox({ store: { root }, shared: new Shared(root), projects }).edit(
        { path: at('a.js'), old: 'three=3', new: 'three=33' },
        box
      );
    assert.match(said, /formatter of the project then tidied it/);
    assert.equal(read('a.js'), 'one=1\n\n\ntwo = 22\n\n\nthree = 33\n');
    assert.equal(box.changes[0].blocks[0].now, 'three = 33');
    console.log('ok - jobs, goals and chats tidy what they changed, and it can be undone');
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('all passed');
    process.exit(0);
  } catch (e) {
    console.error('FAILED', e);
    process.exit(1);
  }
});
