// Choosing models: a smaller one first, one that plans for another, and the
// comparison on work that was done before. Ollama is a stand-in.
const assert = require('node:assert/strict');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');
const { execFileSync, spawnSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const nap = ms => new Promise(r => setTimeout(r, ms));

// What each model answers: a function of the request, or a list used up from the front.
let answers = {};
const bodies = [];
const sizes = { 'big:9b': 9e9, 'small:1b': 1e9, 'planner:5b': 5e9 };
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags')
    return json({ models: Object.entries(sizes).map(([name, size]) => ({ name, size, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body);
  if (!b.messages?.length) return json({ done: true });
  bodies.push(b);
  const a = answers[b.model],
    now = (typeof a === 'function' ? a(b) : a?.shift()) ?? { say: 'nothing left to say' };
  const out = o => res.write(JSON.stringify({ message: { role: 'assistant', content: '', ...o }, done: false }) + '\n');
  if (now.use) out({ tool_calls: [{ function: { name: now.use[0], arguments: now.use[1] || {} } }] });
  else out({ content: now.say ?? now });
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 10,
      eval_count: 30,
      eval_duration: b.model === 'small:1b' ? 1e8 : 1e9
    }) + '\n'
  );
});
const say = t => ({ say: t }),
  use = (...u) => ({ use: u }),
  edit = (p, old, now) => use('edit_file', { path: p, old, new: now });
const change = (old, now, f = 'src/sum.js') => say(`FILE: ${f}\n<<<<<<< OLD\n${old}\n=======\n${now}\n>>>>>>> NEW`);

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
  const git = (...a) => execFileSync('git', a, { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
    set = s =>
      fs.writeFileSync(
        path.join(data, 'settings.json'),
        JSON.stringify({ model: 'big:9b', jobModel: 'big:9b', codeModel: 'big:9b', auditModel: 'planner:5b', ...s })
      );
  const none = 'exports.sum = () => 0;',
    right = 'exports.sum = (a, b) => a + b;',
    wrong = 'exports.sum = () => 7;';
  put('src/sum.js', none + '\n');
  put('test/sum.js', "if (require('../src/sum').sum(1, 2) !== 3) { console.log('WRONG SUM'); process.exit(3); }\n");
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'shared.json'), JSON.stringify({ folders: [home] }));
  set({});
  const { Projects } = require('../lib/projects'),
    known = new Projects(data),
    id = known.add(home).id;
  known.setCheck(id, 'node test/sum.js', 'yes', 'you');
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
  const call = async (tool, args, a) => {
    answers = a;
    bodies.length = 0;
    const r = await client.callTool({ name: tool, arguments: args }, { timeout: 120000 });
    return (r.isError ? 'ERROR ' : '') + r.content[0].text;
  };
  const fix = (more, a) =>
      call(
        'local_edit',
        { task: 'Make sum right', title: 'Sum', files: ['src/sum.js'], check: 'node test/sum.js', show: 'changes', ...more },
        a
      ),
    goal = (more, a) =>
      call('local_work', { task: 'Make sum right', title: 'Sum', check: 'node test/sum.js', show: 'changes', ...more }, a),
    who = () => bodies.map(b => b.model);
  const back = () => {
    git('checkout', '-q', '--', '.');
    git('clean', '-fdq');
  };

  let r = await goal(
    { plan_with: 'planner:5b' },
    {
      'planner:5b': [use('read_file', { path: 'src/sum.js' }), say('Add a and b in src/sum.js:1.')],
      'big:9b': [edit('src/sum.js', none, right), say('Right.')]
    }
  );
  assert.match(r, /^Done\..*Changed by big:9b/s);
  assert.deepEqual(who(), ['planner:5b', 'planner:5b', 'big:9b', 'big:9b']);
  assert.ok(!bodies[0].tools.some(t => t.function.name === 'edit_file'));
  assert.match(bodies[2].messages.at(-1).content, /A plan somebody made.*Add a and b in src\/sum\.js:1/s);
  back();
  assert.match(await goal({ plan_with: 'gone:1b' }, {}), /^ERROR gone:1b cannot make the plan, because it is not installed/);
  console.log('ok - one model can plan for another');
  set({ first: undefined });
  fs.rmSync(path.join(data, 'conversations'), { recursive: true });
  fs.mkdirSync(path.join(data, 'conversations'));
  {
    // A model from Hugging Face is tried before a job may use it.
    const { probe, keep } = require('../lib/probe');
    process.env.REMAI_OLLAMA = env.REMAI_OLLAMA;
    const { Ollama } = require('../lib/ollama'),
      name = 'hf.co/x/Wild-GGUF:Q4_K_M';
    sizes[name] = 1;
    set({ codeModel: name });
    const like = (tool, end) => b => (b.messages.at(-1).role === 'tool' ? say(end) : b.tools ? tool : say('Paris.')),
      test = async a => {
        answers = { [name]: a };
        const r = await probe(new Ollama(), name);
        return [r.chat, r.tools, r.why];
      };
    assert.deepEqual(await test(() => say('<|im_end|> blah')), [false, false, 'It did not answer a simple question properly.']);
    assert.deepEqual((await test(like(say('I cannot read notes.')))).slice(0, 2), [true, false]);
    assert.equal((await test(like(use('read_note', { name: 'shopping' }), 'Nothing.')))[1], false);
    const job = more =>
      call(
        'local_job',
        { task: 'Hello', title: 'Hello', kind: 'code', ...more },
        { [name]: [say('Hi.')], 'big:9b': [say('Hi.')], 'small:1b': [say('Hi.')], 'planner:5b': [say('Hi.')] }
      );
    assert.match(await job({ model: name }), /^ERROR hf\.co.*has not been tested yet/);
    assert.doesNotMatch(await job({}), /by hf\.co/, 'the default is passed over');
    keep(data, name, { chat: true, tools: false, why: '' });
    assert.match(await job({}), /by hf\.co/);
    assert.match(await goal({ model: name }, {}), /^ERROR hf\.co.*did not pass RemAI's test with tools/);
    assert.deepEqual(await test(like(use('read_note', { name: 'shopping' }), 'Apples, soap and candles.')), [true, true, '']);
    set({});
    delete sizes[name];
  }
  console.log('ok - a model from Hugging Face is tested before jobs use it');
  console.log('all passed');
  await client.close();
  await nap(300);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
});
process.on('unhandledRejection', e => {
  console.error('FAILED', e);
  process.exit(1);
});
