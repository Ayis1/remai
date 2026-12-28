// The link with Claude: a stand-in for Claude talks to the connector while the
// app is open. Usage: node tests/bridge.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const wait = ms => new Promise(r => setTimeout(r, ms));
const sent = [];
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: ['tool:1b', 'code:2b'].map((name, i) => ({ name, size: (i + 1) * 1e9, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body), last = b.messages.at(-1).content; sent.push(b);
  if (/HANG/.test(last) && (b.model === 'code:2b' || /ALL/.test(last))) return; // never answers
  let gone = false; res.on('close', () => { gone = true; });
  const out = o => gone || res.write(JSON.stringify(o) + '\n');
  const call = /^CALL (\S+) (.*)$/m.exec(b.messages.findLast(m => m.role === 'user').content);
  if (call && b.tools && b.messages.at(-1).role !== 'tool') out({ message: { content: '', tool_calls: [{ function: { name: call[1], arguments: JSON.parse(call[2]) } }] }, done: false });
  else {
    const n = /SLOW/.test(last) ? 80 : /LONG/.test(last) ? 3000 : 3;
    for (let i = 0; i < n && !gone; i++) { out({ message: { content: `w${i} ` }, logprobs: [{ token: 'w', logprob: 0 }], done: false }); if (n === 80) await wait(100); }
  }
  out({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 1000, eval_count: 3, eval_duration: 1e7 });
  res.end();
});

server.listen(0, '127.0.0.1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')), project = path.join(dir, 'game');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  const put = (f, t) => fs.writeFileSync(path.join(project, f), t);
  put('src/a.cpp', 'int apple;\n'); put('src/b.cpp', 'int banana;\n'); put('.env', 'KEY=hush'); put('big.txt', ('x'.repeat(99) + '\n').repeat(800)); fs.writeFileSync(path.join(dir, 'outside.txt'), 'not yours');
  const env = { REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`, REMAI_TEST_FOLDER: project, REMAI_CATALOG: `http://127.0.0.1:${server.address().port}` };
  const h = harness(env);
  h.run(async () => {
    const page = await h.start(), { until, step } = h;
    await page.waitForSelector('#web:visible');
    assert.ok(await page.locator('#project').isHidden());
    await page.click('#open-extras'); await page.click('text=Add a folder'); await until(() => /game/.test(document.querySelector('#extras').textContent)); await page.keyboard.press('Escape');
    assert.ok(await page.locator('#project').isVisible());

    const claude = new Client({ name: 'claude', version: '1' });
    await claude.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(__dirname, '..', 'bridge', 'server.js')], env: { ...env, REMAI_DATA: h.data, REMAI_STALL: '2500' } }));
    const use = async (name, args) => { const r = await claude.callTool({ name, arguments: args }); return (r.isError ? 'ERROR ' : '') + r.content[0].text; };
    assert.deepEqual((await claude.listTools()).tools.map(t => t.name), ['local_job', 'shared_chats', 'share_note']);

    let r = await use('local_job', { task: 'List the fruit', files: ['src/*.cpp'], title: 'Fruit' });
    assert.match(r, /tool:1b.*Not checked.*w0 w1 w2.*1,000 tokens read, 3 written.*1 of 1 parts/s);
    assert.ok(/apple/.test(sent.at(-1).messages.at(-1).content) && /banana/.test(sent.at(-1).messages.at(-1).content));
    await until(() => /Fruit/.test(document.querySelector('#list').textContent));
    await page.click('text=Fruit'); await until(() => document.querySelector('.reply'));
    assert.match(await page.textContent('.user'), /a\.cppb\.cppList the fruit/); assert.match(await page.textContent('#shared'), /Job from Claude/);
    await until(() => /Read by the model1,000/.test(document.querySelector('#panel-body').textContent));
    await h.shot('14-job');
    step('a job from Claude shows up with its stats');

    r = await use('local_job', { task: 'One by one', files: ['src/*.cpp'], each: true });
    assert.match(r, /## .*a\.cpp\nw0.*## .*b\.cpp\nw0.*2 of 2 parts/s);
    assert.ok(!/apple/.test(JSON.stringify(sent.at(-1).messages)), 'parts do not see each other');
    r = await use('local_job', { task: 'Sum up', files: ['big.txt'] }); assert.match(r, /lines 1 to \d+.*3 of 3 parts/s);
    step('one job for many or long files');
    for (const f of ['.env', '../outside.txt', path.join(dir, 'outside.txt'), 'C:/Windows/win.ini']) { const e = await use('local_job', { task: 'x', files: [f] }); assert.match(e, /^ERROR/); assert.ok(!/hush|not yours/.test(e)); }
    step('secrets and other folders are out of reach');

    r = await use('local_job', { task: 'LONG', save_as: 'draft' });
    const saved = /Saved to (.*)/.exec(r)[1]; assert.ok(r.length < 1200 && fs.readFileSync(saved, 'utf8').length > 12000);
    r = await use('local_job', { task: 'LONG' }); const id = /shared_chats with id (\S+) and from (\d+)/.exec(r);
    assert.match(await use('shared_chats', { id: id[1], from: +id[2] }), /w2999/);
    step('long results stay on the PC until asked for');

    const job = use('local_job', { task: 'SLOW work', title: 'Slow one' });
    await until(() => document.querySelector('.item.busy') && /Slow one/.test(document.querySelector('.item.busy').textContent));
    await page.click('text=Slow one'); await until(() => /w9 /.test(document.querySelector('.reply.live')?.textContent || ''));
    await page.keyboard.press('Escape'); assert.match(await job, /user stopped the job/);
    await until(() => !document.querySelector('.item.busy'));
    step('can be watched and stopped in the app');
    await h.ask('and now?'); await h.finished(); assert.ok(sent.at(-1).messages.length > 2);
    step('can be continued in the app');

    await page.click('#new'); await h.ask('my private plan'); await h.finished();
    assert.ok(!/private plan/.test(await use('shared_chats', {})));
    const mine = page.locator('.item', { hasText: 'my private plan' });
    await mine.click({ button: 'right' }); await page.click('text=Share with Claude'); await page.waitForSelector('#shared:visible');
    const line = (await use('shared_chats', { search: 'plan' })).split(' ')[0];
    assert.match(await use('shared_chats', { id: line }), /User: my private plan.*tool:1b: w0/s);
    await mine.click({ button: 'right' }); await page.click('text=Stop sharing'); await until(() => document.querySelector('#shared').hidden);
    assert.match(await use('shared_chats', { id: line }), /^ERROR/);
    step('Claude reads only the chats that are shared');

    const note = await use('share_note', { name: '../../plan', text: 'Ship the mango.' }); assert.equal(path.dirname(note), path.join(fs.realpathSync(h.data), 'shared'));
    assert.notEqual(await use('share_note', { name: 'plan', text: 'second' }), note);
    await page.click('#project');
    for (const [call, want] of [['search_files {"text":"mango"}', /Ship the mango/], ['read_file {"path":"src/a.cpp"}', /int apple/], ['find_files {"pattern":"*"}', /b\.cpp/], ['read_file {"path":".env"}', /can hold secrets/]]) {
      await page.click('#new'); await until(() => !document.querySelector('.reply')); await h.ask('CALL ' + call); await h.finished();
      const s = await page.textContent('.step'); assert.match(s, want); assert.ok(!/hush/.test(s));
    }
    step('the local model reads the project and notes from Claude');
    await page.keyboard.press('Control+m'); await page.click('text=Get more models');
    await page.locator('.picks select').nth(1).selectOption('code:2b'); await until(async () => (await remai.settings()).codeModel === 'code:2b');
    assert.match(await use('local_job', { task: 'x', code: true }), /Written by code:2b/); assert.match(await use('local_job', { task: 'x' }), /Written by tool:1b/);
    step('code jobs use the model chosen for them');
    r = await use('local_job', { task: 'HANG', code: true }); assert.match(r, /Written by tool:1b.*w0 w1 w2.*code:2b got stuck/s);
    assert.match(await use('local_job', { task: 'HANG ALL', code: true }), /^ERROR The model got stuck/);
    assert.match(await use('local_job', { task: 'fine' }), /w0 w1 w2/);
    step('a stuck model is let go, and the lighter one takes over');
    await claude.close(); await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(h.problems, []);
  });
});
