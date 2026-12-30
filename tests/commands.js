// Commands a model runs by itself: what runs, what asks, and what it changed.
// Usage: node tests/commands.js
const assert = require('node:assert/strict');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { execFileSync } = require('child_process');
process.env.REMAI_COMMAND = '1500';
process.env.MY_API_KEY = 'hush';
const commands = require('../lib/commands');
const { Toolbox } = require('../lib/toolbox');
const { undo } = require('../lib/edits');

(async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    data = path.join(dir, 'data');
  fs.mkdirSync(path.join(home, 'src'), { recursive: true });
  fs.mkdirSync(data);
  const judge = (c, o) => commands.judge(c, { level: 'wide', folder: home, ...o }),
    kind = v => Object.keys(v)[0],
    allowed = ['npm test', 'npm run *'];
  for (const c of [
    'npm test',
    'node -e "1"',
    'git diff',
    'npx prettier --write src',
    'echo a > b.txt',
    'npm run start',
    `dir ${path.join(home, 'src')}`
  ])
    assert.equal(kind(judge(c)), 'ok', c);
  for (const c of [
    'git push',
    'git -C . commit -m x',
    'del a',
    'd^el a',
    'd""el a',
    'x && rd /s /q b',
    'cmd /c "del a"',
    'curl http://x',
    'C:\\Windows\\System32\\curl.exe x',
    'type ..\\x',
    'type src\\..\\..\\x',
    'type C:\\Windows\\win.ini',
    'type \\\\pc\\share\\x',
    'echo %USERPROFILE%',
    'type .env',
    'npm i -g x',
    'npm publish',
    'reg add x',
    'powershell -Command "Remove-Item a"',
    'powershell -enc QUJDREVGR0hJSktMTU5PUFFSU1Q='
  ])
    assert.equal(kind(judge(c)), 'ask', c);
  for (const [c, want] of [
    ['npm test', 'ok'],
    ['npm run x', 'ok'],
    ['npm test && npm run b', 'ok'],
    ['npm run x && del a', 'no'],
    ['npm run x > y', 'no'],
    ['npm run "a & del b"', 'no'],
    ['npm testx', 'no'],
    ['npm run %X%', 'no'],
    ['node x', 'no']
  ])
    assert.equal(kind(judge(c, { level: 'listed', allowed })), want, c);
  assert.equal(kind(judge('node x', { level: 'ask' })), 'ask');
  assert.equal(kind(judge('npm test', { allowed, web: true })), 'ask', 'after reading the web everything asks');
  assert.equal(kind(judge('git add .', { own: true, level: 'wide' })), 'no');
  assert.equal(kind(judge('a\nb')), 'no');
  assert.equal(kind(judge('')), 'no');
  console.log('ok - what runs, what asks and what does not run');

  assert.match(await commands.run('echo hi& exit 3', home, {}), /^It ended with error 3\.\nhi/);
  assert.doesNotMatch(await commands.run('set', home, {}), /hush/);
  assert.match(await commands.run('ping -n 20 127.0.0.1', home, {}), /^It was stopped after .*did not end\.\n.*127\.0\.0\.1/s);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 200);
  await assert.rejects(commands.run('ping -n 20 127.0.0.1', home, { signal: stop.signal }), /stopped/);
  console.log('ok - a command that does not end is stopped, and no password goes along');

  const git = (...a) => execFileSync('git', a, { cwd: home, stdio: 'ignore' }),
    at = f => path.join(home, f);
  fs.writeFileSync(at('src/a.txt'), 'one\ntwo\n');
  fs.writeFileSync(at('b.txt'), 'b\n');
  fs.writeFileSync(at('c.txt'), 'c\n');
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-qm', 'first');
  fs.writeFileSync(at('c.txt'), 'mine\n');
  const project = { id: 'p', name: 'Game', folder: home, commands: 'wide', checks: [] },
    projects = { list: () => [project], at: () => project, setCheck: (id, command, state) => project.checks.push({ command, state }) };
  const box = new Toolbox({
    store: { root: data, settings: () => ({}) },
    connectors: { tools: async () => [] },
    skills: { list: () => [] },
    shared: {
      roots: () => [home],
      find: () => [],
      read() {
        throw new Error('no');
      }
    },
    search: {},
    projects
  });
  const ready = await box.prepare({ project: true }),
    tool = ready.offered.get('run_command');
  assert.deepEqual(Object.keys(tool.spec.function.parameters.properties), ['command']);
  ready.step = 'step-1';
  fs.writeFileSync(
    at('x.js'),
    "const fs = require('fs'); fs.writeFileSync('src/a.txt', 'one\\n2\\n'); fs.rmSync('b.txt'); fs.writeFileSync('new.txt', 'n\\n'); fs.writeFileSync('c.txt', 'mine too\\n');"
  );
  git('add', 'x.js');
  git('commit', '-qm', 'x');
  const said = await box.perform(tool, { command: 'node x.js' }, ready);
  assert.match(said, /^It worked\..*It changed .*b\.txt/s);
  assert.equal(ready.changes.length, 4);
  assert.deepEqual(ready.changes.find(c => /a\.txt/.test(c.path)).blocks, [{ line: 2, old: 'two', now: '2' }]);
  undo(path.join(data, 'undo', 'step-1.json'));
  assert.deepEqual(
    ['src/a.txt', 'b.txt', 'c.txt'].map(f => fs.readFileSync(at(f), 'utf8')),
    ['one\ntwo\n', 'b\n', 'mine\n']
  );
  assert.ok(!fs.existsSync(at('new.txt')));
  assert.equal(kind(box.judge(tool, { command: 'node y.js' }, { web: true })), 'ask');
  box.allowAlways(tool, { command: 'del z' });
  assert.equal(kind(box.judge(tool, { command: 'del z' }, {})), 'ok');
  project.commands = undefined;
  project.checks = [];
  assert.ok(!(await box.prepare({ project: true })).offered.has('run_command'), 'nothing is allowed, so nothing is offered');
  console.log('ok - what a command changed is shown and can be undone, also a deleted file\nall passed');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
})().catch(e => {
  console.error('FAILED', e);
  process.exit(1);
});
