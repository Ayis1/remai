// The way between RemAI and the real Claude Code, in a throwaway project and with the
// app open. A stand-in plays the local model, so the graphics card is not needed. It
// uses the Claude plan of whoever is signed in, a few cents worth.
// Usage: node tests/real-claude.js [model of Claude, sonnet unless given]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');
const { plain } = require('../lib/claude');
const { Projects } = require('../lib/projects');
const model = process.argv[2] || 'sonnet';
process.argv.length = 2;
const { harness } = require('./harness');

const server = http.createServer(async (req, res) => {
  for await (const c of req) void c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  res.write(JSON.stringify({ message: { role: 'assistant', content: 'I am the local model here.' }, done: false }) + '\n');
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
    home = path.join(dir, 'shop');
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'price.js'), 'exports.price = n => n * 1.25;\n');
  fs.writeFileSync(path.join(home, 'README.md'), '# Shop\nA small shop.\n');
  const h = harness({
      REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`,
      REMAI_CLAUDE: 'claude',
      REMAI_CLAUDE_HOME: require('os').homedir()
    }),
    P = new Projects(h.data),
    p = P.add(home, true);
  P.hear(home);
  P.setClaude(p.id, { on: true, limit: 100 });
  fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
  fs.writeFileSync(path.join(h.data, 'settings.json'), JSON.stringify({ model: 'tool:1b' }));
  // A session of Claude Code the way "Connect Claude" sets it up. It stays open, as in a terminal.
  const open = first => {
    const cfg = path.join(dir, 'mcp.json');
    fs.writeFileSync(
      cfg,
      JSON.stringify({
        mcpServers: { remai: { command: 'node', args: [path.join(__dirname, '..', 'bridge', 'server.js')], env: { REMAI_DATA: h.data } } }
      })
    );
    const env = {
      ...Object.fromEntries(Object.entries(plain()).filter(([k]) => !/ENABLE_TOOL|CLAUDE_CODE_/.test(k))),
      REMAI_DATA: h.data,
      REMAI_WAIT: '1'
    };
    const q = spawn(
        `claude -p --input-format stream-json --output-format stream-json --verbose --strict-mcp-config --mcp-config "${cfg}" --allowedTools "mcp__remai,Read,Glob,Edit" --max-turns 14 --no-session-persistence --model ${model}`,
        { cwd: home, shell: true, env }
      ),
      s = { turns: [], used: [] };
    let rest = '',
      next = null;
    q.stdout.on('data', d => {
      rest += d;
      const all = rest.split('\n');
      rest = all.pop();
      for (const l of all) {
        let m;
        try {
          m = JSON.parse(l);
        } catch {
          continue;
        }
        s.id ||= m.session_id;
        if (m.type === 'assistant')
          for (const b of m.message.content)
            if (b.type === 'tool_use') {
              s.used.push(b.name);
              s.onUse?.(b.name);
            }
        if (m.type === 'result') {
          s.turns.push(m.result);
          next?.();
        }
      }
    });
    s.turn = n =>
      new Promise((ok, no) => {
        const t = setTimeout(() => no(new Error(`Claude did not finish turn ${n}`)), 90000),
          look = () => {
            if (s.turns.length >= n) {
              clearTimeout(t);
              ok(s.turns[n - 1]);
            }
          };
        next = look;
        look();
      });
    s.end = () =>
      new Promise(ok => {
        q.on('close', ok);
        q.stdin.end();
      });
    q.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: first } }) + '\n');
    return s;
  };
  h.run(async () => {
    const page = await h.start(),
      { until, step } = h,
      say = (...a) => console.log('   ', ...a),
      last = () => page.textContent('.reply:last-child .md.text'),
      answered = ms => until(() => document.querySelector('#shared').textContent === 'Claude answered', null, ms);
    await until(() => document.querySelector('#model-name').textContent === 'tool:1b');

    // Picked in the chat, and a session that sits idle meanwhile.
    const idle = open('What does price.js do? One sentence.');
    await page.locator('#list .project button').first().click();
    await page.click('text=Ask Claude');
    await until(() => document.querySelector('#model-name').textContent === 'Claude');
    await h.ask('Which factor does price.js use? Look, and answer with the number only.');
    await h.finished(90000);
    assert.match(await last(), /1\.25/);
    assert.ok(await page.locator('.reply .step, .reply [class*=tool]').count(), 'it looked into the file');
    await h.shot('real-claude-picked');
    say(await last());
    step('the real Claude answers in a chat, and can look into the project');
    await h.think('Low');
    await h.ask('And which word did I use for that number in my first message? One word.');
    await h.finished(90000);
    assert.match(await last(), /factor/i);
    say(await last());
    step('a second question goes on in the same conversation, with a level of thinking');
    await h.model(1);
    await h.ask('And what do you think?');
    await h.finished();
    assert.match(await last(), /local model/);
    await page.click('#model');
    await page.click('#models .pickrow:has(b:text-is("Claude"))');
    await h.ask('What did the other one just say? Quote it.');
    await h.finished(90000);
    assert.match(await last(), /local model/);
    step('Claude hears what a local model said in between');
    await page.click('#open-models');
    await page.waitForSelector('.claude-card >> text=Connected, on your');
    await page.click('.claude-card [data-act=retry]');
    await until(() => /5 hours\d+%This week\d+%As Claude said at/.test(document.querySelector('.claude-card').textContent), null, 20000);
    say((await page.textContent('.claude-card')).slice(0, 300));
    await h.shot('real-claude-card');
    await page.keyboard.press('Escape');
    step('how much of the plan is used comes from Claude itself');

    await h.model(1);
    await idle.turn(1);
    await new Promise(r => setTimeout(r, 2500));
    const from = Date.now();
    await page.click('#new');
    await h.about('shop');
    await h.ask('just saying hello to claude, claude if you can read this please answer: should the price be rounded to whole cents?');
    await h.finished();
    await answered(90000);
    say(`${Math.round((Date.now() - from) / 1000)} s:`, await last());
    assert.ok(idle.used.includes('mcp__remai__answer_chat'));
    await h.shot('real-claude-woken');
    step('an open, idle session of the real Claude Code wakes up and answers in the chat');
    await idle.turn(2);

    // Written to that conversation itself, with no word of Claude in it.
    await new Promise(r => setTimeout(r, 2500));
    await page.click('#new');
    const put = await page.evaluate(
      async ([to, project]) =>
        (
          await remai.send({
            id: null,
            model: 'claude:' + to,
            project,
            text: 'Which file did you look at in your very first turn? Only its name.',
            title: 'To the open one'
          })
        ).id,
      [idle.id, p.id]
    );
    await until(() => document.querySelector('#list'));
    const answer = () => page.evaluate(id => remai.open(id).then(c => c.messages.filter(m => m.role === 'assistant').at(-1)?.content), put);
    for (let i = 0; i < 90 && !(await answer()); i++) await new Promise(r => setTimeout(r, 1000));
    say(await answer());
    assert.match((await answer()) || '', /price\.js/);
    step('a message goes straight to a conversation that is open, which remembers what it did');
    await idle.turn(3);
    await idle.end();

    // While it works, and with a new one.
    await page.click('#new');
    await h.about('shop');
    const busy = open('Add a function vat(n) to price.js that gives only the tax part, and mention it in README.md.');
    await new Promise(ok => {
      busy.onUse = ok;
    });
    await h.ask('Claude, which name do you give the new function?');
    await h.finished();
    await answered(120000);
    say(await last());
    assert.match(await last(), /vat/i);
    step('one that is at work answers at the end of its turn');
    await busy.turn(1);
    await busy.end();
    await page.click('#new');
    await h.about('shop');
    await h.ask('Hello Claude, what is this project? One sentence.');
    await h.finished();
    const late = open('Is there a function vat in price.js? One word.');
    await answered(120000);
    say(await last());
    await late.turn(1);
    say(late.turns[0]);
    await late.end();
    step('a session that starts later answers first');
    await h.app.close();
    server.close();
    fs.rmSync(path.join(require('os').homedir(), '.claude', 'projects', home.replace(/[^a-zA-Z0-9]/g, '-')), {
      recursive: true,
      force: true
    }); // its conversations
  });
});
