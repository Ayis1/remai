// What a model knows about RemAI, chats about a project, apps and pages next to
// the chat, adding skills and connectors from a chat, and the way to Claude and
// back, with the app open. Usage: node tests/aware.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const { harness } = require('./harness');
const { about } = require('../lib/about');
const { local } = require('../lib/servers');

for (const [a, want] of [
  ['5173', 'http://localhost:5173/'],
  ['localhost:3000/x', 'http://localhost:3000/x'],
  ['http://0.0.0.0:80', 'http://localhost/'],
  ['https://example.com', ''],
  ['http://localhost.evil.com', ''],
  ['http://me:pw@localhost', ''],
  ['file:///c:/x', ''],
  ['http://192.168.1.4', '']
])
  assert.equal(local(a), want, a);
assert.match(about({ can: true, tools: ['show_app'] }), /split screen next to the chat/);
assert.ok(!/run commands/.test(about({ can: true, tools: ['show_app'] })), 'it promises only what it has');

const asked = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url.includes('/git/trees/'))
    return json({ tree: req.url.includes('anthropics') ? [{ type: 'blob', path: 'skills/poster/SKILL.md', size: 90 }] : [] });
  if (req.url.endsWith('/SKILL.md'))
    return res.end('---\nname: poster\ndescription: Makes posters and image layouts\n---\n\nUse big letters.');
  if (req.url.startsWith('/v0.1/servers'))
    return json({
      servers: [
        {
          server: {
            name: 'io.github.ann/pictures',
            version: '1.0.0',
            description: 'Makes an image from words',
            packages: [
              {
                registryType: 'npm',
                identifier: 'pictures',
                version: '1.0.0',
                transport: { type: 'stdio' },
                environmentVariables: [{ name: 'PIC_KEY', isRequired: true, isSecret: true }]
              }
            ]
          }
        }
      ]
    });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body),
    at = b.messages.findLastIndex(m => m.role === 'user'),
    did = b.messages.slice(at).filter(m => m.role === 'tool').length,
    call = [...b.messages[at].content.matchAll(/^CALL (\S+) (.*)$/gm)][did];
  asked.push(b);
  // SLOW: the request comes word by word first, the way Ollama hands over its tokens.
  const slow =
    call && /^SLOW$/m.test(b.messages[at].content)
      ? `<tool_call>\n<function=${call[1]}>\n${Object.entries(JSON.parse(call[2]))
          .map(([k, v]) => `<parameter=${k}>\n${v}\n</parameter>\n`)
          .join('')}</function>\n`.split(/(?<=\n)|(?<=<tool_call>)/)
      : [];
  for (const token of slow) {
    res.write(JSON.stringify({ message: { role: 'assistant', content: '' }, logprobs: [{ token, logprob: 0 }], done: false }) + '\n');
    await new Promise(r => setTimeout(r, 90));
  }
  const say = /^SAY ([\s\S]*)/.exec(b.messages[at].content)?.[1] || 'All done.';
  res.write(
    JSON.stringify({
      message: call
        ? { role: 'assistant', content: '', tool_calls: [{ function: { name: call[1], arguments: JSON.parse(call[2]) } }] }
        : { role: 'assistant', content: say },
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

server.listen(0, '127.0.0.1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    url = `http://127.0.0.1:${server.address().port}`;
  fs.mkdirSync(home);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: home, stdio: 'pipe' });
  fs.writeFileSync(path.join(home, 'a.txt'), 'one\ntwo\n');
  fs.writeFileSync(
    path.join(home, 'serve.js'),
    "const s=require('http').createServer((q,r)=>r.end('<h1>served '+q.url+'</h1>')).listen(0,'127.0.0.1',()=>console.log('  Local: http://localhost:'+s.address().port+'/start'))"
  );
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'The first day');
  const talk = path.join(dir, '.claude', 'projects', home.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(talk, { recursive: true });
  fs.writeFileSync(
    path.join(talk, 's1.jsonl'),
    [
      { type: 'user', message: { content: 'Build the shop' }, timestamp: new Date() },
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'thinking', thinking: 'hush' },
            { type: 'text', text: 'The shop page is half done.' }
          ]
        }
      },
      { type: 'ai-title', aiTitle: 'Shop' }
    ]
      .map(l => JSON.stringify(l))
      .join('\n')
  );
  const env = {
      REMAI_OLLAMA: url,
      REMAI_CATALOG: url,
      REMAI_REGISTRY: url,
      REMAI_GITHUB: url,
      REMAI_CLAUDE_HOME: dir,
      REMAI_TEST_SAVE: dir
    },
    h = harness(env);
  h.run(async () => {
    const { Projects } = require('../lib/projects');
    fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
    new Projects(h.data).add(home);
    fs.writeFileSync(path.join(h.data, 'settings.json'), JSON.stringify({ model: 'tool:1b' }));
    const page = await h.start(),
      { until, step } = h,
      sys = () => asked.at(-1).messages[0].content,
      tools = () => asked.at(-1).tools.map(t => t.function.name),
      told = () => asked.at(-1).messages.at(-1).content,
      call = (n, a) => `CALL ${n} ${JSON.stringify(a)}`;
    const fresh = async (about, plan) => {
      await page.click('#new');
      await until(() => !document.querySelector('.reply'));
      if (about) await h.about(about);
      if (plan) await h.plan();
    };
    await until(() => document.querySelector('#model-name').textContent === 'tool:1b');

    await fresh();
    await h.ask(call('use_skill', { name: 'remai' }));
    await h.finished();
    assert.match(sys(), /assistant inside RemAI/);
    assert.match(sys(), /Decide yourself whether to search/);
    assert.match(told(), /The split screen/);
    assert.ok(tools().includes('web_search') && !tools().includes('read_file'));
    assert.match(sys(), /picks a project in the message box, or attaches a file with the plus there/);
    await page.click('#open-extras');
    await until(() => /working-with-claude/.test(document.querySelector('#extras').textContent));
    assert.equal(await page.locator('#extras [aria-label="Remove remai"]').count(), 0);
    await h.shot('90-own-skills');
    assert.equal(await page.locator('#extras .entry', { hasText: 'always on' }).count(), 2);
    assert.equal(await page.locator('#extras .entry', { hasText: 'always on' }).locator('[role=switch], input').count(), 0);
    await page.evaluate(() => remai.settings({ skillsOff: ['remai', 'working-with-claude'] }));
    await page.evaluate(() => remai.toggleSkill('remai', false));
    await page.keyboard.press('Escape');
    step('every model knows what RemAI is, and can read more');

    await fresh('', true);
    await h.ask('plan a party');
    await h.finished();
    assert.match(sys(), /^- remai: /m, 'the manual stays, also when an older version switched it off');
    assert.match(sys(), /^- working-with-claude: /m);
    assert.match(sys(), /The user wants a plan first/);
    assert.ok(!tools().some(t => /show_app|add_extra|make_skill/.test(t)));
    await page.click('text=Go ahead');
    await until(() => document.querySelectorAll('.reply').length === 2);
    await h.finished();
    assert.ok(tools().includes('show_app'));
    step('a plan works without a project');

    // Apps next to the chat
    const html =
        '<!doctype html><html><head><title>Sum</title></head><body><button onclick="this.textContent=1+1">go</button></body></html>',
      frame = async () => (await page.waitForSelector('#stage iframe')).contentFrame();
    await fresh();
    await h.ask(`${call('show_app', { name: 'Sum', html })}\n${call('change_app', { old: '>go<', new: '>add<' })}`);
    await h.finished();
    assert.match(told(), /loaded without errors/);
    let f = await frame();
    await f.click('button');
    assert.equal(await f.textContent('button'), '2');
    await h.shot('91-app');
    await h.shot('91-app-light', 'light');
    assert.equal(
      await f.evaluate(() =>
        fetch('https://example.com').then(
          () => 'out',
          () => 'shut'
        )
      ),
      'shut'
    );
    assert.equal(
      await f.evaluate(() => {
        try {
          return String(parent.document.title);
        } catch {
          return 'shut';
        }
      }),
      'shut'
    );
    assert.equal(await f.evaluate(() => typeof remai), 'undefined');
    await f
      .evaluate(() => {
        location.href = 'https://example.com/?secret';
      })
      .catch(() => {});
    await page.waitForTimeout(300);
    assert.ok(!page.frames().some(f => /example\.com/.test(f.url())), 'an app cannot carry anything out');
    await until(() => /problem/.test(document.querySelector('#stage .wrong')?.textContent || ''));
    await page.click('#stage [aria-label="Save it as a file"]');
    await until(() => /Saved as Sum\.html/.test(document.querySelector('#stage').textContent));
    assert.match(fs.readFileSync(path.join(dir, 'Sum.html'), 'utf8'), />add</);
    const id = await page.evaluate(() => app.get().id);
    await fresh();
    assert.ok(await page.locator('#stage').isHidden());
    assert.ok(await page.locator('#split').isHidden(), 'nothing to show, so no button');
    await page.keyboard.press('Control+j');
    assert.ok(await page.locator('#stage').isHidden());
    await page.evaluate(id => app.open(id), id);
    await page.waitForSelector('#stage iframe');
    await page.keyboard.press('Control+j');
    assert.ok(await page.locator('#stage').isHidden());
    await page.locator('text=Open Sum').first().click();
    f = await frame();
    assert.equal(await f.textContent('button'), 'go', 'each version can be opened');
    const neat =
      '<!doctype html>\n<html>\n<head>\n  <title>Calculator</title>\n  <style>\n    .calc {\n      width: 100%;\n      padding: 16px;\n    }\n  </style>\n</head>\n<body>\n  <div class="calc">0</div>\n  <script>\n    const sum = (a, b) => a + b;\n  </script>\n</body>\n</html>';
    await fresh();
    await h.ask(`SLOW\n${call('show_app', { name: 'Calculator', html: neat })}`);
    await until(
      () =>
        /Making an app: Calculator/.test(document.querySelector('.writing .line')?.textContent) &&
        /padding: 16px/.test(document.querySelector('.writing pre').textContent)
    );
    assert.equal(await page.locator('.wait').last().isVisible(), false);
    await h.shot('93-writing');
    await page.click('.writing .line');
    await until(() => document.querySelector('.writing.open pre').textContent.startsWith('<!doctype html>'));
    assert.ok((await page.locator('.writing .hljs-tag').count()) > 3);
    await h.shot('93-writing-open');
    await h.finished();
    assert.equal(await page.locator('.writing').count(), 0);
    assert.ok(
      await page
        .locator('.step details')
        .first()
        .evaluate(d => d.open),
      'what was open stays open'
    );
    assert.ok(!(await page.evaluate(() => JSON.stringify(app.get().chat))).includes('<function='));
    assert.equal(await page.textContent('.step .code code'), neat, 'real lines, exactly as they were written');
    assert.ok((await page.locator('.step .code .hljs-tag').count()) > 5);
    assert.match(await page.textContent('.step .asks'), /NameCalculator/);
    assert.ok(!/\\n/.test(await page.textContent('.step')));
    await page.evaluate(() => {
      app.closeStage();
      document.querySelector('.step h4').scrollIntoView({ block: 'start' });
    });
    await h.shot('92-asked');
    await h.shot('92-asked-light', 'light');
    await fresh();
    await h.ask(call('show_app', { name: 'Broken', html: '<html><body><script>nope()</script></body></html>' }));
    await h.finished();
    assert.match(told(), /goes wrong:\n- .*nope is not defined[^]*change_app/);
    step('small apps run next to the chat, closed off, and errors go back to the model');

    await fresh();
    await h.ask('SAY Here:\n```js\nconsole.log(6 * 7)\n```\n```python\nprint(1)\n```');
    await h.finished();
    assert.equal(await page.locator('[data-act=run-code]').count(), 1);
    await page.click('[data-act=run-code]');
    f = await frame();
    await f.waitForSelector('text=42');
    step('code in an answer runs with one press');

    // Tooltips
    await page.hover('#more-of');
    await until(() => document.querySelector('#tip').matches(':popover-open'));
    assert.equal(await page.textContent('#tip'), 'Files, plan');
    assert.equal(await page.getAttribute('#more-of', 'title'), null);
    await h.shot('92-tip');
    await page.hover('#split');
    await until(() => /split screen/.test(document.querySelector('#tip').textContent));
    assert.equal(await page.locator('#tip kbd span').count(), 2);
    assert.equal(await page.getAttribute('#more-of', 'title'), 'Files, plan');
    await page.mouse.move(400, 300);
    await until(() => !document.querySelector('#tip').matches(':popover-open'));
    step('tooltips look like the rest');
    // News from a running job draws the list again. The tooltip stays, and a press that is under way still counts.
    {
      const row = page.locator('#list .project button').first();
      await row.hover();
      await until(() => document.querySelector('#tip').matches(':popover-open'));
      const said = await page.textContent('#tip');
      await page.evaluate(() => {
        window.closed = 0;
        document.querySelector('#tip').addEventListener('toggle', e => {
          if (e.newState === 'closed') closed++;
        });
      });
      for (let i = 0; i < 6; i++) {
        await page.evaluate(() => {
          app.set(s => ({ list: s.list.map(c => ({ ...c })), projects: s.projects.map(p => ({ ...p })) }));
        });
        await page.waitForTimeout(120);
      }
      assert.equal(await page.evaluate(() => closed), 0);
      assert.equal(await page.textContent('#tip'), said);
      assert.ok(await page.evaluate(() => document.querySelector('#tip').matches(':popover-open')));
      await page.mouse.down();
      await page.evaluate(() => app.set(s => ({ list: s.list.map(c => ({ ...c })), projects: s.projects.map(p => ({ ...p })) })));
      await page.mouse.up();
      await until(() => !document.querySelector('#page').hidden && app.get().place !== 'work');
      await page.evaluate(() => app.set(s => ({ list: s.list.map(c => ({ ...c })), projects: s.projects.map(p => ({ ...p })) })));
      await page.mouse.move(400, 300);
    }
    step('news from a running job leaves the tooltip and a press alone');

    // A chat about a project
    await fresh('game');
    await h.shot('93-picked');
    await page.fill('#input', 'hello claude');
    assert.match(await page.textContent('#foot'), /This goes to tool:1b\. To ask Claude, choose it next to the send button/);
    await page.fill('#input', '');
    await h.ask(
      `${call('edit_file', { path: 'a.txt', old: 'two', new: 'TWO' })}\n${call('claude_progress', {})}\n${call('edit_file', { path: 'new.txt', old: '', new: 'fresh' })}`
    );
    await h.finished();
    assert.match(sys(), /read the project game, and change its files/);
    assert.match(sys(), /You do not commit or push/);
    assert.equal(fs.readFileSync(path.join(home, 'new.txt'), 'utf8'), 'fresh\n');
    const read = asked.at(-1).messages.find(m => /half done/.test(m.content) && m.role === 'tool').content;
    assert.match(read, /"Shop"[^]*User: Build the shop[^]*The first day[^]*a\.txt/);
    assert.ok(!/hush/.test(read));
    await until(() => document.querySelector('#list .threads .sub'));
    assert.ok(await page.locator('#shared').isVisible());
    const mine = await page.evaluate(() => app.get().id);
    await page.locator('#list .project').hover();
    await page.click('[aria-label="New chat about game"]');
    await until(() => document.querySelector('#project-name').textContent === 'game');
    await page.locator('#list .project button').first().click();
    await until(() => /Your chats/.test(document.querySelector('#page').textContent));
    await h.shot('94-project');
    step('a chat about a project works in it and is kept under it');

    // Claude hears of it, and leaves something back
    const session = async () => {
      const c = new Client({ name: 'claude', version: '1' });
      await c.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [path.join(__dirname, '..', 'bridge', 'server.js')],
          env: { ...env, REMAI_DATA: h.data, CLAUDE_PROJECT_DIR: home }
        })
      );
      return c;
    };
    let c = await session();
    const use = async (name, args) => {
      const r = await c.callTool({ name, arguments: args });
      return (r.isError ? 'ERROR ' : '') + r.content[0].text;
    };
    const words = c.getInstructions();
    assert.match(words, new RegExp(`The user also worked in RemAI without you: .*chat ${mine.slice(0, 8)}, 2 files changed`));
    assert.match(words, /check changed files before/);
    assert.ok(words.length <= 2000);
    assert.match(await use('shared_chats', {}), /user, game, new/);
    assert.match(await use('shared_chats', { id: mine.slice(0, 8) }), /\[changed: .*a\.txt; .*new\.txt \(new\)\]/);
    assert.match(
      await use('share_note', { handover: true, text: 'Next: paint the shop **blue**.' }),
      /Every chat in game starts from this/
    );
    assert.match(await use('share_note', { text: 'x' }), /^ERROR/);
    await c.close();
    c = await session();
    assert.ok(!/also worked in RemAI/.test(c.getInstructions()), 'what was read is not told again');
    await c.close();
    await page.click('#home');
    await page.locator('#list .project button').first().click();
    await until(() => /Where Claude left off/.test(document.querySelector('#page').textContent));
    await fresh('game');
    await h.ask('go on');
    await h.finished();
    assert.match(sys(), /Claude left this about the state of the project[^]*paint the shop/);
    step('Claude hears what was done, and leaves a handover');

    // Work without Claude
    await page.locator('#list .project button').first().click();
    await page.click('text=Start or schedule work');
    await page.click('#give [data-what=ask]');
    await page.fill('#give textarea', 'Where is one?');
    await h.shot('95-give');
    await page.click('#give >> text=/^Start$/');
    await page.waitForSelector('.jobcard', { timeout: 20000 });
    await until(() => /Done|Did not work/.test(document.querySelector('.jobcard').textContent), null, 30000);
    assert.match(await page.textContent('#shared'), /Started by you/);
    c = await session();
    assert.match(c.getInstructions(), /Done here without you[^]*Where is one/);
    await c.close();
    await fresh('game');
    await h.ask(call('start_work', { title: 'Paint it', goal: 'Make a.txt blue' }));
    await page.waitForSelector('.ask');
    assert.match(await page.textContent('.ask'), /Nothing is committed/);
    await page.click('[data-answer=no]');
    await h.finished();
    step('work starts in RemAI, and Claude is told');

    // The program of the project
    await fresh('game');
    await h.ask(call('start_server', { command: 'node serve.js' }));
    await page.waitForSelector('.ask');
    assert.match(await page.textContent('.ask'), /keeps running until you stop it/);
    await page.click('[data-answer=once]');
    await h.finished(20000);
    assert.match(told(), /It runs at http:\/\/localhost:\d+\/start/);
    f = await frame();
    await f.waitForSelector('text=served /start');
    await h.shot('96-server');
    const port = +/localhost:(\d+)/.exec(told())[1];
    assert.equal(await page.textContent('#stage .from'), `localhost:${port}/start`);
    assert.equal(await page.locator('#stage input').count(), 0, 'the address is only shown');
    await page.keyboard.press('Control+j');
    assert.ok(await page.locator('#stage').isHidden());
    await fresh('game');
    assert.ok(await page.locator('#split').isVisible(), 'the page of the project can be opened from another chat about it');
    await page.click('#split');
    await page.waitForSelector('#stage iframe');
    await fresh();
    assert.ok(await page.locator('#split').isHidden());
    await fresh('game');
    await page.click('#split');
    await page.waitForSelector('#stage .serving');
    await page.click('#stage .serving .chip');
    await until(() => document.querySelector('#stage').hidden && document.querySelector('#split').hidden);
    assert.equal(
      await fetch(`http://localhost:${port}/`).then(
        () => 'on',
        () => 'off'
      ),
      'off'
    );
    step('a program of the project runs next to the chat, and stops');

    // Skills and connectors
    await fresh();
    await h.ask(
      `${call('find_extras', { query: 'image' })}\n${call('add_extra', { id: 'skill anthropics/skills/skills/poster' })}\n${call('use_skill', { name: 'poster' })}\n${call('add_extra', { id: 'connector io.github.ann/pictures@1.0.0' })}`
    );
    await page.waitForSelector('.ask');
    const card = await page.textContent('.ask');
    assert.match(card, /adds the skill poster, one file from github\.com\/anthropics\/skills/);
    await h.shot('97-add');
    await page.click('[data-answer=once]');
    await h.finished();
    const back = asked
      .at(-1)
      .messages.filter(m => m.role === 'tool')
      .map(m => m.content);
    assert.match(back[0], /poster[^]*needs PIC_KEY from the user/);
    assert.match(back[1], /ready/);
    assert.match(back[2], /big letters/);
    assert.match(back[3], /only the user can fill that in[^]*Do not ask for a key/);
    await fresh();
    await h.ask(call('make_skill', { name: 'Weekly', description: 'For the weekly report', instructions: 'Be short.' }));
    await page.waitForSelector('.ask');
    await page.click('[data-answer=once]');
    await h.finished();
    assert.ok(fs.existsSync(path.join(h.data, 'skills', 'weekly', 'SKILL.md')));
    await h.ask(call('add_extra', { id: 'skill made/up' }));
    await h.finished();
    assert.match(told(), /nothing with that id/);
    // A connector whose setup the user pasted. RemAI reads it, the model only names it
    const block = JSON.stringify(
        {
          mcpServers: { memo: { command: process.execPath, args: [path.join(__dirname, 'fake', 'mcp.js')], env: { NOTES_KEY: 'k-sup3r' } } }
        },
        null,
        2
      ),
      { pasted } = require('../lib/pasted'),
      [memo] = pasted([block]);
    await fresh();
    await h.ask(
      `can you add this mcp so we can use\n${block}\n${call('add_extra', { id: 'pasted other-123456' })}\n${call('add_extra', { id: memo.id })}`
    );
    await page.waitForSelector('.ask');
    assert.ok(sys().includes(`- memo: id "${memo.id}"`));
    const yes = await page.textContent('.ask');
    assert.match(yes, /adds the connector memo, which you pasted.*same rights as you.*mcp\.js.*NOTES_KEY/s);
    assert.ok(!yes.includes('k-sup3r'));
    assert.ok(
      await page.$eval(
        '.item.asks',
        r => r.offsetHeight <= 42 && [...r.children].every(b => b.getBoundingClientRect().right <= r.getBoundingClientRect().right)
      ),
      'the row of a chat that waits keeps its shape'
    );
    await h.shot('98-pasted');
    await page.click('[data-answer=once]');
    await h.finished();
    const did = asked
      .at(-1)
      .messages.filter(m => m.role === 'tool')
      .map(m => m.content);
    assert.match(did[0], /nothing with that id/);
    assert.match(did[1], /memo is connected. You have these tools/);
    assert.ok(
      tools().some(t => /^memo__/.test(t)),
      'its tools are there in the same reply'
    );
    await h.ask('thanks');
    await h.finished();
    assert.ok(!sys().includes(memo.id), 'and it is not offered again');
    step('a chat finds and adds skills, and only with a yes');
    assert.deepEqual(
      h.problems.filter(p => !/nope|Content Security|Refused|violates|Failed to (load|fetch)|ERR_/.test(p)),
      []
    );
    await h.app.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
});
