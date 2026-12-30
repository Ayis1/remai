// What makes handing work over cheap for Claude: how much comes back, fixed
// forms, joined parts, reviews with proof, git changes, the cost, going on from
// an earlier job, several jobs at once, and how good it all was. A stand-in
// model, no window. Usage: node tests/handover.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const nap = ms => new Promise(r => setTimeout(r, ms)),
  bodies = [];
let answer = () => 'fine';
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags')
    return json({ models: ['tool:1b', 'code:2b'].map((name, i) => ({ name, size: (i + 1) * 1e9, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [{ name: 'code:2b' }] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body);
  bodies.push(b);
  const text = answer(b.messages.at(-1).content, b);
  if (/SLOW/.test(b.messages.at(-1).content)) await nap(1200);
  res.write(JSON.stringify({ message: { role: 'assistant', content: text }, logprobs: [{ token: 'x', logprob: 0 }], done: false }) + '\n');
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 3000,
      eval_count: 100,
      eval_duration: 1e9
    }) + '\n'
  );
});
const block = (file, old, now) => `FILE: ${file}\n<<<<<<< OLD\n${old}\n=======\n${now}\n>>>>>>> NEW\n`;

server.listen(0, '127.0.0.1', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    data = path.join(dir, 'data'),
    at = f => path.join(home, f);
  const put = (f, t) => {
      fs.mkdirSync(path.dirname(at(f)), { recursive: true });
      fs.writeFileSync(at(f), t);
    },
    git = (...a) => execFileSync('git', a, { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const base = Array.from({ length: 60 }, (_, i) => `const v${i + 1} = ${i + 1};`).join('\n') + '\n';
  put('src/a.js', base);
  put('src/b.js', 'exports.div = (a, b) => a / b;\n');
  put('ok.js', 'process.exit(require("./src/b").div(1, 0) === 0 ? 0 : 1);\n');
  put('package-lock.json', '{}\n');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'shared.json'), JSON.stringify({ folders: [home] }));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ model: 'tool:1b', codeModel: 'code:2b' }));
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
    CLAUDE_CODE_SESSION_ID: ''
  };
  const client = new Client({ name: 'claude-code', version: '1' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'bridge', 'server.js')], env })
  );
  const call = async (tool, args) => {
    const r = await client.callTool({ name: tool, arguments: args }, { timeout: 60000 });
    return (r.isError ? 'ERROR ' : '') + r.content[0].text;
  };
  const job = (how, more = {}) => {
    answer = how;
    bodies.length = 0;
    return call('local_job', { task: 'Do it', kind: 'general', title: 'It', ...more });
  };
  const number = t => /Chat id (\w{8})/.exec(t)[1],
    asked = i => bodies.at(i).messages.at(-1).content,
    jobOf = id => {
      const f = fs.readdirSync(path.join(data, 'conversations')).find(f => f.startsWith(id) && f.endsWith('.json'));
      return JSON.parse(fs.readFileSync(path.join(data, 'conversations', f), 'utf8')).job;
    };
  const { Projects } = require('../lib/projects'),
    known = new Projects(data),
    p = known.add(home);
  known.setCheck(p.id, 'node ok.js', 'yes', 'you');
  let r;

  // How much comes back.
  const LONG = Array.from({ length: 3000 }, (_, i) => `word${i}`).join(' ');
  r = await job(() => LONG);
  assert.ok(r.includes('word100 ') && !r.includes('word2900 '));
  assert.match(r, /The rest: follow_job with job \w{8}, show changes and from 12000/);
  const long = number(r);
  assert.match(await call('follow_job', { job: long, show: 'changes', from: 12000 }), /word2000 /);
  r = await job(() => LONG, { show: 'result' });
  assert.ok(!r.includes('word1 ') && r.length < 700, r);
  assert.match(await call('follow_job', { job: number(r), show: 'summary' }), /word1 .*\[\.\.\.\].*The rest: follow_job/s);
  const edit = (more = {}) => {
    answer = () => block('src/b.js', 'exports.div = (a, b) => a / b;', 'exports.div = (a, b) => (b ? a / b : 0);');
    bodies.length = 0;
    git('checkout', '-q', '--', '.');
    return call('local_edit', { task: 'Dividing by zero gives zero', title: 'No zero', files: ['src/b.js'], ...more });
  };
  r = await edit({ check: 'node ok.js' });
  assert.match(r, /The check passed.*b\.js {2}\+1 -1, at line 1\n\nEvery line: follow_job.*It failed before/s);
  assert.ok(!r.includes('+exports'));
  assert.match(await call('follow_job', { job: number(r), show: 'changes' }), /\+exports\.div/);
  assert.match(await edit(), /Not checked\..*\+exports\.div/s);
  console.log('ok - Claude chooses how much comes back, and gets the rest when it asks');

  // A fixed form.
  const form = { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } }, required: ['names'] };
  let tries = 0;
  r = await job(() => (++tries === 1 ? 'Sure! {"names": "a"}' : '```json\n{"names": ["a", "b"]}\n```'), { form });
  assert.match(r, /\n\n\{"names":\["a","b"\]\}\n\n/);
  assert.deepEqual(bodies[0].format, form);
  assert.match(asked(1), /could not be used\. names has to be array/);
  assert.match(await job(() => 'no', { form }), /^ERROR The model did not keep to the form, twice/);
  assert.match(await job(() => 'x', { form: { type: 'object' } }), /^ERROR The form has to be of type object with properties/);
  // Files that do not fit together become one answer.
  for (const n of [1, 2, 3]) put(`big/${n}.txt`, `file ${n}\n` + 'line of text here\n'.repeat(1500));
  r = await job(t => (/Make one answer/.test(t) ? 'All of it.' : `part ${/file (\d)/.exec(t)[1]}`), { files: ['big/*.txt'] });
  assert.match(r, /\n\nAll of it\.\n\nJoined from 3 parts/);
  assert.match(asked(-1), /## .*1\.txt.*\npart 1\n\n## .*2\.txt.*\npart 2/s);
  assert.match(await call('shared_chats', { id: /Chat id (\S+)/.exec(r)[1] }), /part 1.*part 3.*## All parts joined\nAll of it/s);
  r = await job(t => `part ${/file (\d)/.exec(t)[1]}`, { files: ['big/*.txt'], join: false });
  assert.match(r, /part 1.*part 3/s);
  assert.equal(bodies.length, 3);
  assert.equal((await job(t => `part ${/file (\d)/.exec(t)[1]}`, { files: ['big/*.txt'], each: true })).match(/## /g).length, 3);
  r = await job(t => JSON.stringify({ names: ['all', /file (\d)/.exec(t)[1]] }), { files: ['big/*.txt'], form });
  assert.match(r, /\{"names":\["all","1","2","3"\]\}/);
  assert.equal(bodies.length, 3, 'lists are put together without the model');
  r = await job(t => (/Make one answer/.test(t) ? '' : 'p'), { files: ['big/*.txt'] });
  assert.match(r, /could not be joined/);
  assert.equal(r.match(/\np\n/g).length, 3);
  fs.rmSync(at('big'), { recursive: true });
  git('checkout', '-q', '--', '.');
  // What every part needs stands first. Files that are a little too long get more memory instead of being split.
  put('note.md', 'the note\n');
  for (const n of [1, 2]) put(`big/${n}.txt`, `file ${n}\n` + 'line of text here\n'.repeat(4000));
  r = await job(t => (/Make one/.test(t) ? 'x' : 'p'), { files: ['big/*.txt'], look_at: ['note.md'] });
  assert.ok(bodies.length, r);
  assert.ok(bodies.slice(0, 2).every(b => /^<file path="[^"]*note\.md \(only to read/.test(b.messages.at(-1).content)));
  assert.equal(bodies[0].options.num_ctx, 16384);
  assert.ok(!bodies[0].logprobs && bodies[0].keep_alive === '60s');
  put('big/2.txt', 'small\n'.repeat(100));
  await job(() => 'x', { files: ['big/1.txt'], memory: 65536 });
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].options.num_ctx, 65536);
  put('big/1.txt', 'line of text here\n'.repeat(3000));
  r = await job(() => 'x', { files: ['big/1.txt'] });
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].options.num_ctx, 32768);
  assert.equal(jobOf(number(r)).memory.context, 32768);
  fs.rmSync(at('big'), { recursive: true });
  fs.rmSync(at('note.md'));
  console.log('ok - answers keep to a form, and the parts of a long job become one');

  // A change in git.
  git('checkout', '-q', '-b', 'speed');
  put('src/a.js', base.replace('v30 = 30', 'v30 = 31'));
  put('package-lock.json', '{"a":1}\n');
  git('commit', '-qam', 'Thirty one');
  git('checkout', '-q', 'main');
  r = await job(() => 'seen', { git: 'speed' });
  const shown = asked(0);
  assert.match(shown, /src\/a\.js">/);
  assert.match(shown, / {6}- const v30 = 30;\n {3}30 \+ const v30 = 31;\n {3}31 {3}const v31 = 31;/);
  assert.ok(!/v10 /.test(shown) && !/"a":1/.test(shown));
  assert.match(r, /Not read: package-lock\.json was left out/);
  assert.match(jobOf(number(r)).git, /branch speed, since it left main/);
  assert.match(await job(() => 'x', { git: 'nope' }), /^ERROR Git knows no commit or branch called nope/);
  assert.match(await job(() => 'x', { git: '--output=x' }), /^ERROR Git knows no/);
  assert.match(await job(() => 'x', { git: 'uncommitted' }), /^ERROR There is nothing to read/);
  await job(() => 'x', { git: 'HEAD' });
  assert.match(asked(0), /v1 = 1;.*\(new file\)/s, 'the first commit');
  put('.env.local', 'KEY=hush');
  put('src/new.js', 'let fresh = 1;\n');
  await job(() => 'x', { git: 'uncommitted' });
  assert.match(asked(0), /new\.js \(new file\)">\n {4}1 \+ let fresh/);
  assert.ok(!/hush/.test(JSON.stringify(bodies)));
  console.log('ok - reads a git change with its lines, and nothing secret in it');

  // A review with proof.
  put('src/new.js', 'function first(list) {\n  return list[0].name;\n}\nfunction safe(x) {\n  if (!x) return 0;\n  return x.n;\n}\n');
  fs.rmSync(at('.env.local'));
  const finding = (line, quote, problem, weight = 'high') => ({ file: 'src/new.js', line, quote, problem, proof: 'first([])', weight }),
    all = {
      findings: [
        finding(9, 'return list[0].name;', 'It breaks on an empty list.'),
        finding(6, '    6 +   return x.n;', 'It breaks when x is missing.'),
        finding(3, 'return list[7];', 'Made up.'),
        finding(2, 'return list[0].name;', 'It breaks on empty lists.', 'low')
      ]
    };
  answer = t =>
    /Try to show that they are wrong/.test(t)
      ? JSON.stringify(
          /x is missing/.test(t) ? { reason: 'Line 5 returns first.', verdict: 'wrong' } : { reason: 'No check.', verdict: 'real' }
        )
      : JSON.stringify(all);
  bodies.length = 0;
  r = await call('ready_job', { what: 'review', note: 'Mind the lists.' });
  assert.match(r, /Each finding was looked at twice\.\n\n1\. src\/new\.js:2 \(high\)\n.*empty list.*Line: return list\[0\]\.name;/s);
  assert.ok(!/^2\. /m.test(r));
  assert.match(r, /Dropped: 1 did not hold.*src\/new\.js:6 It breaks when x is missing.*1 quoted a line that is not there/s);
  assert.equal(bodies.length, 3, 'the same finding is looked at once');
  assert.match(asked(0), /Mind the lists/);
  assert.match(asked(1), / {4}2\| {3}return list\[0\]\.name;/);
  assert.equal(bodies[1].messages.filter(m => m.role === 'user').length, 1, 'without what the first look thought');
  const reviewed = number(r);
  put('src/long.js', Array.from({ length: 30 }, (_, i) => `function f${i}(x) {\n  const y = x + ${i};\n  return y;\n}\n`).join('\n'));
  bodies.length = 0; // a long file is judged in turns, and seen whole each time
  await job(() => '{"findings":[]}', { files: ['src/long.js'], proof: true });
  assert.equal(bodies.length, 2);
  assert.match(asked(0), /judge only lines 1 to [67]\d of long\.js/);
  assert.match(asked(1), /to 1[45]\d of long\.js/);
  assert.ok(bodies.every((_, i) => /return y/.test(asked(i)) && /f29/.test(asked(i))));
  fs.rmSync(at('src/long.js'));
  assert.match(await job(() => '{"findings":[]}', { files: ['src/b.js'], proof: true }), /Nothing was found that holds/);
  assert.match(await job(() => 'x', { proof: true }), /^ERROR A review with proof needs files/);
  console.log('ok - a finding has to quote a line that is there, and survive a second look');

  // Ready-made jobs, also as commands.
  answer = () => 'Add safe';
  bodies.length = 0;
  git('add', 'src/new.js');
  put('src/b.js', 'exports.other = 1;\n');
  await call('ready_job', { what: 'commit_message' });
  assert.match(asked(0), /function safe.*72 characters/s);
  assert.ok(!/exports\.other/.test(asked(0)), 'only what is staged');
  git('checkout', '-q', '--', 'src/b.js');
  await call('ready_job', { what: 'changelog', git: 'main..speed' });
  assert.match(asked(-1), /== \w{7} \d{4}-\d\d-\d\d Thirty one.*New, Changed and Fixed/s);
  assert.match(await call('ready_job', { what: 'changelog' }), /^ERROR A changelog needs git/);
  answer = () => 'FILE: test/b.test.js\n<<<<<<< OLD\n=======\nrequire("assert").equal(require("../src/b").div(4, 2), 2);\n>>>>>>> NEW\n';
  r = await call('ready_job', { what: 'tests', files: ['src/b.js'], test_file: 'test/b.test.js' });
  assert.match(r, /\+require\("assert"\)/);
  assert.ok(fs.existsSync(at('test/b.test.js')));
  const { prompts } = await client.listPrompts();
  assert.deepEqual(
    prompts.map(x => x.name),
    ['commit_message', 'review', 'changelog', 'log_summary', 'tests', 'comments']
  );
  assert.match(
    (await client.getPrompt({ name: 'review', arguments: { about: 'the last commit' } })).messages[0].content.text,
    /what: review\. The user says: the last commit/
  );
  await client.getPrompt({ name: 'review' });
  console.log('ok - ready-made jobs, for Claude and as commands');

  // The cost, going on, and several at once.
  bodies.length = 0;
  r = await call('local_job', { task: 'Read', kind: 'general', title: 'Read', files: ['src/a.js'], only_cost: true });
  assert.match(r, /^Not started\. It reads about \d+ tokens with tool:1b, about \d+ s\. Nothing is waiting before it\.$/);
  assert.equal(bodies.length, 0);
  assert.match(await call('local_search', { task: 'x', title: 'x', only_cost: true }), /looks around by itself.*nobody knows how long/);
  r = await job(() => 'Apples are red.', { files: ['src/b.js'], thread: 'Fruit', task: 'Which colour?' });
  const first = number(r);
  r = await job(() => 'Pears too.', { continues: first, task: 'And pears?' });
  assert.match(
    asked(0),
    /src.b\.js.*You were asked this before:\nWhich colour\?.*You answered:\nApples are red\..*Now this:\nAnd pears\?/s
  );
  assert.deepEqual([jobOf(number(r)).thread, jobOf(number(r)).after.id.slice(0, 8)], ['Fruit', first]);
  assert.match(await job(() => 'x', { continues: '00000000' }), /^ERROR There is no job/);
  answer = t => 'answer to ' + /ask(\d)/.exec(t)[1];
  bodies.length = 0;
  const one = (n, kind) => ({ tool: 'local_job', task: `ask${n}`, title: `Job ${n}`, kind });
  r = await call('local_jobs', {
    thread: 'Many',
    jobs: [
      one(1, 'general'),
      one(2, 'code'),
      { tool: 'local_edit', title: 'Bad', task: 'x', files: ['nope.js'] },
      one(3, 'general'),
      one(4, 'code')
    ]
  });
  assert.deepEqual(
    bodies.map(b => b.model),
    ['code:2b', 'code:2b', 'tool:1b', 'tool:1b'],
    'the model that is loaded comes first'
  );
  assert.match(r, /# Job 2\n.*answer to 2.*# Job 4\n.*# Job 1\n.*# Job 3\n.*NOT STARTED, Bad: nope\.js was not found/s);
  r = await call('local_jobs', { wait: false, jobs: [{ ...one(5, 'general'), task: 'SLOW ask5' }, one(6, 'general')] });
  assert.match(r, /^\w{8} {2}Job 5\n\w{8} {2}Job 6\nLook after/);
  assert.match(await call('local_job', { task: 'x', kind: 'general', title: 'x', only_cost: true }), /Before it are 2 jobs, about \d+ s/);
  await call('follow_job', { job: /(\w{8}) {2}Job 6/.exec(r)[1], action: 'wait' });
  console.log('ok - the cost is told first, a job goes on from another, and many are sorted by model');

  // What Claude did with a result comes along with its next job, so it costs no call of its own.
  r = await job(() => 'first');
  const rated = number(r);
  assert.match(r, /With your next job, pass before: used, corrected or thrown_away/);
  r = await job(() => 'second', { before: 'corrected', before_why: 'It skipped a file.' });
  assert.deepEqual([jobOf(rated).verdict.how, jobOf(rated).verdict.why], ['corrected', 'It skipped a file.']);
  assert.ok(!jobOf(number(r)).verdict, 'the new job is not the one that was meant');
  console.log('ok - how a job went is said together with the next one');

  // How good it was, what it saved, and what keeps coming back.
  const { tokensSaved: saved } = require('../lib/savings');
  r = await job(() => 'short', { files: ['src/a.js'] });
  let id = number(r),
    j = jobOf(id);
  assert.equal(j.given, base.length);
  assert.equal(j.claude.got, r.length);
  assert.ok(j.claude.sent > 50);
  assert.equal(saved(j), Math.round((base.length - j.claude.sent - r.length) / 3.5));
  await call('follow_job', { job: id });
  assert.equal(jobOf(id).claude.got, r.length * 2, 'reading it again costs again');
  assert.equal(await call('follow_job', { job: id, went: 'used' }), 'Noted.');
  assert.match(await call('follow_job', { job: id, went: 'corrected' }), /^ERROR Say why/);
  const before = saved(jobOf(id));
  await call('follow_job', { job: id, went: 'thrown_away', why: 'It made up the numbers.' });
  assert.equal(before - saved(jobOf(id)), Math.round(base.length / 3.5));
  assert.equal(saved({ given: 5 }), null);
  const whys = [
    'Balance numbers were written into the code.',
    'It put balance numbers in code instead of the data file.',
    'Again numbers for balance inside the code.'
  ];
  for (const [i, why] of whys.entries()) {
    r = await call('follow_job', { job: number(await job(() => 'x')), went: 'corrected', why });
    if (i < 2) assert.equal(r, 'Noted.');
  }
  assert.match(r, /KEEPS COMING BACK:\n- 3 times, such as: "Again.*project_rules and from_corrections/s);
  assert.match(
    await call('project_rules', {
      add_rules: ['Balance numbers belong in the data files.'],
      from_corrections: true,
      why: 'Corrected three times'
    }),
    /Written\./
  );
  assert.equal(
    await call('follow_job', { job: reviewed, went: 'corrected', why: 'Balance numbers in the code.' }),
    'Noted.',
    'it was dealt with'
  );
  console.log('ok - Claude says how it went, savings are honest, and corrections become a rule\nall passed');
  await client.close();
  await nap(300);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
});
process.on('unhandledRejection', e => {
  console.error('FAILED', e);
  process.exit(1);
});
