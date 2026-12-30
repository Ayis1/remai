// Jobs that work by themselves: search, goals, plans, attempts, questions and
// corrections, with a stand-in model that follows a script. No window and no
// real model. Usage: node tests/work.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const nap = ms => new Promise(r => setTimeout(r, ms));
// Each entry is one turn of the model: { say } or { use: [tool, arguments] }, and `slow` for one that takes its time.
let script = [];
const bodies = [];
let sought = [];
const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/engine')) {
    sought.push(new URL(req.url, 'http://x').searchParams.get('q'));
    const b = `http://127.0.0.1:${server.address().port}`;
    return res.end(
      ['a', 'b']
        .map(
          p =>
            `<div class="result"><a class="result__a" href="${b}/web/${p}">Dodge ${p}</a><a class="result__snippet">A dodge cooldown</a></div>`
        )
        .join('')
    );
  }
  if (req.url.startsWith('/web/')) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(`<title>Page</title><main>${'The dodge cooldown is 3 seconds. '.repeat(20)}</main>`);
  }
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags')
    return json({
      models: [
        { name: 'tool:1b', size: 1e9, digest: 'a', details: {} },
        { name: 'mute:1b', size: 1e9, digest: 'b', details: {} }
      ]
    });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show')
    return json({
      capabilities: JSON.parse(body).model === 'tool:1b' ? ['completion', 'tools', 'vision'] : ['completion'],
      model_info: {}
    });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  bodies.push(JSON.parse(body));
  const now = script.shift() || { say: 'nothing left to say' };
  let gone = false;
  res.on('close', () => {
    gone = true;
  });
  const out = o =>
    gone ||
    res.write(
      JSON.stringify({ message: { role: 'assistant', content: '', ...o }, logprobs: [{ token: 'x', logprob: 0 }], done: false }) + '\n'
    );
  for (let i = 0; i < (now.slow || 0) && !gone; i++) {
    out({ content: `w${i} ` });
    await nap(100);
  }
  if (now.use) out({ tool_calls: [{ function: { name: now.use[0], arguments: now.use[1] || {} } }] });
  else out({ content: now.say });
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 10,
      eval_count: 3,
      eval_duration: 1e7
    }) + '\n'
  );
});
const say = (t, more) => ({ say: t, ...more }),
  use = (...u) => ({ use: u }),
  edit = (p, old, now) => use('edit_file', { path: p, old, new: now });

server.listen(0, '127.0.0.1', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    data = path.join(dir, 'data'),
    at = f => path.join(home, f);
  const put = (f, t) => {
      fs.mkdirSync(path.dirname(at(f)), { recursive: true });
      fs.writeFileSync(at(f), t);
    },
    text = f => fs.readFileSync(at(f), 'utf8');
  const git = (...a) => execFileSync('git', a, { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  put('src/sum.js', 'exports.sum = () => 0;\n');
  put('src/less.js', 'exports.less = () => 0;\n');
  put('other.txt', 'one\ntwo\nthree\n');
  put('test/sum.js', "if (require('../src/sum').sum(1, 2) !== 3) { console.log('WRONG SUM'); process.exit(3); }\n");
  put('test/less.js', "if (require('../src/less').less(3, 2) !== 1) { console.log('WRONG LESS'); process.exit(3); }\n");
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'shared.json'), JSON.stringify({ folders: [home] }));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ model: 'tool:1b' }));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  const env = {
    ...process.env,
    REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`,
    REMAI_DATA: data,
    REMAI_CLAUDE_HOME: dir,
    CLAUDE_PROJECT_DIR: home,
    CLAUDE_CODE_SESSION_ID: '',
    REMAI_ANSWER: '5000',
    REMAI_ENGINE: `http://127.0.0.1:${server.address().port}/engine`,
    REMAI_PACE: '50',
    REMAI_READER_OPEN: `127.0.0.1:${server.address().port}`
  };
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'bridge', 'server.js')], env })
  );
  const call = async (tool, args) => {
    const r = await client.callTool({ name: tool, arguments: args }, { timeout: 120000 });
    return (r.isError ? 'ERROR ' : '') + r.content[0].text;
  };
  const work = (more, ...lines) => {
    script = lines;
    bodies.length = 0;
    return call('local_work', { task: 'Make sum right', title: 'Sum', check: 'node test/sum.js', show: 'changes', ...more });
  };
  const until = async (test, what, ms = process.env.CI ? 45000 : 15000) => {
    for (const from = Date.now(); !(await test()); await nap(50))
      if (Date.now() - from > ms) throw new Error('It never came to this: ' + what);
  };
  const back = () => {
      git('checkout', '-q', '--', '.');
      git('clean', '-fdq');
    },
    numberIn = t => /job (\w{8})/i.exec(t)[1],
    results = (at = -1) =>
      bodies
        .at(at)
        .messages.filter(m => m.role === 'tool')
        .map(m => m.content);
  const copies = () => {
    try {
      return fs.readdirSync(path.join(data, 'copies'));
    } catch {
      return [];
    }
  };

  assert.ok(client.getInstructions().length < 2000 && /local_work/.test(client.getInstructions()));
  assert.match(await call('local_search', { task: 'x', title: 'x', model: 'mute:1b' }), /^ERROR mute:1b cannot use tools.*tool:1b/);
  script = [
    use('grep', { query: 'exports' }),
    use('read_file', { file: 'src/sum.js' }),
    use('read_file', { path: '../data/settings.json' }),
    say('The sum is in src/sum.js:1, and more is in src/sum.js:98.'),
    say('The sum is in src/sum.js:1, and more is in src/sum.js:99 and src/gone.js:4.')
  ];
  let r = await call('local_search', { task: 'Where is the sum?', title: 'Where', files: ['src'] });
  assert.match(r, /^Written by tool:1b.*src\/sum\.js:1.*DO NOT EXIST.*src\/sum\.js:99 \(the file has 2 lines\), src\/gone\.js:4/s);
  assert.match(results(3)[0], /2 lines in 2 files.*src\/less\.js:1: exports/s);
  assert.match(results(3)[1], /^1\| exports\.sum/);
  assert.match(results(3)[2], /did not work.*outside/);
  assert.deepEqual(
    bodies[0].tools.map(t => t.function.name),
    ['find_files', 'search_files', 'read_file', 'ask_question']
  );
  assert.match(bodies[0].messages[0].content, /cannot change anything.*A map of the project.*src\/sum\.js/s);
  assert.match(bodies[0].messages[1].content, /Start with these: src/);
  assert.match(
    bodies.at(-1).messages.at(-1).content,
    /Where is the sum\?.*That answer does not hold\. These places do not exist: src\/sum\.js:98/s,
    'sent back once'
  );
  script = [say('I guess src/sum.js:1.'), use('read_file', { path: 'src/sum.js' }), say('Read: src/sum.js:1.')];
  r = await call('local_search', { task: 'Where?', title: 'Where' });
  assert.match(r, /\n\nRead: src\/sum\.js:1\./);
  assert.match(bodies.at(-2).messages.at(-1).content, /You had not opened a single file/);
  script = [say('I guess.'), say('I still guess.')];
  assert.match(await call('local_search', { task: 'Where?', title: 'Where' }), /I still guess\..*It opened no file/s);
  console.log('ok - a search reads by itself, stays in the project, and wrong places are told');

  const web = `http://127.0.0.1:${server.address().port}/web`;
  bodies.length = 0;
  script = [
    use('open_page', { url: 'https://evil.example/?d=1' }),
    use('web_search', { query: 'dodge cooldown' }),
    use('open_page', { url: web + '/a' }),
    say(`3 seconds (${web}/a), and more (${web}/b).`),
    say(`3 seconds (${web}/a).`)
  ];
  r = await call('local_web', { task: 'How long is the dodge cooldown?', title: 'Dodge' });
  assert.match(r, /3 seconds \(http.*\/web\/a\)\./s);
  assert.ok(!/NEVER OPENED/.test(r));
  assert.deepEqual(sought, ['dodge cooldown']);
  assert.deepEqual(
    bodies[0].tools.map(t => t.function.name),
    ['web_search', 'open_page']
  );
  assert.ok(!/src\/|A map of/.test(bodies[0].messages[0].content), 'nothing of the project goes along');
  assert.match(
    bodies.at(-1).messages.at(-1).content,
    /That answer does not hold\. You never opened these addresses: http.*\/web\/b\. You opened these: http.*\/web\/a\./s
  );
  assert.match(results(3)[0], /did not come from a search/);
  assert.match(results(3)[2], /cooldown is 3 seconds/);
  script = [say(`It is so (${web}/z).`), say(`It is so (${web}/z).`)];
  assert.match(await call('local_web', { task: 'Is it?', title: 'Is it' }), /NEVER OPENED THESE ADDRESSES.*\/web\/z.*It opened no page/s);
  assert.match(
    bodies.at(-1).messages.at(-1).content,
    /A first search gave this:.*\/web\/a.*Open the one or two/s,
    'RemAI searches when the model did not'
  );
  assert.ok(!/It is so/.test(bodies.at(-1).messages.at(-1).content));
  console.log('ok - a question for the web is answered from pages it opened, and nothing of the project goes along');

  put('shot.png', require('./fake/picture').png(3000, 1500));
  put('fake.png', 'text');
  bodies.length = 0;
  script = [say('A red square.')];
  r = await call('local_job', { task: 'What is on it?', kind: 'general', title: 'Look', files: ['shot.png', 'other.txt'] });
  assert.match(r, /A red square/);
  const jpeg = Buffer.from(bodies[0].messages.at(-1).images[0], 'base64');
  assert.ok(jpeg[0] === 0xff && jpeg[1] === 0xd8);
  assert.deepEqual([...require('./fake/picture').size(jpeg)], [2048, 1024]);
  assert.match(bodies[0].messages.at(-1).content, /<file path=.*other\.txt/);
  assert.equal(fs.readdirSync(path.join(data, 'pictures')).length, 1);
  assert.match(
    await call('local_job', { task: 'x', kind: 'general', title: 'x', pictures: ['fake.png'] }),
    /^ERROR fake\.png is not really a picture/
  );
  assert.match(
    await call('local_job', { task: 'x', kind: 'general', title: 'x', pictures: ['shot.png'], model: 'mute:1b' }),
    /^ERROR mute:1b cannot see pictures\. These can: tool:1b/
  );
  script = [use('read_file', { path: 'src/sum.js' }), say('In src/sum.js:1.')];
  bodies.length = 0;
  await call('local_search', { task: 'Where does this come from?', title: 'From', pictures: ['shot.png'] });
  assert.equal(bodies.at(-1).messages[1].images.length, 1, 'a search sees it too');
  fs.rmSync(at('shot.png'));
  fs.rmSync(at('fake.png'));
  const kept = fs
    .readdirSync(path.join(data, 'traces'))
    .map(f => fs.readFileSync(path.join(data, 'traces', f), 'utf8'))
    .join('');
  assert.match(kept, /\(a picture, \d+ kB\)/);
  assert.ok(!kept.includes(bodies.at(-1).messages[1].images[0].slice(0, 200)));
  console.log('ok - a job sees pictures, made smaller, and a model that cannot see is not given any');

  assert.match(await work({}), /^ERROR "node test\/sum\.js" is not allowed here yet/);
  const { Projects } = require('../lib/projects'),
    known = new Projects(data),
    id = known.list()[0].id;
  for (const f of ['sum', 'less']) known.setCheck(id, `node test/${f}.js`, 'yes', 'you');
  put('other.txt', 'one\ntwo\nmine\n');
  r = await work(
    { fails_first: true },
    edit('test/sum.js', 'if', 'x'),
    edit('../out.txt', '', 'x'),
    edit('src/sum.js', '1| exports.sum = () => 0;', 'exports.sum = () => 1;'),
    say('I changed it. The numbers come as a and b.'),
    use('run_check'),
    edit('src/sum.js', 'exports.sum = () => 1;', 'exports.sum = (a, b) => a + b;'),
    say('It adds now.')
  );
  assert.match(
    r,
    /^Done\. node test\/sum\.js passed\. It failed before the work\..*-exports\.sum = \(\) => 0;\n\+exports\.sum = \(a, b\) => a \+ b;.*What it says:\nIt adds now\..*2 rounds/s
  );
  assert.match(bodies[1].messages.at(-1).content, /decides whether the check passes/);
  assert.match(bodies[2].messages.at(-1).content, /only ordinary files|outside/i);
  assert.match(bodies[4].messages[1].content, /This is round 2.*src\/sum\.js.*numbers come as a and b.*still fails.*WRONG SUM/s);
  assert.equal(bodies[4].messages.length, 2, 'a fresh memory');
  assert.match(results()[0], /WRONG SUM/);
  assert.equal(text('src/sum.js'), 'exports.sum = (a, b) => a + b;\n');
  assert.equal(text('other.txt'), 'one\ntwo\nmine\n');
  assert.equal(git('log', '--oneline').trim().split('\n').length, 1, 'one goal is not committed');
  assert.deepEqual(copies(), []);
  assert.equal(git('worktree', 'list').trim().split('\n').length, 1);
  assert.match(await work({ fails_first: true }), /^NOT FINISHED\. The check passes already/);
  const { undo } = require('../lib/edits'),
    jobId = /Chat id (\S+)/.exec(r)[1];
  undo(path.join(data, 'undo', jobId + '.json'));
  assert.equal(text('src/sum.js'), 'exports.sum = () => 0;\n');
  back();
  known.setCommands(id, 'wide');
  put(
    'gen.js',
    "const fs = require('fs'); fs.writeFileSync('src/made.js', 'made\\n'); fs.writeFileSync('src/sum.js', 'exports.sum = (a, b) => a + b;\\n'); fs.writeFileSync('test/sum.js', ''); fs.rmSync('other.txt');"
  );
  git('add', 'gen.js');
  git('commit', '-qm', 'gen');
  r = await work(
    {},
    use('run_command', { command: 'git commit -am x' }),
    use('run_command', { command: 'node gen.js' }),
    say('Generated.')
  );
  assert.match(r, /^Done\. node test\/sum\.js passed/);
  assert.match(results()[0], /takes care of git/);
  assert.match(
    results()[1],
    /It worked\..*It changed (src\/made\.js, src\/sum\.js|src\/sum\.js, src\/made\.js).*These changes were taken back: .*other\.txt \(files cannot be deleted here\)/s
  );
  assert.match(results()[1], /test\/sum\.js \(it decides whether the check passes\)/);
  assert.equal(text('src/made.js'), 'made\n');
  assert.equal(text('src/sum.js'), 'exports.sum = (a, b) => a + b;\n');
  assert.equal(text('other.txt'), 'one\ntwo\nthree\n');
  assert.match(text('test/sum.js'), /WRONG/);
  git('checkout', '-q', '--', 'src');
  fs.rmSync(at('src/made.js'));
  known.setCommands(id, 'ask');
  const { Store } = require('../lib/store');
  script = [use('run_command', { command: 'node gen.js' }), edit('src/sum.js', '() => 0', '(a, b) => a + b'), say('Done.')];
  bodies.length = 0;
  r = await call('local_work', { task: 'Make sum right', title: 'Ask', check: 'node test/sum.js', wait: false });
  const asks = numberIn(r);
  let told;
  await until(
    async () => /has to say yes or no/.test((told = await call('follow_job', { job: asks, action: 'look' }))),
    'it asks the user'
  );
  assert.match(told, /wants to run this: node gen\.js/);
  await call('follow_job', { job: asks, action: 'look', say: 'Yes' });
  await nap(700);
  assert.match(await call('follow_job', { job: asks, action: 'look' }), /has to say yes or no/, 'Claude cannot say yes');
  const st = new Store(data);
  st.say(st.list([]).find(x => x.id.startsWith(asks)).id, 'No', 'you');
  await nap(1200);
  await until(async () => /^Done/.test(await call('follow_job', { job: asks })), 'it goes on after the no');
  assert.match(results()[0], /The user said no to this/);
  back();
  script = [use('run_command', { command: 'node gen.js' }), edit('src/sum.js', '() => 0', '(a, b) => a + b'), say('Done.')];
  bodies.length = 0;
  r = await call('local_work', { task: 'Make sum right', title: 'Ask again', check: 'node test/sum.js', wait: false });
  const other = numberIn(r);
  await until(async () => /has to say yes or no/.test(await call('follow_job', { job: other, action: 'look' })), 'it asks again');
  assert.match(
    await call('follow_job', { action: 'wait', say: 'Go on without gen.js' }),
    /^Done/,
    'a correction ends the waiting, and without a number the job that runs is meant'
  );
  assert.match(results()[0], /Nobody said yes to this.*Go on without gen\.js/s);
  assert.match(await call('follow_job', { action: 'wait' }), /^ERROR Say which job\. None is running/);
  assert.match(await call('follow_job', {}), new RegExp(other));
  known.setCommands(id, 'listed');
  back();
  {
    const file = path.join(data, 'settings.json'),
      was = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '{}';
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(was), fullSpeed: false }));
    script = [say('It is there.', { slow: 40 })];
    bodies.length = 0;
    const n = numberIn(await call('local_search', { task: 'Where?', title: 'Beside a game', wait: false })); // it leaves the card alone, and Claude is told why it is slow
    await until(
      async () =>
        /much more slowly than usual, because the user set the speed of models low/.test(
          await call('follow_job', { job: n, action: 'look' })
        ),
      'it says why it is slow'
    );
    assert.equal(bodies[0].options.num_gpu, 0);
    await call('follow_job', { job: n, action: 'stop' });
    fs.writeFileSync(file, was);
  }
  {
    const look = i => (i < 2 ? use('read_file', { path: ['src/sum.js', 'src/less.js'][i] }) : use('search_files', { text: `word${i}` })); // a model that only reads
    r = await work(
      {},
      ...Array.from({ length: 14 }, (_, i) => look(i)),
      say('NOT DONE: I read a lot.'),
      edit('src/sum.js', '() => 0', '(a, b) => a + b'),
      say('Written.')
    );
    assert.match(r, /^Done/);
    assert.equal(bodies[0].options.num_ctx, 32768);
    const all = results(14);
    assert.ok(!/changed nothing/.test(all[12]));
    assert.match(all[13], /You looked 14 times in a row and changed nothing\. Nothing is written yet/);
    assert.match(bodies[15].messages.at(-1).content, /The rounds before only read.*### src\/sum\.js\n1\| exports\.sum = \(\) => 0;/s);
    back();
  }
  console.log('ok - commands run as far as the user lets them, what they change keeps to the limits, and Claude cannot say yes');
  console.log('ok - a goal is worked on in a copy, round after round, until the check passes');

  known.allowEdits(id, false);
  assert.match(await work({}), /^ERROR The user switched off/);
  known.allowEdits(id, true);
  r = await work(
    { check: undefined, may_change: ['src/'], commit: true },
    edit('other.txt', 'one', 'x'),
    edit('src/new.js', '', 'exports.n = 1;'),
    say('Half.\nNOT DONE: the rest'),
    say('Now it is all there.')
  );
  assert.match(r, /^It says it is done\. There was no check.*new\.js \(new\).*Commit \w{7}, not pushed.*2 rounds/s);
  assert.match(git('show', '--name-only', '--format=%s').trim(), /^Sum\n\nsrc\/new\.js$/);
  const good = edit('src/sum.js', 'exports.sum = () => 0;', 'exports.sum = (a, b) => a + b;'),
    plan = [
      { title: 'Add', goal: 'sum adds', check: 'node test/sum.js', fails_first: true },
      { title: 'Take away', goal: 'less takes away', check: 'node test/less.js' },
      { title: 'Third', goal: 'something else', check: 'node test/less.js' }
    ];
  put('other.txt', 'mine\n');
  r = await work(
    { check: undefined, task: 'A calculator', plan, max_rounds: 1 },
    good,
    say('Added.'),
    edit('src/less.js', '() => 7', 'x'),
    edit('src/less.js', 'exports.less = () => 0;', 'exports.less = (a, b) => a - b;'),
    say('Took away.'),
    edit('src/less.js', 'exports.less = (a, b) => a - b;', 'exports.less = 5;'),
    say('Broke it.')
  );
  assert.match(
    r,
    /^NOT FINISHED\. Step 3 of 3, "Third", did not work: It worked 1 round,.*1\. Add: done, commit \w{7}\n2\. Take away: done, commit \w{7}\n3\. Third: did not work.*NOT IN THE PROJECT: src\/less\.js.*2 of 3 steps/s
  );
  assert.deepEqual(git('log', '--format=%s').trim().split('\n'), ['Take away', 'Add', 'Sum', 'gen', 'first']);
  assert.equal(text('src/less.js'), 'exports.less = (a, b) => a - b;\n');
  assert.equal(git('status', '--porcelain').trim(), 'M other.txt');
  assert.match(bodies[2].messages[1].content, /step 2 of 3.*Already done: Add.*A calculator.*less takes away/s);
  assert.match(await call('follow_job', { job: numberIn(r), action: 'apply' }), /less\.js/);
  assert.equal(text('src/less.js'), 'exports.less = 5;\n');
  git('reset', '-q', '--hard', 'HEAD~3');
  {
    const at_ = git('rev-parse', 'HEAD').trim();
    git('reset', '-q', '--hard', git('rev-list', '--max-parents=0', 'HEAD').trim());
    bodies.length = 0; // one step does the work of the next as well
    r = await work(
      { check: undefined, task: 'A calculator', plan: plan.slice(0, 2).map(s => ({ ...s, fails_first: true })), max_rounds: 2 },
      good,
      edit('src/less.js', 'exports.less = () => 0;', 'exports.less = (a, b) => a - b;'),
      say('Both.')
    );
    assert.match(r, /^All 2 steps are done.*2\. Take away: done\. Not worked on, because its check passed already/s);
    assert.match(bodies[0].messages.at(-1).content, /Not for you, because later steps do it: Take away\./);
    git('reset', '-q', '--hard', at_);
  }
  console.log('ok - a plan goes step by step, commits only its own files, and stops where it fails');

  let waiting = work({}, use('read_file', { path: 'src/sum.js' }), say('', { slow: 15 }), good, say('Done.'));
  await until(() => bodies.length === 2, 'it works');
  put('src/sum.js', 'exports.sum = () => 5;\n');
  r = await waiting;
  assert.match(
    r,
    /NOT FINISHED\. The work is finished, but it was not put into the project\. src\/sum\.js was changed by someone else.*NOT IN THE PROJECT.*No file of the project was changed/s
  );
  assert.equal(text('src/sum.js'), 'exports.sum = () => 5;\n');
  assert.match(await call('follow_job', { job: numberIn(r), action: 'apply' }), /^ERROR It still does not fit/);
  back();
  assert.match(await call('follow_job', { job: numberIn(r), action: 'apply' }), /sum\.js/);
  assert.match(text('src/sum.js'), /a \+ b/);
  back();
  put('src/sum.js', '// top\n\n\n\nexports.sum = () => 0;\n');
  git('commit', '-qam', 'room');
  waiting = work({}, use('read_file', { path: 'src/sum.js' }), { ...good, slow: 15 }, say('Done.'));
  await until(() => bodies.length === 2, 'it works');
  put('src/sum.js', '// mine\n\n\n\nexports.sum = () => 0;\n');
  r = await waiting;
  assert.match(r, /^Done\..*Somebody else changed sum\.js meanwhile, in other places\. Both changes are in it, and the check did not run/s);
  assert.match(text('src/sum.js'), /^\/\/ mine\n[^]*a \+ b;\n$/);
  git('reset', '-q', '--hard', 'HEAD~1');
  console.log('ok - work that does not fit waits, and nothing is overwritten');

  r = await work(
    { attempts: 2 },
    edit('src/sum.js', '() => 0', '() => 7'),
    edit('src/sum.js', 'exports.sum = () => 0;', 'exports.sum = () => 7;'),
    say('Seven.'),
    say('Still.'),
    say('Still.'),
    say('Still.'),
    good,
    say('Right now.')
  );
  assert.match(
    r,
    /^Done\..*-exports\.sum = \(\) => 0;\n\+exports\.sum = \(a, b\).*One attempt did not work\. What they changed: .*try1\.txt/s
  );
  assert.match(bodies.at(-1).messages[1].content, /Earlier attempts.*Attempt 1: Round 4: Still/s);
  assert.match(fs.readFileSync(/changed: (\S.*try1\.txt)/.exec(r)[1], 'utf8'), /=> 7/);
  back();
  r = await work(
    { copy: false, attempts: 2 },
    edit('src/sum.js', 'exports.sum = () => 0;', 'exports.sum = () => 7;'),
    say('Seven.'),
    say('Still.'),
    say('Still.'),
    say('Still.'),
    good,
    say('Right now.')
  );
  assert.match(r, /^Done\..*-exports\.sum = \(\) => 0;\n\+exports\.sum = \(a, b\)/s);
  undo(path.join(data, 'undo', /Chat id (\S+)/.exec(r)[1] + '.json'));
  assert.equal(text('src/sum.js'), 'exports.sum = () => 0;\n');
  console.log('ok - when nothing gets better it starts again from the files as they were');

  r = await work({}, use('ask_question', { question: 'With or without tax?', options: ['With', 'Without'] }), good, say('Without tax.'));
  assert.match(r, /waits for an answer\. It asks:\nWith or without tax\?\n- With\n- Without/);
  const n = numberIn(r);
  assert.match(await call('follow_job', { job: n }), /With or without tax/);
  r = await call('follow_job', { job: n, say: 'Without', action: 'wait', show: 'changes' });
  assert.match(r, /^Done\..*You answered: Without/s);
  assert.match(results()[0], /The answer: Without/);
  assert.ok(!bodies.at(-1).tools.some(t => t.function.name === 'ask_question'), 'only one question');
  back();
  r = await work({ wait: false }, use('ask_question', { question: 'Tax?' }), good, say('I chose none.'));
  r = numberIn(r);
  await until(async () => /^Done.*Nobody answered in time/s.test(await call('follow_job', { job: r })), 'it goes on alone', 45000);
  assert.match(results()[0], /Nobody answered/);
  back();
  console.log('ok - a job asks one question, and goes on without an answer when nobody is there');

  r = numberIn(await work({ wait: false }, say('', { slow: 20 }), use('read_file', { path: 'src/sum.js' }), good, say('Done.')));
  await until(() => bodies.length === 1, 'it works');
  script[0] = use('read_file', { path: 'src/sum.js' });
  assert.match(await call('follow_job', { job: r, say: 'Use plain functions.' }), /reads this before/);
  assert.match(await call('follow_job', { job: r, action: 'wait' }), /^Done/);
  assert.ok(bodies.some(b => b.messages.some(m => /Use plain functions/.test(m.content))));
  back();
  script = [say('', { slow: 40 }), say('short')];
  bodies.length = 0;
  r = numberIn(await call('local_job', { task: 'Describe it', kind: 'general', title: 'Describe', wait: false }));
  await until(() => bodies.length === 1, 'it writes');
  await call('follow_job', { job: r, say: 'In one word.' });
  assert.match(await call('follow_job', { job: r, action: 'wait' }), /short.*got your corrections/s);
  assert.match(bodies[1].messages.at(-1).content, /Describe it.*In one word/s);
  assert.match(await call('follow_job', { job: r, say: 'More' }), /^ERROR That job is over/);
  console.log('ok - a running job hears a correction');

  r = numberIn(
    await work(
      { wait: false },
      edit('src/sum.js', 'exports.sum = () => 0;', 'exports.sum = () => 7;'),
      say('Seven.'),
      say('', { slow: 60 }),
      edit('src/sum.js', 'exports.sum = () => 7;', 'exports.sum = (a, b) => a + b;'),
      say('Right.')
    )
  );
  await until(() => bodies.length === 3, 'the second round');
  const pid = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'worker.js.*${r}.*--own' }).ProcessId`
  ])
    .toString()
    .trim();
  execFileSync('taskkill', ['/pid', pid, '/F']);
  r = await call('follow_job', { job: r, action: 'wait', show: 'changes' });
  assert.match(r, /^Done\..*-exports\.sum = \(\) => 0;\n\+exports\.sum = \(a, b\)/s);
  assert.match(bodies[3].messages[1].content, /with changes in src\/sum\.js.*Round 1: Seven/s);
  assert.deepEqual(copies(), []);
  back();
  r = numberIn(await work({ wait: false }, good, say('', { slow: 60 })));
  await until(() => bodies.length === 2, 'it works');
  assert.match(await call('follow_job', { job: r, action: 'stop' }), /stopped/);
  assert.match(await call('follow_job', { job: r }), /^The user stopped the job/);
  assert.equal(text('src/sum.js'), 'exports.sum = () => 0;\n');
  assert.deepEqual(copies(), []);
  console.log('ok - it goes on where it was after being cut off, and leaves nothing behind when stopped\nall passed');
  await client.close();
  await nap(300);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
});
process.on('unhandledRejection', e => {
  console.error('FAILED', e);
  try {
    console.error('Jobs that ended early:', fs.readFileSync(path.join(data, 'log.txt'), 'utf8'));
  } catch {
    /* none did */
  }
  process.exit(1);
});
