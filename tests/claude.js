// Claude first: work started in RemAI is done by the user's own Claude Code up to a
// part of their limit, and by a local model after that. With stand-ins for both, no
// window. Usage: node tests/claude.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeJson } = require('../lib/files');
const assert = require('assert');

let script = [],
  bodies = [],
  thinks = false;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools', ...(thinks ? ['thinking'] : [])], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  bodies.push(JSON.parse(body));
  const now = script.shift() || { say: 'nothing left' };
  if (now.full) {
    res.statusCode = 500;
    return json({ error: 'llama-server process has terminated: CUDA error: shared object initialization failed' });
  }
  res.write(
    JSON.stringify({
      message: {
        role: 'assistant',
        content: now.say || '',
        ...(now.use ? { tool_calls: [{ function: { name: now.use[0], arguments: now.use[1] } }] } : {})
      },
      done: false
    }) + '\n'
  );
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
server.listen(0, '127.0.0.1', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    data = path.join(dir, 'data'),
    at = f => path.join(home, f),
    write = writeJson; // whole at once, because it is read at any time
  fs.writeFileSync(path.join(dir, 'card.json'), '{"load":3,"used":0.1}');
  fs.mkdirSync(path.join(home, 'test'), { recursive: true });
  fs.mkdirSync(data);
  const fresh = () => {
    fs.writeFileSync(at('sum.js'), 'exports.sum = 0;\n');
  };
  fresh();
  fs.writeFileSync(at('test/sum.js'), "if (require('../sum').sum !== 3) { console.log('WRONG SUM'); process.exit(3); }\n");
  write(path.join(data, 'shared.json'), { folders: [home] });
  write(path.join(data, 'settings.json'), { model: 'tool:1b' });
  const setup = claude =>
    write(path.join(data, 'projects.json'), [
      { id: 'p1', name: 'game', folder: home, edit: true, claude, checks: [{ command: 'node test/sum.js', state: 'yes', by: 'you' }] }
    ]);
  Object.assign(process.env, {
    REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`,
    REMAI_DATA: data,
    REMAI_CLAUDE_HOME: dir,
    REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"`,
    REMAI_ANSWER: '3000',
    REMAI_LOOK: '200',
    REMAI_CARD: path.join(dir, 'card.json'),
    ANTHROPIC_API_KEY: 'sk-test',
    CLAUDE_CODE_SESSION_ID: 'x'
  });
  const { Jobs } = require('../bridge/jobs'),
    { Claude } = require('../lib/claude'),
    claude = new Claude(data);
  const seen = () => {
    try {
      return fs.readFileSync(path.join(dir, 'claude-seen.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    } catch {
      return [];
    }
  };
  const begin = (plan, local = [], more = {}) => {
    fresh();
    bodies = [];
    script = local;
    write(path.join(dir, 'claude-script.json'), plan);
    fs.rmSync(path.join(dir, 'claude-seen.jsonl'), { force: true });
    const jobs = new Jobs(data, { folder: home });
    return jobs
      .submit({ tools: 'work', kind: 'code', title: 'Sum', task: 'Make the sum 3', check: 'node test/sum.js', mine: true, ...more })
      .then(id => ({
        id,
        jobs,
        end: () => jobs.wait(id, { patience: 40000 }),
        chat: () => JSON.parse(fs.readFileSync(jobs.chatFile(id), 'utf8'))
      }));
  };
  const edit = (old, now, p = 'sum.js') => ['edit_file', { path: p, old, new: now }],
    right = edit('exports.sum = 0;', 'exports.sum = 3;');

  setup({ on: true });
  let j = await begin([
      {
        use: [
          ['read_file', { path: 'sum.js' }],
          edit('x', 'y', '../data/settings.json'),
          edit('WRONG', 'OK', 'test/sum.js'),
          right,
          ['run_check', {}],
          ['zebra', {}]
        ],
        say: 'The sum is 3.',
        five: 0.26,
        week: 0.43
      }
    ]),
    r = await j.end();
  assert.equal(r.problem, '');
  assert.equal(fs.readFileSync(at('sum.js'), 'utf8'), 'exports.sum = 3;\n');
  assert.equal(bodies.length, 0, 'no local model was asked');
  const [s] = seen();
  assert.equal(s.stranger, 403);
  assert.deepEqual(s.tools.slice(0, 5), ['find_files', 'search_files', 'read_file', 'edit_file', 'run_check']);
  assert.match(s.task, /The goal:\nMake the sum 3/);
  assert.match(s.system, /A map of the project/);
  assert.match(s.results[1][0], /did not work/);
  assert.match(s.results[2][0], /did not work/);
  assert.match(s.results[4][0], /passed|exit code 0|OK/i);
  assert.match(s.results[5][0], /no such tool/);
  assert.ok(!s.env.some(k => /ANTHROPIC|CLAUDE_CODE_SESSION/.test(k)), 'no key goes along');
  assert.equal(s.args[s.args.indexOf('--tools') + 1], '');
  assert.equal(s.args[s.args.indexOf('--setting-sources') + 1], '');
  assert.ok(!s.args.includes('--model'));
  assert.equal(fs.readdirSync(path.join(data, 'claude')).length, 0, 'nothing is left behind');
  let c = j.chat();
  assert.equal(c.job.byClaude.rounds, 1);
  assert.equal(c.messages.at(-1).model, 'Claude');
  assert.equal(c.messages.at(-1).content, 'The sum is 3.');
  assert.deepEqual(
    claude.state().windows.map(w => [w.name, w.used]),
    [
      ['5-hour', 26],
      ['weekly', 43]
    ]
  );
  assert.equal(c.job.changes.length, 1);
  console.log('ok - Claude does the work with the tools of the job and nothing else');

  j = await begin(
    [{ use: [edit('exports.sum = 0;', 'exports.sum = 2;')], five: 0.93, late: true }],
    [{ use: edit('exports.sum = 2;', 'exports.sum = 3;') }, { say: 'Done.' }]
  );
  r = await j.end();
  assert.equal(r.problem, '');
  assert.equal(seen().length, 1);
  assert.ok(bodies.length >= 2);
  assert.match(bodies[0].messages.at(-1).content, /round 2.*with changes in sum\.js/s, 'it goes on in the same files');
  c = j.chat();
  assert.match(c.job.byClaude.why, /^93% of the 5-hour limit of Claude is used$/);
  assert.ok(c.job.byClaude.until > Date.now());
  j = await begin([{ say: 'x' }], [{ use: right }, { say: 'Done.' }]);
  r = await j.end();
  assert.equal(r.problem, '');
  assert.equal(seen().length, 0, 'it is not asked while the limit is reached');
  assert.equal(claude.free(95).ok, true);
  assert.equal(claude.free(90, Date.now() + 2 * 3600000).ok, true, 'a new window is empty');
  console.log('ok - near the limit a local model goes on in the same files, until the limit starts anew');

  fs.rmSync(claude.file);
  j = await begin([{ five: 0.2, over: true, late: true, use: [] }], [{ use: right }, { say: 'Done.' }]);
  r = await j.end();
  assert.equal(r.problem, '');
  assert.match(j.chat().job.byClaude.why, /paid extra usage/);
  assert.match(claude.free().why, /paid extra/);
  fs.rmSync(claude.file);
  j = await begin([{ fail: 'Not logged in' }], [{ use: right }, { say: 'Done.' }]);
  r = await j.end();
  assert.equal(r.problem, '');
  assert.match(j.chat().job.byClaude.why, /Not logged in/);
  assert.ok(claude.state().bad);
  write(path.join(dir, 'auth.json'), { loggedIn: false });
  await assert.rejects(claude.check(), /not signed in/);
  write(path.join(dir, 'auth.json'), { loggedIn: true, authMethod: 'api_key' });
  await assert.rejects(claude.check(), /billed by use/);
  fs.rmSync(path.join(dir, 'auth.json'));
  await claude.check();
  assert.equal(claude.state().bad, null);
  console.log('ok - it never spends extra money, and what goes wrong with Claude only means a local model');

  for (const [set, more] of [
    [{ on: false }, {}],
    [{ on: true }, { mine: false }]
  ]) {
    setup(set);
    j = await begin([{ say: 'x' }], [{ use: right }, { say: 'Done.' }], more);
    r = await j.end();
    assert.equal(r.problem, '');
    assert.equal(seen().length, 0);
    assert.equal(j.chat().job.byClaude, undefined);
  }
  setup({ on: true, model: 'haiku', limit: 50 });
  j = await begin([{ wait: 20000, say: 'late', five: 0.1 }]);
  for (let i = 0; i < 100 && !seen().length; i++) await new Promise(k => setTimeout(k, 100));
  assert.equal(seen()[0].args.at(-1), 'haiku');
  const from = Date.now();
  await j.jobs.stop(j.id);
  assert.ok(Date.now() - from < 8000);
  assert.equal(j.chat().job.state, 'stopped');
  assert.equal(fs.readFileSync(at('sum.js'), 'utf8'), 'exports.sum = 0;\n');
  console.log('ok - only for work the user started, when it is switched on, and it can be stopped');

  // Claude hands out work: it picks a task, a local model does it, and Claude says when it is done.
  const { FROM, Times } = require('../lib/times'),
    hand = { ...FROM, title: 'Work from Claude', check: undefined },
    give = ['give_work', { title: 'Mend the sum', goal: 'exports.sum has to be 3', check: 'node test/sum.js' }],
    back = missing => ({
      use: [
        ['read_file', { path: 'sum.js' }],
        ['send_back', { missing }]
      ],
      say: 'ok'
    }),
    yes = { use: [['accept_work', { why: 'The sum is right.' }]], say: 'ok' };
  setup({ on: false });
  const note = 'exports.sum = 3; // three';
  j = await begin(
    [
      { use: [['read_file', { path: 'sum.js' }], ['edit_file', { path: 'sum.js', old: 'x', new: 'y' }], give], say: 'ok' },
      back('Say in a comment what it is.'),
      yes
    ],
    [{ use: right }, { say: 'Done.' }, { use: edit('exports.sum = 3;', note) }, { say: 'Done again.' }],
    { ...hand, note: 'Numbers first' }
  );
  r = await j.end();
  assert.equal(r.problem, '');
  {
    const all = seen(),
      c = j.chat();
    assert.equal(all.length, 3);
    assert.match(all[0].task, /Is there something to do in the project game\?[^]*Numbers first/);
    assert.ok(!all[0].tools.includes('edit_file'), 'it can only read');
    assert.match(all[0].results[1][0], /no such tool/);
    assert.match(all[1].task, /The task you gave:\nexports\.sum has to be 3[^]*\+exports\.sum = 3;[^]*node test\/sum\.js passed/);
    assert.match(all[1].results[0][0], /exports\.sum = 3/, 'it reads the copy with the work in it');
    assert.match(all[2].task, /You sent it back before:\n- Say in a comment/);
    assert.match(bodies[0].messages.at(-1).content, /The goal:\nexports\.sum has to be 3/);
    assert.match(bodies[2].messages.findLast(m => m.role === 'user').content, /sent it back[^]*Say in a comment what it is/);
    assert.equal(fs.readFileSync(at('sum.js'), 'utf8'), note + '\n');
    assert.equal(c.title, 'Mend the sum');
    assert.deepEqual(
      [c.job.state, c.job.boss, c.job.verdict.how, c.job.verdict.why],
      ['done', { gave: true, back: 1 }, 'used', 'The sum is right.']
    );
  }
  j = await begin(
    [{ use: [give], say: 'ok' }, ...[1, 2, 3, 4].map(n => back(`Not good, ${n}`))],
    [1, 2, 3, 4].flatMap(n => [
      { use: edit(n === 1 ? 'exports.sum = 0;' : `exports.sum = 3; // ${n - 1}`, `exports.sum = 3; // ${n}`) },
      { say: 'Done.' }
    ]),
    hand
  );
  r = await j.end();
  assert.match(r.problem, /sent it back 4 times.*Not good, 4/);
  assert.equal(fs.readFileSync(at('sum.js'), 'utf8'), 'exports.sum = 0;\n', 'what Claude did not take does not reach the project');
  assert.ok(r.waits, 'the user can still have it');
  console.log('ok - Claude hands out work, sends it back, and says when it is done');

  j = await begin([{ use: [['nothing_to_do', { why: 'All of it is done.' }]], say: 'ok' }], [], hand);
  r = await j.end();
  assert.equal(r.problem, '');
  assert.equal(r.said, 'Claude has nothing to do here now. All of it is done.');
  assert.equal(bodies.length, 0);
  assert.match(seen()[0].task, /Handed out here before[^]*- Mend the sum: Claude sent it back/);
  {
    const times = new Times(data, { system: { put: async () => {}, drop: async () => {} } }),
      list = [{ id: 'p1', folder: home }],
      t = await times.save({ what: 'claude', project: 'p1', at: '08:00', days: [1], every: 60 }, list);
    assert.equal(t.title, 'Work from Claude');
    const at = async plan => {
      write(path.join(dir, 'claude-script.json'), plan);
      const id = await times.run(t.id, list, folder => new Jobs(data, { folder }));
      for (let i = 0; i < 200 && times.get(t.id).last.job; i++) await new Promise(k => setTimeout(k, 100));
      assert.ok(!fs.existsSync(j.jobs.chatFile(id)) && !j.jobs.record(id), 'no empty job stays behind');
      return times.get(t.id).last;
    };
    let last = await at([{ use: [['nothing_to_do', { why: 'Nothing open.' }]], say: 'ok' }]);
    assert.deepEqual([last.nothing, last.why], [true, 'Nothing open.']);
    last = await at([{ use: [], say: 'x', five: 0.95 }]);
    assert.match(last.error, /95% of the 5-hour limit/);
    last = await at([]);
    assert.match(last.error, /95%/);
  }
  fs.rmSync(claude.file);
  console.log('ok - when Claude has nothing or cannot be asked, the set time says so and no job is left');

  const busy = b => write(path.join(dir, 'card.json'), b ? { load: 100, used: 0.6 } : { load: 3, used: 0.1 }),
    local = () => [{ full: true }, { use: right }, { say: 'Done.' }];
  setup({ on: false });
  busy(true);
  j = await begin([], local());
  for (let i = 0; i < 100 && !/Waiting for the graphics card/.test(j.chat().job?.doing); i++) await new Promise(k => setTimeout(k, 100));
  assert.match(j.chat().job.doing, /which another program uses/);
  await new Promise(k => setTimeout(k, 700));
  assert.equal(bodies.length, 1, 'it does not try while the card is busy');
  busy(false);
  r = await j.end();
  assert.equal(r.problem, '');
  assert.equal(fs.readFileSync(at('sum.js'), 'utf8'), 'exports.sum = 3;\n');
  assert.ok(!j.chat().job.doing);
  j = await begin([], local());
  r = await j.end();
  assert.match(
    r.problem || r.error || '',
    /could not run on the graphics card\. Most often.*Close that or pick a smaller model/,
    'without another program it says what is wrong'
  );
  console.log('ok - work waits while another program has the graphics card');

  const lines = f => Array.from({ length: 900 }, (_, i) => f(i)).join('\n'),
    parts = async text => {
      fs.writeFileSync(at('big.txt'), text);
      return (await new Jobs(data, { folder: home }).prepare({ task: 'Read it', kind: 'general', files: ['big.txt'], memory: 16384 }))
        .rounds.length;
    };
  const log = lines(i => `2026-12-${10 + (i % 20)} 10:${10 + (i % 50)} ${100000 + i} ok`),
    words = lines(() => 'a line of words that is long.');
  assert.ok(log.length < words.length && log.length < 36000);
  assert.equal(await parts(words), 1);
  assert.equal(await parts(log), 2, 'a log full of numbers takes more room than words');
  fs.rmSync(at('big.txt'));
  console.log('ok - numbers weigh what they cost');
  thinks = true;
  const thought = async more => {
    fresh();
    bodies = [];
    script = [{ say: 'Nothing.' }];
    const jobs = new Jobs(data, { folder: home }),
      id = await jobs.submit({ kind: 'audit', title: 'Look', task: 'Find mistakes', files: ['sum.js'], ...more });
    await jobs.wait(id, { patience: 40000 });
    return bodies[0].think;
  };
  assert.equal(await thought({}), true);
  assert.equal(await thought({ think: false }), false);
  assert.ok(!(await thought({ kind: 'general' })));
  console.log('ok - a review thinks first, unless it is told not to');
  server.close();
  server.closeAllConnections();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  console.log('all passed');
  process.exit(0);
});
process.on('unhandledRejection', e => {
  console.error('FAILED', e);
  process.exit(1);
});
