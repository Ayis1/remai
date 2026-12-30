// Jobs from several Claude sessions: one at a time, going on when Claude
// closes, and taken up again when they were cut off. No window and no real
// model. Usage: node tests/jobs.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const nap = ms => new Promise(r => setTimeout(r, ms));
const asked = [],
  bodies = [],
  replies = [];
let now = 0,
  most = 0,
  closed = 0;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  bodies.push(JSON.parse(body));
  const text = bodies.at(-1).messages.at(-1).content;
  asked.push(text);
  most = Math.max(most, ++now);
  let gone = false;
  res.on('close', () => {
    now--;
    if (!res.writableFinished) {
      gone = true;
      closed++;
    }
  });
  const out = t => gone || res.write(JSON.stringify({ message: { content: t }, logprobs: [{ token: t, logprob: 0 }], done: false }) + '\n');
  if (/EDIT/.test(text)) out(replies.shift() || 'nothing');
  else
    for (let i = 0; i < (/SLOW/.test(text) ? 30 : 3) && !gone; i++) {
      out(`w${i} `);
      await nap(100);
    }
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
const block = (file, old, text) => `FILE: ${file}\n<<<<<<< OLD\n${old}\n=======\n${text}\n>>>>>>> NEW\n`;

server.listen(0, '127.0.0.1', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    project = path.join(dir, 'game'),
    data = path.join(dir, 'data');
  fs.mkdirSync(path.join(project, '.git'), { recursive: true });
  fs.mkdirSync(data);
  for (const f of ['a', 'b', 'c']) fs.writeFileSync(path.join(project, f + '.txt'), `file ${f}\n`);
  fs.writeFileSync(path.join(data, 'shared.json'), JSON.stringify({ folders: [project] }));
  const env = {
    ...process.env,
    REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`,
    REMAI_DATA: data,
    REMAI_CLAUDE_HOME: dir,
    CLAUDE_PROJECT_DIR: project,
    CLAUDE_CODE_SESSION_ID: ''
  };
  const open = async (name = 'claude-code') => {
    const client = new Client({ name, version: '1' }),
      pipe = new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'bridge', 'server.js')], env });
    await client.connect(pipe);
    const use = async (tool, args, o) => {
      const r = await client.callTool({ name: tool, arguments: args }, o);
      return (r.isError ? 'ERROR ' : '') + r.content[0].text;
    };
    return {
      client,
      pipe,
      use,
      job: (task, more = {}, o) => use('local_job', { task, kind: 'general', title: task, ...more }, o),
      start: async (task, more) =>
        /job (\w{8})/.exec(await use('local_job', { task, kind: 'general', title: task, wait: false, ...more }))[1]
    };
  };
  const until = async (test, what, ms = 15000) => {
    for (const from = Date.now(); !(await test()); await nap(50))
      if (Date.now() - from > ms) throw new Error('It never came to this: ' + what);
  };
  const times = word => asked.filter(t => t.includes(word)).length;
  const record = id =>
    JSON.parse(
      fs.readFileSync(
        path.join(
          data,
          'jobs',
          fs.readdirSync(path.join(data, 'jobs')).find(f => f.startsWith(id) && f.endsWith('.json'))
        ),
        'utf8'
      )
    );

  const one = await open(),
    two = await open();
  assert.match(one.client.getInstructions(), /Good for:.*follow_job/s);
  assert.ok(one.client.getInstructions().length < 2000);
  const first = one.job('SLOW one');
  await until(() => times('SLOW one'), 'the first job begins');
  const rest = [two.job('second'), nap(300).then(() => one.job('third'))];
  assert.match(await first, /w29/);
  for (const r of await Promise.all(rest)) assert.match(r, /w0 w1 w2/);
  assert.equal(most, 1);
  assert.deepEqual(asked, ['SLOW one', 'second', 'third']);
  console.log('ok - two sessions share one line');

  const number = await one.start('SLOW told later');
  await until(() => times('told later'), 'it begins');
  await nap(1500);
  assert.match(await two.use('follow_job', { job: number }), new RegExp(`Job ${number}: working, .*The latest:\\nw0 w1`, 's'));
  assert.match(await two.use('follow_job', {}), new RegExp(`${number}  \\S+  running  SLOW told later`));
  assert.match(await two.use('follow_job', { job: number, action: 'wait' }), /w29.*Local work/s);
  assert.match(await two.use('follow_job', { job: number }), /^Written by tool:1b/);
  assert.match(await two.use('follow_job', { job: 'abcdefab' }), /^ERROR There is no job/);
  const waits = await one.start('SLOW stopped');
  const behind = await one.start('SLOW never begun');
  await until(() => times('SLOW stopped'), 'it begins');
  assert.match(await two.use('follow_job', { job: behind }), /waiting for its turn/);
  assert.match(await two.use('follow_job', { job: behind, action: 'stop' }), /is stopped/);
  assert.match(await two.use('follow_job', { job: waits, action: 'stop' }), /is stopped/);
  assert.equal(closed, 1);
  assert.equal(times('never begun'), 0);
  assert.match(await two.use('follow_job', { job: waits }), /The user stopped the job|stopped/);
  console.log('ok - a job can be started, followed from another session, and stopped');

  const ctrl = new AbortController(),
    call = one.job('SLOW given up', {}, { signal: ctrl.signal }).catch(() => 'gone');
  await until(() => times('given up'), 'it begins');
  ctrl.abort();
  await call;
  await until(() => closed === 2, 'the model stops when Claude cancels the call');
  console.log('ok - cancelling the call stops the model');

  one.job('SLOW goes on').catch(() => {});
  await until(() => times('goes on'), 'it begins');
  await one.client.close();
  const on = /(\w{8})  \S+  running  SLOW goes on/.exec(await two.use('follow_job', {}))[1];
  assert.match(await two.use('follow_job', { job: on, action: 'wait' }), /w29/);
  assert.equal(times('goes on'), 1);
  assert.equal(closed, 2);
  const three = await open(),
    killed = await three.start('SLOW outlives');
  await until(() => times('outlives'), 'it begins');
  execFileSync('taskkill', ['/pid', String(three.pipe.pid), '/T', '/F']);
  assert.match(await two.use('follow_job', { job: killed, action: 'wait' }), /w29/);
  assert.equal(times('outlives'), 1);
  console.log('ok - a job goes on when Claude closes, or is ended with everything it started');

  const parts = await two.start('SLOW parts', { files: ['*.txt'], each: true });
  await until(() => times('SLOW parts') === 2, 'the second part begins');
  await nap(500);
  const worker = execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'worker.js.*${parts}.*--own' }).ProcessId`
  ])
    .toString()
    .trim();
  execFileSync('taskkill', ['/pid', worker, '/F']);
  const whole = await two.use('follow_job', { job: parts, action: 'wait' });
  assert.match(whole, /## .*a\.txt\nw0.*## .*b\.txt\nw0.*## .*c\.txt\nw0.*3 of 3 parts/s);
  assert.equal(times('SLOW parts'), 4, 'only the part that was cut off is done again');
  assert.equal(record(parts).tries, 2);
  console.log('ok - a job that was cut off goes on where it was');

  const loop = await open('ai_loop');
  loop.job('SLOW loop').catch(() => {});
  await until(() => times('SLOW loop'), 'it begins');
  const was = closed;
  await loop.client.close();
  await until(() => closed === was + 1, 'the model stops', 6000);
  await nap(500);
  assert.ok(!/running|waiting/.test(await two.use('follow_job', {})));
  console.log('ok - a program that is not Claude still stops its work by closing');

  const text = f => fs.readFileSync(path.join(project, f + '.txt'), 'utf8'),
    edit = (more = {}) => two.use('local_edit', { task: 'EDIT it', title: 'Edit', files: ['*.txt'], ...more });
  replies.push(
    block('a.txt', 'file a', 'A') + block('b.txt', 'nope', 'B'),
    block('a.txt', 'file a', 'twice') + block('b.txt', 'nope', 'B')
  );
  let r = await edit();
  assert.match(r, /^Changed.*-file a\n\+A.*NOT CHANGED, because it did not fit:\n- .*b\.txt/s);
  assert.deepEqual([text('a'), text('b')], ['A\n', 'file b\n']);
  assert.match(asked.at(-1), /Your changes to a\.txt are done\. Write only the blocks for the other files/);
  replies.push(block('a.txt', 'A', 'AA'), 'rubbish', 'rubbish', block('c.txt', 'file c', 'C'));
  r = await edit({ each: true });
  assert.match(r, /NOT CHANGED.*There was no block/s);
  assert.deepEqual([text('a'), text('b'), text('c')], ['AA\n', 'file b\n', 'C\n']);
  replies.push(block('b.txt', 'nope', 'B'), 'sorry');
  assert.match(await edit(), /^ERROR.*so no file was changed/);
  assert.equal(text('b'), 'file b\n');
  console.log('ok - what fits is kept, and what does not is told');

  fs.mkdirSync(path.join(project, 'docs'));
  fs.writeFileSync(path.join(project, 'docs', 'how.md'), '# How\n## Fruit\nApples are red.\n## Else\nno\n');
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), 'x');
  const rules = a => two.use('project_rules', a);
  assert.match(await rules({}), /game has no rules yet.*CLAUDE\.md.*docs\/how\.md/s);
  assert.match(await rules({ add_rules: ['x'] }), /^ERROR Say why/);
  assert.match(
    await rules({
      add_rules: ['Say please.'],
      add_topics: [{ name: 'Fruit', file: 'docs/how.md', heading: 'Fruit', when: ['a.txt'] }],
      add_limits: ['c.txt'],
      why: 'first draft'
    }),
    /^Written\..*R1  Say please\..*T2  Fruit.*L3  c\.txt/s
  );
  replies.push('NO CHANGE');
  r = await two.use('local_edit', { task: 'EDIT it', title: 'Edit', files: ['a.txt'] });
  assert.match(r, /given the topics Fruit/);
  assert.match(bodies.at(-1).messages[0].content, /You change files.*- Say please\..*Apples are red\./s);
  assert.ok(!/Else/.test(bodies.at(-1).messages[0].content));
  await two.job('plain', { files: ['b.txt'] });
  assert.match(bodies.at(-1).messages[0].content, /Say please/);
  assert.ok(!/Apples/.test(bodies.at(-1).messages[0].content));
  assert.match(await two.use('local_edit', { task: 'EDIT it', title: 'Edit', files: ['c.txt'] }), /^ERROR.*rules keep c\.txt out of reach/);
  console.log('ok - jobs follow the rules of the project');

  const { Projects } = require('../lib/projects'),
    known = new Projects(data),
    game = known.list()[0].id,
    runs = path.join(dir, 'runs.txt');
  const put = (f, t) => fs.writeFileSync(path.join(project, f), t),
    check = 'node sum.test.js';
  put('sum.js', 'exports.sum = () => 0;\n');
  put(
    'sum.test.js',
    `require('fs').appendFileSync(${JSON.stringify(runs)}, 'x' + (process.env.REMAI_DATA || '')); if (require('./sum').sum(1, 2) !== 3) { console.log('first line\\n' + 'noise\\n'.repeat(3000) + 'WRONG SUM'); process.exit(3); }\n`
  );
  const work = (more = {}) => two.use('local_edit', { task: 'EDIT it', title: 'Sum', files: ['sum.js'], check, ...more });
  assert.match(await work(), /^ERROR "node sum\.test\.js" is not allowed here yet/);
  assert.equal(known.list()[0].checks[0].state, 'asked');
  assert.ok(!fs.existsSync(runs), 'nothing runs before the user allows it');
  known.setCheck(game, check, 'no');
  assert.match(await work(), /^ERROR The user does not want/);
  known.setCheck(game, check, 'yes', 'you');
  assert.match(await work({ check: check + ' & calc' }), /^ERROR.*not allowed here yet/);
  assert.throws(() => known.setCheck(game, 'a\nb', 'yes'), /one line/);
  assert.match(await work({ files: ['sum.js', 'sum.test.js'] }), /^ERROR sum\.test\.js decides whether the check passes/);
  replies.push(
    block('sum.js', 'exports.sum = () => 0;', 'exports.sum = () => 1;'),
    block('sum.js', 'exports.sum = () => 1;', 'exports.sum = (a, b) => a + b;')
  );
  r = await work({ fails_first: true });
  assert.match(r, /node sum\.test\.js passed\. It failed before the change\. It repaired its own work once\./);
  assert.equal(fs.readFileSync(runs, 'utf8'), 'xxx');
  assert.match(asked.at(-1), /this came back:\nnode sum\.test\.js failed \(3\)\.\nfirst line.*left out here.*WRONG SUM/s);
  assert.match(await work({ fails_first: true }), /^ERROR The check passes already/);
  replies.push(block('sum.js', 'exports.sum = (a, b) => a + b;', 'exports.sum = (a, b) => a + b;\nexports.less = () => {};'));
  r = await work();
  assert.match(r, /It passed before the change as well, so it does not show/);
  assert.match(r, /LOOK AT THIS YOURSELF.*sum\.js: a function with nothing in it/s);
  replies.push(
    block('sum.js', 'a + b', 'a - b')
      .replace('a + b\n', 'exports.sum = (a, b) => a + b;\n')
      .replace('a - b\n', 'exports.sum = (a, b) => a - b;\n'),
    'NO CHANGE'
  );
  r = await work();
  assert.match(r, /failed \(3\)\. It passed before the change\./);
  assert.match(fs.readFileSync(/Everything it said: (.*\.txt)/.exec(r)[1], 'utf8'), /^first line\n(noise\n){3000}WRONG SUM/);
  assert.deepEqual(bodies.at(-1).options, { temperature: 0.7, num_ctx: 16384 });
  const later = await open();
  assert.match(later.client.getInstructions(), /Checks the user allows: node sum\.test\.js/);
  assert.ok(later.client.getInstructions().length < 2000);
  await later.client.close();
  console.log('ok - a command the user allowed checks the work, and what it proves is told\nall passed');
  await two.client.close();
  await nap(300);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
});
process.on('unhandledRejection', e => {
  console.error('FAILED', e);
  process.exit(1);
});
