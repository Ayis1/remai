// Choosing models: a smaller one first, one that plans for another, and the
// comparison on work that was done before. Ollama is a stand-in.
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { execFileSync, spawnSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const nap = ms => new Promise(r => setTimeout(r, ms));

// What each model answers: a function of the request, or a list used up from the front.
let answers = {}; const bodies = [];
const sizes = { 'big:9b': 9e9, 'small:1b': 1e9, 'planner:5b': 5e9 };
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: Object.entries(sizes).map(([name, size]) => ({ name, size, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body); if (!b.messages?.length) return json({ done: true });
  bodies.push(b); const a = answers[b.model], now = (typeof a === 'function' ? a(b) : a?.shift()) ?? { say: 'nothing left to say' };
  const out = o => res.write(JSON.stringify({ message: { role: 'assistant', content: '', ...o }, done: false }) + '\n');
  if (now.use) out({ tool_calls: [{ function: { name: now.use[0], arguments: now.use[1] || {} } }] }); else out({ content: now.say ?? now });
  res.end(JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 30, eval_duration: b.model === 'small:1b' ? 1e8 : 1e9 }) + '\n');
});
const say = t => ({ say: t }), use = (...u) => ({ use: u }), edit = (p, old, now) => use('edit_file', { path: p, old, new: now });
const change = (old, now, f = 'src/sum.js') => say(`FILE: ${f}\n<<<<<<< OLD\n${old}\n=======\n${now}\n>>>>>>> NEW`);

server.listen(0, '127.0.0.1', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))), home = path.join(dir, 'game'), data = path.join(dir, 'data'), at = f => path.join(home, f);
  const put = (f, t) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), t); }, text = f => fs.readFileSync(at(f), 'utf8');
  const git = (...a) => execFileSync('git', a, { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }), set = s => fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ model: 'big:9b', jobModel: 'big:9b', codeModel: 'big:9b', auditModel: 'planner:5b', ...s }));
  const none = 'exports.sum = () => 0;', right = 'exports.sum = (a, b) => a + b;', wrong = 'exports.sum = () => 7;';
  put('src/sum.js', none + '\n'); put('test/sum.js', "if (require('../src/sum').sum(1, 2) !== 3) { console.log('WRONG SUM'); process.exit(3); }\n");
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.com'); git('config', 'core.autocrlf', 'false'); git('add', '.'); git('commit', '-q', '-m', 'first');
  fs.mkdirSync(data); fs.writeFileSync(path.join(data, 'shared.json'), JSON.stringify({ folders: [home] })); set({ first: { code: 'small:1b' } });
  const { Projects } = require('../lib/projects'), known = new Projects(data), id = known.add(home).id; known.setCheck(id, 'node test/sum.js', 'yes', 'you');
  const env = { ...process.env, REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`, REMAI_DATA: data, REMAI_CLAUDE_HOME: dir, CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: '' };
  const client = new Client({ name: 'claude-code', version: '1' }); await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'bridge', 'server.js')], env }));
  const call = async (tool, args, a) => { answers = a; bodies.length = 0; const r = await client.callTool({ name: tool, arguments: args }, { timeout: 120000 }); return (r.isError ? 'ERROR ' : '') + r.content[0].text; };
  const fix = (more, a) => call('local_edit', { task: 'Make sum right', title: 'Sum', files: ['src/sum.js'], check: 'node test/sum.js', show: 'changes', ...more }, a), goal = (more, a) => call('local_work', { task: 'Make sum right', title: 'Sum', check: 'node test/sum.js', show: 'changes', ...more }, a), who = () => bodies.map(b => b.model);
  const back = () => { git('checkout', '-q', '--', '.'); git('clean', '-fdq'); };

  let r = await fix({}, { 'small:1b': [change(none, right)] }); assert.match(r, /by small:1b.*passed/s); assert.deepEqual(who(), ['small:1b']); back();
  r = await fix({}, { 'small:1b': [change(none, wrong), change(wrong, 'exports.sum = () => 8;')], 'big:9b': [change(none, right)] });
  assert.match(r, /by big:9b.*passed.*small:1b tried first and did not pass the check, so big:9b/s); assert.deepEqual(who(), ['small:1b', 'small:1b', 'big:9b']); assert.match(bodies[2].messages.at(-1).content, /=> 0;/); assert.doesNotMatch(bodies[2].messages.at(-1).content, /=> 8/); assert.equal(text('src/sum.js'), right + '\n'); back();
  await fix({ check: undefined }, { 'big:9b': [change(none, right)] }); assert.deepEqual(who(), ['big:9b'], 'without a check nobody would notice'); back();
  await fix({ model: 'big:9b' }, { 'big:9b': [change(none, right)] }); assert.deepEqual(who(), ['big:9b']); back();
  r = await goal({}, { 'small:1b': [edit('src/sum.js', none, wrong), say('Seven.'), say('Still.'), say('Still.')], 'big:9b': [edit('src/sum.js', none, right), say('Right.')] });
  assert.match(r, /^Done\..*small:1b tried first/s); assert.deepEqual(who(), ['small:1b', 'small:1b', 'small:1b', 'small:1b', 'big:9b', 'big:9b']); assert.match(bodies[4].messages.at(-1).content, /Earlier attempts/); assert.equal(text('src/sum.js'), right + '\n'); back();
  console.log('ok - a smaller model tries first where a check decides, and the usual one starts over');

  set({}); r = await goal({ plan_with: 'planner:5b' }, { 'planner:5b': [use('read_file', { path: 'src/sum.js' }), say('Add a and b in src/sum.js:1.')], 'big:9b': [edit('src/sum.js', none, right), say('Right.')] });
  assert.match(r, /^Done\..*Changed by big:9b/s); assert.deepEqual(who(), ['planner:5b', 'planner:5b', 'big:9b', 'big:9b']); assert.ok(!bodies[0].tools.some(t => t.function.name === 'edit_file')); assert.match(bodies[2].messages.at(-1).content, /A plan somebody made.*Add a and b in src\/sum\.js:1/s); back();
  assert.match(await goal({ plan_with: 'gone:1b' }, {}), /^ERROR gone:1b cannot make the plan, because it is not installed/);
  console.log('ok - one model can plan for another');
  set({ first: undefined }); fs.rmSync(path.join(data, 'conversations'), { recursive: true });  fs.mkdirSync(path.join(data, 'conversations'));
  // Three jobs that were done well, each a little different, and then the project moves on.
  for (const n of [1, 2]) { r = await fix({ task: `Make sum right, way ${n}`, title: `Sum ${n}` }, { 'big:9b': [change(none, right)] }); assert.match(r, /passed/); back(); }
  r = await call('local_job', { task: 'Say what sum does', title: 'About', kind: 'general', files: ['src/sum.js'] }, { 'big:9b': [say('It gives 0.')] }); await goal({ title: 'Goal' }, { 'big:9b': [edit('src/sum.js', none, right), say('Right.')] }); back(); put('src/sum.js', '// later\n' + right + '\n'); git('commit', '-qam', 'later');
  const good = b => { const last = b.messages.at(-1).content, all = JSON.stringify(b.messages); if (/Two assistants/.test(last)) return say(JSON.stringify({ reason: 'x', verdict: /nonsense/.test(last) ? 'bad' : 'good' })); if (b.tools) return b.messages.at(-1).role === 'tool' ? say('Done.') : edit('src/sum.js', none, right); if (/Say what sum/.test(last)) return say(b.model === 'small:1b' ? 'nonsense' : 'It gives zero.'); assert.ok(!/Make sum right/.test(last) || /already have your changes/.test(last) || /=> 0;/.test(all), 'the files as they were then'); return /Make sum right/.test(last) ? change(none, b.model === 'small:1b' && /way 2/.test(last) ? wrong : right) : say('NONE'); };
  answers = { 'big:9b': good, 'small:1b': good, 'planner:5b': good }; bodies.length = 0; const chats = fs.readdirSync(path.join(data, 'conversations')).length, trial = o => new Promise((ok, no) => require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'bridge', 'trial.js'), JSON.stringify(o)], { env, timeout: 90000 }, (e, a, b) => (e ? no(new Error(b || e.message)) : ok())));
  await trial({ models: ['big:9b', 'small:1b'], plan: 'planner:5b', judge: 'planner:5b' }); const load = f => JSON.parse(fs.readFileSync(path.join(data, f), 'utf8')), kept = load('trials.json'), by = n => Object.fromEntries(Object.entries(kept.results[n]).map(([id, x]) => [kept.cases[id].title, x.points]));
  assert.equal(load('trial.json').state, 'done', load('trial.json').note); assert.deepEqual([by('big:9b')['Sum 1'], by('big:9b')['Sum 2'], by('big:9b').About, by('big:9b').Goal], [1, 1, 1, 1]); assert.deepEqual([by('small:1b')['Sum 1'], by('small:1b')['Sum 2'], by('small:1b').About, by('small:1b').Goal], [1, 0, 0, 1]); assert.deepEqual(by('planner:5b > big:9b'), { Goal: 1 });
  assert.equal(text('src/sum.js'), '// later\n' + right + '\n'); assert.equal(git('status', '--porcelain').trim(), ''); assert.equal(git('worktree', 'list').trim().split('\n').length, 1); assert.equal(fs.readdirSync(path.join(data, 'conversations')).length, chats, 'the tests are not among the jobs of the user'); assert.ok(!fs.existsSync(path.join(data, 'trial')));
  bodies.length = 0; await trial({ models: ['big:9b', 'small:1b'], plan: 'planner:5b', judge: 'planner:5b' }); assert.equal(bodies.length, 0, 'what is known is not done again');
  const { scores } = require('../lib/trial'), known2 = {}, res = { 'big:9b': {}, 'small:1b': {} }; for (let i = 0; i < 8; i++) { known2[i] = { kind: 'code', how: 'checked' }; res['big:9b'][i] = { points: i < 7 ? 1 : 0, ms: 9000 }; res['small:1b'][i] = { points: i < 5 ? 1 : 0, ms: 1000 }; }
  const sc = () => scores({ results: res, cases: known2 }, { codeModel: 'big:9b' }, ['big:9b', 'small:1b']).code; assert.deepEqual([sc().best, sc().first], [undefined, 'small:1b']); for (let i = 0; i < 8; i++) res['small:1b'][i].points = 1; assert.deepEqual([sc().best, sc().first], ['small:1b', undefined]); delete res['small:1b'][7]; delete res['small:1b'][6]; delete res['small:1b'][5]; delete res['small:1b'][4]; assert.equal(sc().best, undefined, 'four jobs say too little');
  console.log('ok - earlier jobs are done again as the project was then, scored, and a model is suggested');
  { // A model from Hugging Face is tried before a job may use it.
    const { probe, keep } = require('../lib/probe'); process.env.REMAI_OLLAMA = env.REMAI_OLLAMA; const { Ollama } = require('../lib/ollama'), name = 'hf.co/x/Wild-GGUF:Q4_K_M'; sizes[name] = 1; set({ codeModel: name });
    const like = (tool, end) => b => (b.messages.at(-1).role === 'tool' ? say(end) : b.tools ? tool : say('Paris.')), test = async a => { answers = { [name]: a }; const r = await probe(new Ollama(), name); return [r.chat, r.tools, r.why]; };
    assert.deepEqual(await test(() => say('<|im_end|> blah')), [false, false, 'It did not answer a simple question properly.']); assert.deepEqual((await test(like(say('I cannot read notes.')))).slice(0, 2), [true, false]); assert.equal((await test(like(use('read_note', { name: 'shopping' }), 'Nothing.')))[1], false);
    const job = more => call('local_job', { task: 'Hello', title: 'Hello', kind: 'code', ...more }, { [name]: [say('Hi.')], 'big:9b': [say('Hi.')], 'small:1b': [say('Hi.')], 'planner:5b': [say('Hi.')] });
    assert.match(await job({ model: name }), /^ERROR hf\.co.*has not been tested yet/); assert.doesNotMatch(await job({}), /by hf\.co/, 'the default is passed over'); keep(data, name, { chat: true, tools: false, why: '' }); assert.match(await job({}), /by hf\.co/);
    assert.match(await goal({ model: name }, {}), /^ERROR hf\.co.*did not pass RemAI's test with tools/); assert.deepEqual(await test(like(use('read_note', { name: 'shopping' }), 'Apples, soap and candles.')), [true, true, '']); set({}); delete sizes[name];
  }
  console.log('ok - a model from Hugging Face is tested before jobs use it');
  console.log('all passed'); await client.close(); await nap(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(0);
});
process.on('unhandledRejection', e => { console.error('FAILED', e); process.exit(1); });
