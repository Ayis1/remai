// Both ways between RemAI and Claude, with the app open: the user writes in RemAI, the
// program that Claude Code runs by itself hears it, Claude answers through the connector,
// and the answer stands in the chat. Also Claude picked for an answer, and Claude Desktop.
// Stand-ins for Ollama and Claude; tests/real-claude.js does it with the real Claude.
// Usage: node tests/both.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const { harness } = require('./harness');

const asked = [], server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c; const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  asked.push(JSON.parse(body)); res.write(JSON.stringify({ message: { role: 'assistant', content: 'I am the small one.' }, done: false }) + '\n');
  res.end(JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 3, eval_duration: 1e7 }) + '\n');
});

server.listen(0, '127.0.0.1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))), home = path.join(dir, 'game'), desk = path.join(dir, 'desktop'), url = `http://127.0.0.1:${server.address().port}`, write = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
  fs.mkdirSync(path.join(home, '.git', 'info'), { recursive: true }); fs.writeFileSync(path.join(home, '.git', 'HEAD'), 'ref: refs/heads/main\n'); fs.writeFileSync(path.join(home, 'a.txt'), 'one\n'); fs.mkdirSync(desk); write(path.join(desk, 'claude_desktop_config.json'), { theme: 'dark', mcpServers: { other: { command: 'x' } } });
  fs.mkdirSync(path.join(home, '.claude')); write(path.join(home, '.claude', 'settings.local.json'), { permissions: { allow: ['Read'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] } });
  const env = { REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_REGISTRY: url, REMAI_GITHUB: url, REMAI_CLAUDE_HOME: dir, REMAI_DESKTOP: desk, REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"` }, h = harness(env), bridge = f => path.join(__dirname, '..', 'bridge', f);
  const { Projects } = require('../lib/projects'), feed = require('../lib/feed'), P = new Projects(h.data), p = P.add(home, true); write(path.join(h.data, 'shared.json'), { folders: [home] }); write(path.join(h.data, 'settings.json'), { model: 'tool:1b' }); write(path.join(dir, '.claude.json'), { projects: { [home]: { mcpServers: { remai: { command: 'node' } } } } });
  // What Claude Code does: it starts the program of a hook and hands over what happens.
  const hook = (event, session = 's1', args = [], more = {}) => { const c = spawn(process.execPath, [bridge('hear.js'), ...args], { env: { ...process.env, ...env, REMAI_DATA: h.data, CLAUDE_CODE_ENTRYPOINT: 'cli', ...more.env }, windowsHide: true }); let out = '', err = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { err += d; }); c.stdin.end(JSON.stringify({ session_id: session, cwd: path.join(home, 'src'), hook_event_name: event, ...more.input })); c.end = new Promise(ok => c.on('close', code => ok({ code, out, err, said: out && JSON.parse(out) }))); return c; };
  const connector = async (more, name = 'claude-code') => { const c = new Client({ name, version: '1' }), e = { ...process.env, ...env, REMAI_DATA: h.data, ...more.env }; if (more.nowhere) { delete e.CLAUDE_PROJECT_DIR; delete e.CLAUDE_CODE_SESSION_ID; } await c.connect(new StdioClientTransport({ command: process.execPath, args: [bridge('server.js')], env: e, cwd: more.cwd })); c.use = async (n, a = {}) => { const r = await c.callTool({ name: n, arguments: a }); return (r.isError ? 'ERROR ' : '') + r.content[0].text; }; return c; };
  h.run(async () => {
    const page = await h.start(), { until, step } = h, tag = () => page.textContent('#shared'), tagIs = t => until(t => !document.querySelector('#shared').hidden && document.querySelector('#shared').textContent === t, t), project = async () => { await page.click('#home'); await page.locator('#list .project button').first().click(); await until(() => /Your chats|No work here/.test(document.querySelector('#page').textContent)); };
    await until(() => document.querySelector('#model-name').textContent === 'tool:1b');

    // The connection is added next to what is there, and hidden from git.
    await project(); await page.click('text=Update the connection'); await until(() => /Connected\. A session/.test(document.querySelector('#page').textContent)); assert.equal(await page.locator('.connect').count(), 0); await h.shot('110-connected');
    const setup = () => JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.local.json'), 'utf8')); let s = setup(); assert.deepEqual(s.permissions, { allow: ['Read'] }); assert.equal(s.hooks.Stop[0].hooks[0].command, 'mine'); assert.equal(s.hooks.Stop[1].hooks[1].asyncRewake, true); assert.match(s.hooks.SessionStart[0].hooks[0].args[0], /bridge.hear\.js$/); assert.match(fs.readFileSync(path.join(home, '.git', 'info', 'exclude'), 'utf8'), /^\.claude\/settings\.local\.json$/m); P.hear(home); assert.equal(setup().hooks.Stop.length, 2, 'twice is the same as once');
    step('Connect Claude adds to the settings of the folder and leaves the rest alone');

    // The user names Claude. A session that is open and idle wakes up, answers, and the answer is in the chat.
    const waits = hook('Stop', 's1', ['wait']); await until(() => true); await new Promise(r => setTimeout(r, 700));
    await page.click('#new'); await h.about('game'); await page.fill('#input', 'Hello claude, should prices be round?'); assert.match(await page.textContent('#foot'), /This goes to tool:1b\. Claude Code gets it too\./); await page.fill('#input', ''); await h.ask('Hello claude, should prices be round?'); await h.finished();
    let w = await waits.end; assert.equal(w.code, 2); assert.match(w.err, /The user wrote to you in RemAI.*> Hello claude, should prices be round\?.*answer_chat/s); const id = await page.evaluate(() => S.id); assert.ok(w.err.includes(id.slice(0, 8))); await tagIs('Claude got your message'); await h.shot('111-got');
    assert.match(asked.at(-1).messages[0].content, /You are not Claude and cannot speak for it/);
    const c = await connector({ env: { CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: 's1' } }); assert.ok(!/wrote to you/.test(c.getInstructions()), 'the hook says it, so the start does not');
    assert.match(await c.use('answer_chat', { chat: '00000000', text: 'x' }), /^ERROR There is no shared chat/); assert.match(await c.use('answer_chat', { chat: id.slice(0, 8), text: 'Yes, to **whole** cents.' }), /The user sees it/);
    await until(() => /Yes, to whole cents\./.test(document.querySelector('.reply:last-child')?.textContent)); await tagIs('Claude answered'); assert.equal(fs.readdirSync(path.join(h.data, 'answers')).length, 0); await h.shot('112-answered');
    assert.equal((await hook('UserPromptSubmit', 's2').end).out, '', 'what is answered is not told again'); await h.ask('Thanks. And you?'); await h.finished(); assert.ok(asked.at(-1).messages.some(m => /whole\*\* cents/.test(m.content)), 'the next model knows what Claude said');
    step('an open session hears a message that names Claude, and its answer stands in the chat');

    // While Claude works, at its next message, and only once for a session.
    await page.click('#new'); await h.about('game'); await h.ask('What is in a.txt?'); await h.finished(); await tagIs('Shared with Claude'); assert.equal((await hook('Stop', 's3').end).out, '', 'ordinary work does not hold Claude up');
    let r = await hook('UserPromptSubmit', 's3').end; assert.match(r.said.hookSpecificOutput.additionalContext, /also worked in RemAI without you: .*"What is in a\.txt\?"/); await tagIs('Claude was told'); assert.equal((await hook('UserPromptSubmit', 's4').end).out, '', 'ordinary work is told to one session');
    await h.ask('Claude, please look at a.txt'); await h.finished(); r = await hook('Stop', 's3').end; assert.equal(r.said.decision, 'block'); assert.match(r.said.reason, /> Claude, please look at a\.txt/); assert.equal((await hook('Stop', 's3').end).out, ''); assert.equal((await hook('Stop', 's5', [], { input: { stop_hook_active: true } }).end).out, '', 'it never goes round in circles'); assert.match((await hook('SessionStart', 's5').end).said.hookSpecificOutput.additionalContext, /look at a\.txt/, 'nobody answered, so the next session gets it too');
    const chat = await page.evaluate(() => S.id); await c.use('shared_chats', { id: chat.slice(0, 8) }); await tagIs('Claude read it');
    assert.equal((await hook('SessionStart', 's6', [], { input: { cwd: dir } }).end).out, '', 'nothing outside of the project'); const one = hook('Stop', 's7', ['wait'], { env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } }); assert.equal((await one.end).code, 0); const first = hook('Stop', 's8', ['wait']); await new Promise(r => setTimeout(r, 600)); const second = hook('Stop', 's8', ['wait']); assert.equal((await first.end).code, 0, 'one waits for each session'); second.kill();
    await c.close(); step('a message reaches Claude at the end of a turn and with the next one, and never twice');

    const job = crypto.randomUUID(); fs.mkdirSync(path.join(h.data, 'jobs'), { recursive: true }); write(path.join(h.data, 'jobs', `${job}.json`), { id: job, title: 'Nightly review', from: { folder: home }, wish: { timed: 't1' }, askedAt: Date.now(), over: Date.now(), result: {} });
    assert.match((await hook('UserPromptSubmit', 's3').end).said.hookSpecificOutput.additionalContext, new RegExp(`Nightly review, job ${job.slice(0, 8)}`)); assert.equal((await hook('UserPromptSubmit', 's3').end).out, ''); fs.rmSync(path.join(h.data, 'jobs', `${job}.json`));

    // Without the hooks it comes along with the result of any tool.
    P.hear(home, false); assert.deepEqual(setup().hooks, { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] }); await h.ask('claude, one more thing'); await h.finished(); const old = await connector({ env: { CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: 's9' } }); assert.match(old.getInstructions(), /The user wrote to you in RemAI/); assert.match(await old.use('follow_job'), /There are no jobs\.\n\n---\nThe user wrote to you.*one more thing/s); assert.equal(await old.use('follow_job'), 'There are no jobs.'); await old.close(); P.hear(home);
    step('an older connection gets it with the result of a tool');

    // Claude picked for the answer.
    write(path.join(dir, 'claude-script.json'), [{ use: [['read_file', { path: 'a.txt' }]], say: 'It says one.', five: 0.2, week: 0.3 }, { five: 0.95, late: true }]); await project(); await page.click('text=Ask Claude'); await until(() => document.querySelector('#model-name').textContent === 'Claude'); assert.match(await page.textContent('#foot'), /on your Claude plan\. It can look into game, and what it reads leaves this PC/); await h.shot('113-ask-claude');
    const n = asked.length; await h.ask('What does it say?'); await h.finished(); assert.match(await page.textContent('.reply:last-child'), /It says one\./); assert.equal(asked.length, n, 'no model of this PC was asked'); await tagIs('Claude answered'); await h.shot('114-claude-here');
    const seen = fs.readFileSync(path.join(dir, 'claude-seen.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).at(-1); assert.equal(seen.task, 'What does it say?'); assert.match(seen.system, /You are Claude, and the user asked you from inside RemAI/); assert.ok(!/You are not Claude/.test(seen.system)); assert.match(seen.results[0][0], /one/); assert.ok(seen.tools.includes('edit_file') && seen.tools.includes('start_work')); assert.equal(await page.evaluate(async () => (await remai.settings()).model), 'tool:1b', 'jobs never use it as the usual model');
    await page.keyboard.press('Control+i'); await page.waitForSelector('#panel:not([hidden])'); await page.keyboard.press('Control+i');
    { // It is one conversation of Claude Code in the folder of the project, which goes on in Claude Desktop and with the next message.
      const all = () => fs.readFileSync(path.join(dir, 'claude-seen.jsonl'), 'utf8').trim().split('\n').map(JSON.parse), arg = (s, n) => s.args[s.args.indexOf(n) + 1], same = d => fs.realpathSync(d).toLowerCase(), id = arg(seen, '--session-id'); assert.equal(same(seen.folder), same(home)); assert.equal(arg(seen, '--name'), 'What does it say'); assert.ok(!seen.args.includes('--effort') && !seen.args.includes('--no-session-persistence'));
      await page.click('#in-claude'); for (let i = 0; i < 60 && !fs.existsSync(path.join(dir, 'desktop.json')); i++) await new Promise(r => setTimeout(r, 100)); const d = JSON.parse(fs.readFileSync(path.join(dir, 'desktop.json'), 'utf8')); assert.deepEqual(d.args, ['--desktop', '--resume', id]); assert.equal(same(d.folder), same(home));
      write(path.join(dir, 'claude-script.json'), [{ say: 'Still one.' }, { say: 'And again.', gone: true }, { five: 0.95, late: true }]); await page.click('#think'); await page.click('#ctx >> text=Very high'); assert.equal(await page.textContent('#think-level'), 'Very high'); await h.ask('Sure?'); await h.finished(); let s = all().at(-1); assert.equal(arg(s, '--resume'), id); assert.equal(arg(s, '--effort'), 'xhigh'); assert.equal(s.task, 'Sure?', 'it knows the rest');
      await page.click('#think'); await page.click('#ctx >> text=Usual'); await h.ask('Really?'); await h.finished(); s = all().at(-1); assert.notEqual(arg(s, '--session-id'), id); assert.match(s.task, /This chat so far:.*It says one\..*The user now writes:\n\nReally\?/s, 'a conversation that is gone begins anew with all of it');
    }
    await h.ask('And now?'); await until(() => /limit of Claude is used, so it was not asked/.test(document.querySelector('.reply:last-child').textContent)); await h.model(1); await h.ask('You then'); await h.finished(); assert.match(await page.textContent('.reply:last-child'), /I am the small one/); assert.ok(asked.at(-1).messages.some(m => m.content === 'It says one.'));
    write(path.join(dir, 'auth.json'), { loggedIn: false }); await page.click('#new'); await page.click('#model'); await page.click('#models .pickrow:has(b:text-is("Claude"))'); await page.waitForSelector('.claude-card >> text=It is installed. Sign in once'); assert.equal(await page.textContent('#model-name'), 'tool:1b'); await h.shot('114-set-up'); await page.click('.claude-card button'); await page.waitForSelector('.claude-card >> text=Connected, on your Claude plan', { timeout: 9000 });
    // How much is used is asked of Claude by a press, and by itself when the numbers are old.
    write(path.join(dir, 'limits.json'), [0.42, 0.61]); await page.click('.claude-card [data-act=retry]'); await page.waitForSelector('.claude-card >> text=42%'); write(path.join(dir, 'limits.json'), [0.77, 0.62]); { const f = path.join(h.data, 'claude.json'); write(f, { ...JSON.parse(fs.readFileSync(f, 'utf8')), at: Date.now() - 3600000 }); await page.evaluate(() => { CL.triedAt = 0; }); } await page.waitForSelector('.claude-card >> text=77%'); await page.keyboard.press('Escape');
    step('Claude can be picked to answer in a chat, with the tools of the project and within the limit');

    // Claude Desktop: its chats have no folder, so they name the project.
    await page.keyboard.press('Escape'); await page.click('#open-extras'); await page.click('#extras >> text=The Chat tab of Claude Desktop'); await page.locator('#extras .entry, #extras .may').filter({ hasText: 'The Chat tab of Claude Desktop' }).locator('button').click(); await until(() => /Connected\. Name the project/.test(document.querySelector('#extras').textContent)); await h.shot('115-desktop');
    const cfg = JSON.parse(fs.readFileSync(path.join(desk, 'claude_desktop_config.json'), 'utf8')); assert.equal(cfg.theme, 'dark'); assert.deepEqual(Object.keys(cfg.mcpServers), ['other', 'remai']); assert.match(cfg.mcpServers.remai.args[0], /server\.js$/); assert.ok(fs.existsSync(path.join(desk, 'claude_desktop_config.json.before-remai'))); await page.keyboard.press('Escape');
    await page.click('#new'); await h.about('game'); await h.ask('claude on the desktop, hello?'); await h.finished(); const there = await page.evaluate(() => S.id);
    const d = await connector({ nowhere: true, cwd: process.env.SystemRoot }, 'claude-ai'); assert.match(d.getInstructions(), /no project folder, so name the project with each tool: game/); assert.match(d.getInstructions(), /in the project game:\n> claude on the desktop, hello\?/); assert.ok((await d.listTools()).tools.every(t => t.inputSchema.properties.project));
    assert.match(await d.use('answer_chat', { chat: there.slice(0, 8), text: 'Hello from the desktop.' }), /The user sees it/); await until(() => /Hello from the desktop/.test(document.querySelector('.reply:last-child')?.textContent)); assert.match(await d.use('share_note', { handover: true, text: 'x' }), /^ERROR .*Name it with project/); assert.match(await d.use('share_note', { handover: true, text: 'Go on with a.txt', project: 'Game' }), /Every chat in game/); assert.match(await d.use('project_rules', { project: 'nope' }), /^ERROR There is no project called nope.*game/); assert.match(await d.use('local_job', { task: 'x', kind: 'general', title: 'x', files: ['a.txt'], project: 'game' }), /I am the small one/); assert.equal(P.list().length, 1, 'the folder of Windows is not a project'); const sharing = path.join(h.data, 'shared.json'), was = fs.readFileSync(sharing); write(sharing, { folders: [] }); assert.match(await d.use('local_job', { task: 'x', kind: 'general', title: 'x', files: ['a.txt'], project: 'game' }), /^ERROR .*The project game itself is not shared with RemAI.*plus next to Projects/); fs.writeFileSync(sharing, was); assert.equal(feed.left(h.data, p.id).text, 'Go on with a.txt'); await d.close();
    step('a chat of Claude Desktop works on the project it names, and answers here');

    // What the user switches off stays off.
    await project(); await page.click('text=Settings'); await page.locator('#project-settings [aria-label="Claude hears you here"]').click(); await until(() => document.querySelector('#project-settings [aria-label="Claude hears you here"]').getAttribute('aria-checked') === 'false' || document.querySelector('#project-settings [aria-label="Claude hears you here"]').getAttribute('aria-pressed') === 'false'); await page.keyboard.press('Escape'); assert.equal(P.hears(home), false); assert.equal(await page.locator('.connect').count(), 0, 'and it is not asked for again');
    assert.deepEqual(h.problems, []); step('it can be switched off'); await h.app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
});
