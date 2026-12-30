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

const asked = [],
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const json = o => res.end(JSON.stringify(o));
    if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
    if (req.url === '/api/ps') return json({ models: [] });
    if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
    if (req.url !== '/api/chat') return json({ version: 'test', done: true });
    asked.push(JSON.parse(body));
    res.write(JSON.stringify({ message: { role: 'assistant', content: 'I am the small one.' }, done: false }) + '\n');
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

server.listen(0, '127.0.0.1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    desk = path.join(dir, 'desktop'),
    url = `http://127.0.0.1:${server.address().port}`,
    write = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
  fs.mkdirSync(path.join(home, '.git', 'info'), { recursive: true });
  fs.writeFileSync(path.join(home, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(home, 'a.txt'), 'one\n');
  fs.mkdirSync(desk);
  write(path.join(desk, 'claude_desktop_config.json'), { theme: 'dark', mcpServers: { other: { command: 'x' } } });
  fs.mkdirSync(path.join(home, '.claude'));
  write(path.join(home, '.claude', 'settings.local.json'), {
    permissions: { allow: ['Read'] },
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] }
  });
  const env = {
      REMAI_OLLAMA: url,
      REMAI_CATALOG: url,
      REMAI_REGISTRY: url,
      REMAI_GITHUB: url,
      REMAI_CLAUDE_HOME: dir,
      REMAI_DESKTOP: desk,
      REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"`
    },
    h = harness(env),
    bridge = f => path.join(__dirname, '..', 'bridge', f);
  const { Projects } = require('../lib/projects'),
    feed = require('../lib/feed'),
    P = new Projects(h.data),
    p = P.add(home, true);
  write(path.join(h.data, 'shared.json'), { folders: [home] });
  write(path.join(h.data, 'settings.json'), { model: 'tool:1b' });
  write(path.join(dir, '.claude.json'), { projects: { [home]: { mcpServers: { remai: { command: 'node' } } } } });
  // What Claude Code does: it starts the program of a hook and hands over what happens.
  const hook = (event, session = 's1', args = [], more = {}) => {
    const c = spawn(process.execPath, [bridge('hear.js'), ...args], {
      env: { ...process.env, ...env, REMAI_DATA: h.data, CLAUDE_CODE_ENTRYPOINT: 'cli', ...more.env },
      windowsHide: true
    });
    let out = '',
      err = '';
    c.stdout.on('data', d => {
      out += d;
    });
    c.stderr.on('data', d => {
      err += d;
    });
    c.stdin.end(JSON.stringify({ session_id: session, cwd: path.join(home, 'src'), hook_event_name: event, ...more.input }));
    c.end = new Promise(ok => c.on('close', code => ok({ code, out, err, said: out && JSON.parse(out) })));
    return c;
  };
  const connector = async (more, name = 'claude-code') => {
    const c = new Client({ name, version: '1' }),
      e = { ...process.env, ...env, REMAI_DATA: h.data, ...more.env };
    if (more.nowhere) {
      delete e.CLAUDE_PROJECT_DIR;
      delete e.CLAUDE_CODE_SESSION_ID;
    }
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [bridge('server.js')], env: e, cwd: more.cwd }));
    c.use = async (n, a = {}) => {
      const r = await c.callTool({ name: n, arguments: a });
      return (r.isError ? 'ERROR ' : '') + r.content[0].text;
    };
    return c;
  };
  h.run(async () => {
    const page = await h.start(),
      { until, step } = h,
      tag = () => page.textContent('#shared'),
      tagIs = t => until(t => !document.querySelector('#shared').hidden && document.querySelector('#shared').textContent === t, t),
      project = async () => {
        await page.click('#home');
        await page.locator('#list .project button').first().click();
        await until(() => /Your chats|No work yet/.test(document.querySelector('#page').textContent));
      };
    await until(() => document.querySelector('#model-name').textContent === 'tool:1b');

    // The connection is added next to what is there, and hidden from git.
    await project();
    await page.click('text=Update the connection');
    await until(() => /Connected\. Start a session/.test(document.querySelector('#page').textContent));
    assert.equal(await page.locator('.connect').count(), 0);
    await h.shot('110-connected');
    const setup = () => JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.local.json'), 'utf8'));
    let s = setup();
    assert.deepEqual(s.permissions, { allow: ['Read'] });
    assert.equal(s.hooks.Stop[0].hooks[0].command, 'mine');
    assert.equal(s.hooks.Stop[1].hooks[1].asyncRewake, true);
    assert.match(s.hooks.SessionStart[0].hooks[0].args[0], /bridge.hear\.js$/);
    assert.match(fs.readFileSync(path.join(home, '.git', 'info', 'exclude'), 'utf8'), /^\.claude\/settings\.local\.json$/m);
    P.hear(home);
    assert.equal(setup().hooks.Stop.length, 2, 'twice is the same as once');
    step('Connect Claude adds to the settings of the folder and leaves the rest alone');

    // The user names Claude. A session that is open and idle wakes up, answers, and the answer is in the chat.
    const waits = hook('Stop', 's1', ['wait']);
    await until(() => true);
    await new Promise(r => setTimeout(r, 700));
    await page.click('#new');
    await h.about('game');
    await page.fill('#input', 'Hello claude, should prices be round?');
    assert.match(await page.textContent('#foot'), /This goes to tool:1b\. Claude Code gets it too\./);
    await page.fill('#input', '');
    await h.ask('Hello claude, should prices be round?');
    await h.finished();
    let w = await waits.end;
    assert.equal(w.code, 2);
    assert.match(w.err, /The user wrote to you in RemAI.*> Hello claude, should prices be round\?.*answer_chat/s);
    const id = await page.evaluate(() => app.get().id);
    assert.ok(w.err.includes(id.slice(0, 8)));
    await tagIs('Claude got your message');
    await h.shot('111-got');
    assert.match(asked.at(-1).messages[0].content, /You are not Claude and cannot speak for it/);
    const c = await connector({ env: { CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: 's1' } });
    assert.ok(!/wrote to you/.test(c.getInstructions()), 'the hook says it, so the start does not');
    assert.match(await c.use('answer_chat', { chat: '00000000', text: 'x' }), /^ERROR There is no shared chat/);
    assert.match(await c.use('answer_chat', { chat: id.slice(0, 8), text: 'Yes, to **whole** cents.' }), /The user sees it/);
    await until(() => /Yes, to whole cents\./.test(document.querySelector('.reply:last-child')?.textContent));
    await tagIs('Claude answered');
    assert.equal(fs.readdirSync(path.join(h.data, 'answers')).length, 0);
    await h.shot('112-answered');
    assert.equal((await hook('UserPromptSubmit', 's2').end).out, '', 'what is answered is not told again');
    await h.ask('Thanks. And you?');
    await h.finished();
    assert.ok(
      asked.at(-1).messages.some(m => /whole\*\* cents/.test(m.content)),
      'the next model knows what Claude said'
    );
    step('an open session hears a message that names Claude, and its answer stands in the chat');

    // While Claude works, at its next message, and only once for a session.
    await page.click('#new');
    await h.about('game');
    await h.ask('What is in a.txt?');
    await h.finished();
    await tagIs('Shared with Claude');
    assert.equal((await hook('Stop', 's3').end).out, '', 'ordinary work does not hold Claude up');
    let r = await hook('UserPromptSubmit', 's3').end;
    assert.match(r.said.hookSpecificOutput.additionalContext, /also worked in RemAI without you: .*"What is in a\.txt\?"/);
    await tagIs('Claude was told');
    assert.equal((await hook('UserPromptSubmit', 's4').end).out, '', 'ordinary work is told to one session');
    await h.ask('Claude, please look at a.txt');
    await h.finished();
    r = await hook('Stop', 's3').end;
    assert.equal(r.said.decision, 'block');
    assert.match(r.said.reason, /> Claude, please look at a\.txt/);
    assert.equal((await hook('Stop', 's3').end).out, '');
    assert.equal((await hook('Stop', 's5', [], { input: { stop_hook_active: true } }).end).out, '', 'it never goes round in circles');
    assert.match(
      (await hook('SessionStart', 's5').end).said.hookSpecificOutput.additionalContext,
      /look at a\.txt/,
      'nobody answered, so the next session gets it too'
    );
    const chat = await page.evaluate(() => app.get().id);
    await c.use('shared_chats', { id: chat.slice(0, 8) });
    await tagIs('Claude read it');
    assert.equal((await hook('SessionStart', 's6', [], { input: { cwd: dir } }).end).out, '', 'nothing outside of the project');
    const one = hook('Stop', 's7', ['wait'], { env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } });
    assert.equal((await one.end).code, 0);
    const first = hook('Stop', 's8', ['wait']);
    await new Promise(r => setTimeout(r, 600));
    const second = hook('Stop', 's8', ['wait']);
    assert.equal((await first.end).code, 0, 'one waits for each session');
    second.kill();
    await c.close();
    step('a message reaches Claude at the end of a turn and with the next one, and never twice');

    const job = crypto.randomUUID();
    fs.mkdirSync(path.join(h.data, 'jobs'), { recursive: true });
    write(path.join(h.data, 'jobs', `${job}.json`), {
      id: job,
      title: 'Nightly review',
      from: { folder: home },
      wish: { timed: 't1' },
      askedAt: Date.now(),
      over: Date.now(),
      result: {}
    });
    assert.match(
      (await hook('UserPromptSubmit', 's3').end).said.hookSpecificOutput.additionalContext,
      new RegExp(`Nightly review, job ${job.slice(0, 8)}`)
    );
    assert.equal((await hook('UserPromptSubmit', 's3').end).out, '');
    fs.rmSync(path.join(h.data, 'jobs', `${job}.json`));

    // Without the hooks it comes along with the result of any tool.
    P.hear(home, false);
    assert.deepEqual(setup().hooks, { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] });
    await h.ask('claude, one more thing');
    await h.finished();
    const old = await connector({ env: { CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: 's9' } });
    assert.match(old.getInstructions(), /The user wrote to you in RemAI/);
    assert.match(await old.use('follow_job'), /There are no jobs\.\n\n---\nThe user wrote to you.*one more thing/s);
    assert.equal(await old.use('follow_job'), 'There are no jobs.');
    await old.close();
    P.hear(home);
    step('an older connection gets it with the result of a tool');

    // A conversation that is open in Claude is picked, and gets the message instead of a model. The other one hears nothing.
    fs.mkdirSync(path.join(dir, '.claude', 'sessions'), { recursive: true });
    const live = (pid, sessionId, name, more) =>
      write(path.join(dir, '.claude', 'sessions', pid + '.json'), {
        pid,
        sessionId,
        cwd: home,
        name,
        startedAt: Date.now() + 5000,
        updatedAt: Date.now(),
        entrypoint: 'claude-desktop',
        status: 'idle',
        ...more
      });
    live(process.pid, 'plan-1', 'Plan the game');
    live(process.ppid, 'art-1', 'Draw the art');
    write(path.join(dir, '.claude', 'sessions', '999999.json'), { pid: 999999, sessionId: 'gone-1', cwd: home, name: 'Long gone' });
    await project();
    await page.evaluate(() => app.loadProjects());
    await until(() => document.querySelectorAll('.talk').length === 2);
    assert.match(await page.textContent('.talks'), /Plan the game.*Open now.*Draw the art|Draw the art.*Open now.*Plan the game/s);
    assert.ok(!/Long gone/.test(await page.textContent('.talks')));
    assert.ok(
      await page.evaluate(
        () =>
          document.querySelector('.talks').getBoundingClientRect().bottom <=
          document.querySelector('.work-head').getBoundingClientRect().top
      ),
      'above the work'
    );
    await h.shot('116-talks');
    await page.click('#page >> text=New chat');
    await page.click('#model');
    assert.ok(!/Plan the game|Draw the art/.test(await page.textContent('#models')), 'the menu has only models');
    await page.keyboard.press('Escape');
    const toPlan = async () => {
      await project();
      await page.locator('.talk', { hasText: 'Plan the game' }).click();
      await until(() => /Plan the game/.test(document.querySelector('#writes-to')?.textContent));
    };
    for (const s of ['art-1', 'plan-1']) await hook('UserPromptSubmit', s).end; // what was open before
    const none = asked.length;
    await toPlan();
    assert.equal(await page.locator('#model').count(), 0);
    assert.ok(
      await page.evaluate(() => {
        const c = document.querySelector('#composer').getBoundingClientRect();
        return ['#writes-to', '#send'].every(q => {
          const r = document.querySelector(q).getBoundingClientRect();
          return r.left > c.left && r.right < c.right;
        });
      }),
      'all of it is inside the box'
    );
    assert.equal(await page.textContent('#project-name'), 'game');
    assert.match(await page.textContent('#foot'), /This goes to “Plan the game” in Claude, which reads it at once/);
    await page.fill('#input', 'Please add shields');
    await page.keyboard.press('Enter');
    await until(() => /“Plan the game” gets it in a moment/.test(document.querySelector('.sent')?.textContent));
    await h.shot('117-sent');
    assert.equal(asked.length, none, 'no model was asked');
    assert.ok(await page.evaluate(() => !document.querySelector('#send.stop')));
    assert.equal((await hook('Stop', 'art-1').end).out, '');
    r = await hook('Stop', 'plan-1').end;
    assert.match(r.said.reason, /> Please add shields/);
    await tagIs('Claude got your message');
    const plan = await connector({ env: { CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: 'plan-1' } }),
      it = await page.evaluate(() => app.get().id);
    await plan.use('answer_chat', { chat: it.slice(0, 8), text: 'Shields are in.' });
    await until(() => /Shields are in/.test(document.querySelector('.reply:last-child')?.textContent));
    assert.equal(await page.locator('.sent').count(), 0);
    // Naming Claude goes to one of the open ones only, or to the one that was chosen, by the user or from Claude.
    await toPlan();
    assert.equal(await page.evaluate(() => app.get().id), it, 'the same chat goes on');
    await page.click('#writes-to');
    await page.waitForSelector('#model');
    assert.equal(await page.textContent('#model-name'), 'tool:1b');
    await h.ask('claude, one of you?');
    await h.finished();
    assert.match((await hook('Stop', 'art-1').end).said.reason, /one of you/);
    assert.equal((await hook('Stop', 'plan-1').end).out, '', 'the other one has it already');
    assert.match(await plan.use('link_project'), /project game in RemAI.*whichever conversation is open/);
    assert.match(await plan.use('link_project', { here: true }), /comes to this conversation/);
    assert.equal(P.list()[0].talk, 'plan-1');
    await h.ask('claude, and now?');
    await h.finished();
    assert.equal((await hook('Stop', 'art-1').end).out, '');
    assert.match((await hook('Stop', 'plan-1').end).said.reason, /and now\?/);
    step('a message goes straight to a conversation that is open in Claude, and its answer comes back');

    // A thread of a project in Claude Desktop says in its first message which project that is.
    await project();
    assert.ok(!/Claude project/.test(await page.textContent('#page')), 'nothing is said without one');
    const records = path.join(dir, '.claude', 'projects', home.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(records, { recursive: true });
    const wake = `<wake reason="mention" current-time="x">\n  <project id="chan_01Game" type="project">\n<message>Build it</message></project></wake>`;
    write(path.join(records, 'other-1.jsonl'), {
      type: 'user',
      message: { role: 'user', content: 'Look at this: ' + wake.replace('01Game', '01Quoted') }
    });
    fs.writeFileSync(
      path.join(records, 'plan-1.jsonl'),
      [
        { type: 'user', message: { role: 'user', content: wake } },
        { type: 'system', content: 'Project: "Untitled game" (id: `chan_01Game`)' }
      ]
        .map(l => JSON.stringify(l))
        .join('\n')
    );
    await page.click('#home');
    await page.evaluate(() => app.loadProjects());
    await project();
    await until(() => /Claude project: Untitled game.*goes only to “Plan the game”/.test(document.querySelector('#page').textContent));
    await page.click('text=Send to the main chat');
    await until(() => /is passed on to its main chat\./.test(document.querySelector('#page').textContent));
    assert.equal(P.list()[0].talk, undefined);
    await h.shot('118-leads');
    await h.shot('118-leads-light', 'light');
    await page.evaluate(() => {
      window.opened = [];
      remai.onEvent(e => e.type === 'open-url' && opened.push(e.url));
    });
    await page.click('[aria-label="Open Untitled game in Claude"]');
    await until(() => opened.length);
    assert.deepEqual(await page.evaluate(() => opened), ['claude://claude.ai/code/project/chan_01Game']);
    await page.click('#page >> text=New chat');
    await page.fill('#input', 'claude, more shields');
    assert.match(await page.textContent('#foot'), /passes it on to the main chat of Untitled game/);
    await page.fill('#input', '');
    await h.ask('claude, more shields');
    await h.finished();
    r = await hook('Stop', 'plan-1').end;
    assert.match(r.said.reason, /> claude, more shields.*thread of the user's Claude project "Untitled game".*@parent/s);
    {
      // straight to the main chat, picked in the list of models or on the page of the project
      await page.evaluate(() => app.loadProjects());
      await page.click('#model');
      await page.click('#models .pick >> text=Untitled game in Claude');
      assert.match(await page.textContent('#foot'), /^This goes to the main chat of your Claude project Untitled game/);
      await page.click('#writes-to');
      await page.click('#model');
      await h.shot('119-lead-menu');
      await page.keyboard.press('Escape');
      await project();
      await page.click('#page >> text=Write to it');
      await until(() => document.querySelector('#writes-to')?.textContent === 'Untitled game');
      await h.shot('119-lead');
      const n = asked.length;
      await page.fill('#input', 'Where does this land?');
      await page.keyboard.press('Enter');
      await until(() => /Waiting for Claude/.test(document.body.innerText));
      assert.equal(asked.length, n, 'no model of this PC was asked');
      const no = await hook('Stop', 'art-1').end;
      assert.ok(!/Where does this land/.test(no.said?.reason || ''), 'only a thread of that project takes it');
      r = await hook('Stop', 'plan-1').end;
      assert.match(r.said.reason, /> Where does this land\?.*@parent/s);
      await project();
      await page.click('#page >> text=New chat');
    }
    await h.ask('claude, and swords');
    await h.finished();
    fs.rmSync(path.join(dir, '.claude', 'sessions', process.pid + '.json'));
    r = await hook('Stop', 'art-1').end;
    assert.match(r.said.reason, /and swords/);
    assert.ok(!/@parent/.test(r.said.reason), 'a conversation outside of the project cannot reach it');
    await plan.close();
    fs.rmSync(path.join(dir, '.claude', 'sessions'), { recursive: true });
    step('the project in Claude Desktop is found by itself, opens with one press, and gets what is written to Claude');

    // Claude picked for the answer.
    write(path.join(dir, 'claude-script.json'), [
      {
        mute: true,
        use: [
          ['read_file', { path: 'a.txt' }],
          ['read_file', { path: 'a.txt' }]
        ],
        say: 'It says one.',
        five: 0.2,
        week: 0.3
      },
      { five: 0.95, late: true }
    ]);
    await project();
    await page.click('text=Ask Claude');
    await until(() => document.querySelector('#model-name').textContent === 'Claude');
    assert.match(
      await page.textContent('#foot'),
      /on your Claude plan, and not in your Claude project Untitled game\. It can look into game, and what it reads leaves this PC/
    );
    await h.shot('113-ask-claude');
    const n = asked.length;
    await h.ask('What does it say?');
    await h.finished();
    assert.match(await page.textContent('.reply:last-child'), /It says one\./);
    assert.equal(asked.length, n, 'no model of this PC was asked');
    await tagIs('Claude answered');
    await h.shot('114-claude-here');
    assert.equal((await page.locator('.reply:last-child .parts > *, .reply:last-child .step').count()) > 0, true);
    {
      const was = await page.evaluate(() => {
        const c = app.get().chat,
          last = c.messages.at(-1),
          bad = {
            ...last,
            get parts() {
              throw new Error('a part that cannot be drawn');
            }
          };
        window.was = c;
        app.set({ chat: { ...c, messages: [...c.messages.slice(0, -1), bad] } });
      });
      await until(() => /This reply cannot be shown/.test(document.querySelector('#thread')?.innerText || document.body.innerText));
      assert.ok(await page.locator('#input').isVisible(), 'the rest of the window stays');
      await until(() => true);
      assert.match(fs.readFileSync(path.join(h.data, 'errors.txt'), 'utf8'), /a part that cannot be drawn/);
      await page.evaluate(() => app.set({ chat: window.was }));
      await until(() => /It says one\./.test(document.body.innerText));
      h.problems.splice(0);
    }
    const seen = fs.readFileSync(path.join(dir, 'claude-seen.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).at(-1);
    assert.equal(seen.task, 'What does it say?');
    assert.match(seen.system, /You are Claude, and the user asked you from inside RemAI/);
    assert.ok(!/You are not Claude/.test(seen.system));
    assert.match(seen.results[0][0], /one/);
    assert.ok(seen.tools.includes('edit_file') && seen.tools.includes('start_work'));
    assert.equal(await page.evaluate(async () => (await remai.settings()).model), 'tool:1b', 'jobs never use it as the usual model');
    await page.keyboard.press('Control+i');
    await page.waitForSelector('#panel:not([hidden])');
    await page.keyboard.press('Control+i');
    {
      // It is one conversation of Claude Code in the folder of the project, which goes on in Claude Desktop and with the next message.
      const all = () => fs.readFileSync(path.join(dir, 'claude-seen.jsonl'), 'utf8').trim().split('\n').map(JSON.parse),
        arg = (s, n) => s.args[s.args.indexOf(n) + 1],
        same = d => fs.realpathSync(d).toLowerCase(),
        id = arg(seen, '--session-id');
      assert.equal(same(seen.folder), same(home));
      assert.equal(arg(seen, '--name'), 'What does it say');
      assert.ok(!seen.args.includes('--effort') && !seen.args.includes('--no-session-persistence'));
      await page.click('#in-claude');
      for (let i = 0; i < 60 && !fs.existsSync(path.join(dir, 'desktop.json')); i++) await new Promise(r => setTimeout(r, 100));
      const d = JSON.parse(fs.readFileSync(path.join(dir, 'desktop.json'), 'utf8'));
      assert.deepEqual(d.args, ['--desktop', '--resume', id]);
      assert.equal(same(d.folder), same(home));
      write(path.join(dir, 'claude-script.json'), [{ say: 'Still one.' }, { say: 'And again.', gone: true }, { five: 0.95, late: true }]);
      await h.think('Very high');
      assert.equal(await page.textContent('#think-level'), 'Very high');
      await h.ask('Sure?');
      await h.finished();
      let s = all().at(-1);
      assert.equal(arg(s, '--resume'), id);
      assert.equal(arg(s, '--effort'), 'xhigh');
      assert.equal(s.task, 'Sure?', 'it knows the rest');
      await h.think('Usual');
      await h.ask('Really?');
      await h.finished();
      s = all().at(-1);
      assert.notEqual(arg(s, '--session-id'), id);
      assert.match(
        s.task,
        /This chat so far:.*It says one\..*The user now writes:\n\nReally\?/s,
        'a conversation that is gone begins anew with all of it'
      );
    }
    await h.ask('And now?');
    await until(() => /limit of Claude is used, so it was not asked/.test(document.querySelector('.reply:last-child').textContent));
    await h.model(1);
    await h.ask('You then');
    await h.finished();
    assert.match(await page.textContent('.reply:last-child'), /I am the small one/);
    assert.ok(asked.at(-1).messages.some(m => m.content === 'It says one.'));
    write(path.join(dir, 'auth.json'), { loggedIn: false });
    await page.click('#new');
    await page.click('#model');
    await page.click('#models .pickrow:has(b:text-is("Claude"))');
    await page.waitForSelector('.claude-card >> text=It is installed. Sign in once');
    assert.equal(await page.textContent('#model-name'), 'tool:1b');
    await h.shot('114-set-up');
    await page.click('.claude-card button');
    await page.waitForSelector('.claude-card >> text=Connected, on your Claude plan', { timeout: 9000 });
    // How much is used is asked of Claude by a press, and by itself when the numbers are old.
    write(path.join(dir, 'limits.json'), [0.42, 0.61]);
    await page.click('.claude-card [data-act=retry]');
    await page.waitForSelector('.claude-card >> text=42%');
    write(path.join(dir, 'limits.json'), [0.77, 0.62]);
    {
      const f = path.join(h.data, 'claude.json');
      write(f, { ...JSON.parse(fs.readFileSync(f, 'utf8')), at: Date.now() - 3600000 });
      await page.evaluate(() => app.set(s => ({ claude: { ...s.claude, triedAt: 0 } })));
    }
    await page.waitForSelector('.claude-card >> text=77%');
    await page.keyboard.press('Escape');
    step('Claude can be picked to answer in a chat, with the tools of the project and within the limit');

    // Claude Desktop: its chats have no folder, so they name the project.
    await page.keyboard.press('Escape');
    await page.click('#open-extras');
    await page.click('#extras >> text=The Chat tab of Claude Desktop');
    await page.locator('#extras .entry, #extras .may').filter({ hasText: 'The Chat tab of Claude Desktop' }).locator('button').click();
    await until(() => /Connected\. Name the project/.test(document.querySelector('#extras').textContent));
    await h.shot('115-desktop');
    const cfg = JSON.parse(fs.readFileSync(path.join(desk, 'claude_desktop_config.json'), 'utf8'));
    assert.equal(cfg.theme, 'dark');
    assert.deepEqual(Object.keys(cfg.mcpServers), ['other', 'remai']);
    assert.match(cfg.mcpServers.remai.args[0], /server\.js$/);
    assert.ok(fs.existsSync(path.join(desk, 'claude_desktop_config.json.before-remai')));
    await page.keyboard.press('Escape');
    await page.click('#new');
    await h.about('game');
    await h.ask('claude on the desktop, hello?');
    await h.finished();
    const there = await page.evaluate(() => app.get().id);
    const d = await connector({ nowhere: true, cwd: process.env.SystemRoot }, 'claude-ai');
    assert.match(d.getInstructions(), /no project folder, so name the project with each tool: game/);
    assert.match(d.getInstructions(), /in the project game:\n> claude on the desktop, hello\?/);
    assert.ok((await d.listTools()).tools.every(t => t.inputSchema.properties.project));
    assert.match(await d.use('answer_chat', { chat: there.slice(0, 8), text: 'Hello from the desktop.' }), /The user sees it/);
    await until(() => /Hello from the desktop/.test(document.querySelector('.reply:last-child')?.textContent));
    assert.match(await d.use('share_note', { handover: true, text: 'x' }), /^ERROR .*Name it with project/);
    assert.match(await d.use('share_note', { handover: true, text: 'Go on with a.txt', project: 'Game' }), /Every chat in game/);
    assert.match(await d.use('project_rules', { project: 'nope' }), /^ERROR There is no project called nope.*game/);
    assert.match(
      await d.use('local_job', { task: 'x', kind: 'general', title: 'x', files: ['a.txt'], project: 'game' }),
      /I am the small one/
    );
    assert.equal(P.list().length, 1, 'the folder of Windows is not a project');
    const sharing = path.join(h.data, 'shared.json'),
      was = fs.readFileSync(sharing);
    write(sharing, { folders: [] });
    assert.match(
      await d.use('local_job', { task: 'x', kind: 'general', title: 'x', files: ['a.txt'], project: 'game' }),
      /^ERROR .*The project game itself is not shared with RemAI.*plus next to Projects/
    );
    fs.writeFileSync(sharing, was);
    assert.equal(feed.left(h.data, p.id).text, 'Go on with a.txt');
    await d.close();
    step('a chat of Claude Desktop works on the project it names, and answers here');

    // That Claude gets the messages is part of the connection, so there is no switch for it. An old connection is updated with one press.
    await project();
    await page.click('text=Settings');
    await until(() => document.querySelector('.claude-line'));
    assert.ok(!/hears you|connection is old/i.test(await page.textContent('#project-settings')));
    await page.keyboard.press('Escape');
    P.hear(home, false);
    await page.evaluate(() => app.loadProjects());
    await page.click('text=Settings');
    await until(() => /The connection is old/.test(document.querySelector('#project-settings').textContent));
    await page.locator('#project-settings >> text=Update the connection').click();
    await until(() => !/The connection is old/.test(document.querySelector('#project-settings').textContent));
    assert.ok(P.hears(home));
    assert.deepEqual(h.problems, []);
    step('getting the messages is part of the connection');
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
});
