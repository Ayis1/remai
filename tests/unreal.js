// Working on an Unreal project: the connector, changing files in a chat, and
// building what a job made. The engine, the editor and Ollama are stand-ins.
// Usage: node tests/unreal.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const { harness } = require('./harness');

const replies = [],
  sent = [],
  asked = [];
const ollama = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = body ? JSON.parse(body) : {},
    json = o => res.end(JSON.stringify(o)),
    out = o => res.write(JSON.stringify(o) + '\n');
  if (req.url === '/api/version') return json({ version: 'test' });
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], details: {}, model_info: {} });
  if (req.url !== '/api/chat') return json({ done: true });
  sent.push(b);
  const last = b.messages.at(-1),
    call = last.role === 'user' && /^CALL (\S+) ?(.*)$/s.exec(last.content);
  if (call)
    out({ message: { content: '', tool_calls: [{ function: { name: call[1], arguments: JSON.parse(call[2] || '{}') } }] }, done: false });
  else out({ message: { content: last.role === 'user' && replies.length ? replies.shift() : 'fine' }, done: false });
  out({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 3, eval_duration: 1e7 });
  res.end();
});
// Epic's connector, as the open editor serves it.
const editor = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  if (req.method !== 'POST') {
    res.writeHead(405);
    return res.end();
  }
  const m = JSON.parse(body),
    json = result => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    };
  if (m.id == null) {
    res.writeHead(202);
    return res.end();
  }
  if (m.method === 'initialize')
    return json({
      protocolVersion: m.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'unreal-mcp', version: '1' }
    });
  if (m.method === 'tools/call') {
    asked.push(m.params);
    return json({
      content: [
        {
          type: 'text',
          text: m.params.name === 'list_toolsets' ? '- ActorTools: actors\nand more\n- AssetTools: assets' : 'moved the lamp'
        }
      ]
    });
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'no' } }));
});
const block = (file, old, now) => `FILE: ${file}\n<<<<<<< OLD\n${old}\n=======\n${now}\n>>>>>>> NEW\n`;

ollama.listen(0, '127.0.0.1', () =>
  editor.listen(0, '127.0.0.1', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
      project = path.join(dir, 'My game'),
      home = path.join(dir, 'home');
    const put = (f, t) => {
        fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true });
        fs.writeFileSync(path.join(project, f), t);
      },
      text = f => fs.readFileSync(path.join(project, f), 'utf8');
    put('Game.uproject', '{"EngineAssociation":"5.9"}');
    put('src/a.cpp', 'int one;\r\nint two;\r\n');
    put(
      'Tools/build.bat',
      '@echo off\r\nfindstr /c:"fixed" "%~dp0..\\src\\a.cpp" >nul && (echo Result: Succeeded& exit /b 0)\r\necho a.cpp(1): error C2065: not fixed\r\nexit /b 6\r\n'
    );
    put(
      'Tools/test.bat',
      '@echo off\r\necho Log: Test Completed. Result={Success} Name={Jump} Path={x}\r\nif "%~1"=="Game.Bad" echo Log: Test Completed. Result={Fail} Name={Land} Path={x}\r\necho LogAutomationController: Error: fell through\r\n'
    );
    put('Tools/playtests/run.txt', '');
    put('Tools/playtest.bat', '@echo off\r\nmkdir "%~dp0..\\Saved\\Playtest" 2>nul\r\necho x> "%~dp0..\\Saved\\Playtest\\%~1.png"\r\n');
    put('Saved/Logs/Game.log', 'one\nError: two\n');
    const tiny = path.join(__dirname, 'fake', 'mcp.js');
    fs.mkdirSync(home);
    fs.writeFileSync(
      path.join(home, '.claude.json'),
      JSON.stringify({
        mcpServers: { notes: { command: process.execPath, args: [tiny], env: { NOTE_KEY: 'hush' } } },
        projects: { [project]: { mcpServers: { remai: {} } } }
      })
    );
    const env = {
      REMAI_OLLAMA: `http://127.0.0.1:${ollama.address().port}`,
      REMAI_TEST_FOLDER: project,
      REMAI_CLAUDE_HOME: home,
      REMAI_UNREAL_PORT: String(editor.address().port),
      REMAI_REGISTRY: 'http://127.0.0.1:9',
      REMAI_CATALOG: 'http://127.0.0.1:9'
    };
    const h = harness(env);
    h.run(async () => {
      const page = await h.start(),
        { until, step } = h;
      {
        // Work that runs alone waits for the editor and the game of this very project
        const { opens, closed } = require('../lib/unreal'),
          p = { name: 'MMO', file: 'C:\\Games\\MMO\\MMO.uproject' };
        for (const [line, want] of [
          ['"C:\\UE\\UnrealEditor.exe" "C:\\Games\\MMO\\MMO.uproject"', true],
          ['UnrealEditor.exe C:\\Games\\MMO\\Tools\\..\\MMO.uproject -game', true],
          ['UnrealEditor.exe -Project="C:\\Games\\MMO-zone\\MMO.uproject"', false],
          ['UnrealEditor.exe MMO.uproject', true],
          ['UnrealEditor.exe', false]
        ])
          assert.equal(opens(p, line), want, line);
        let left = 2,
          told = 0;
        assert.ok(
          (await closed(p, {
            look: async () => left-- > 0,
            every: 5,
            open: () => {
              told++;
            }
          })) > 0
        );
        assert.equal(told, 1);
        assert.equal(await closed(p, { look: async () => false }), 0);
        const stop = new AbortController();
        setTimeout(() => stop.abort(), 20);
        await assert.rejects(closed(p, { look: async () => true, every: 5000, signal: stop.signal }), /Stopped/);
        await assert.rejects(closed(p, { look: async () => true, every: 5, most: 10 }), /was open in Unreal/);
        step('a build waits until the project is closed');
      }
      await page.waitForSelector('#list h3');
      await page.evaluate(async () => {
        await remai.addProject();
        await app.loadProjects();
      });
      const drag = async s => {
        await page.locator(s).first().click({ clickCount: 3 });
        return page.evaluate(() => getSelection().toString());
      };
      await page.click('#open-extras');
      await page.waitForSelector('#extras .entry');
      for (const s of ['#extras h2', '#extras h3', '#extras .quiet', '#extras .entry b', '#extras .entry small'])
        assert.equal(await drag(s), '', s + ' cannot be selected');
      step('titles and descriptions in the settings cannot be selected');

      await page.click('#extras >> text=Browse');
      await until(() =>
        /For this PC.*Unreal Engine.*Opens Game in the editor.*notes.*NOTE_KEY/s.test(document.querySelector('#extras').textContent)
      );
      assert.ok(!(await page.textContent('#extras')).includes('hush'));
      await h.shot('29-nearby');
      const add = async name => {
        await page.locator('.entry', { hasText: name }).locator('.btn').click();
        await until(n => new RegExp(`${n} is added`).test(document.querySelector('#extras').textContent), name, 20000);
      };
      await add('Unreal Engine');
      await add('notes');
      await page.click('#extras >> text=Yours');
      await until(
        () =>
          /notes.*Connected, 2 tools/s.test(document.querySelector('#extras').textContent) &&
          /unrealComes with RemAIConnected, 10 tools/.test(document.querySelector('#extras').textContent),
        null,
        20000
      );
      await page.keyboard.press('Escape');
      step('adds the Unreal connector and what Claude uses here');

      let project_ = false;
      const run = async (call, answer) => {
        await page.click('#new');
        await until(() => !document.querySelector('.reply'));
        if (project_) await h.about(path.basename(project));
        await h.ask('CALL ' + call);
        if (answer) await page.click(`[data-answer=${answer}]`);
        await h.finished(30000);
        return page.textContent('.step');
      };
      assert.match(await run('unreal__editor_status'), /open and ready.*Game\.uproject.*Playtests: run/s);
      assert.match(await run('unreal__editor_toolsets {"search":"asset"}'), /AssetTools: assets/);
      assert.match(await run('unreal__editor_call {"tool":"ActorTools.Move","arguments":{"x":1}}'), /moved the lamp/);
      assert.deepEqual(asked.at(-1), {
        name: 'call_tool',
        arguments: { toolset_name: 'ActorTools', tool_name: 'ActorTools.Move', arguments: { x: 1 } }
      });
      assert.match(await run('unreal__build'), /build failed \(6\).*error C2065: not fixed/s);
      assert.match(await run('unreal__run_tests {"filter":"Game.Bad"}'), /1 of 2 tests passed.*Failed: Land.*fell through/s);
      assert.match(await run('unreal__run_tests {"filter":"x & calc"}'), /only letters/);
      assert.match(await run('unreal__playtest {"name":"run"}'), /Pictures:.*run\.png/s);
      assert.match(await run('unreal__playtest {"name":"..\\\\x"}'), /no playtest/);
      assert.match(await run('unreal__read_log {"search":"error"}'), /Error: two/);
      assert.equal(await page.locator('[data-answer]').count(), 0);
      step('works in the editor, builds, tests and plays, without asking');

      project_ = true;
      assert.match(await run('edit_file {"path":"src/a.cpp","old":"int one;","new":"int uno;"}'), /Changed a file/);
      assert.equal(text('src/a.cpp'), 'int uno;\r\nint two;\r\n');
      await page.click('.step >> text=Undo these changes');
      await until(() => /then undone/.test(document.querySelector('.step').textContent));
      assert.equal(text('src/a.cpp'), 'int one;\r\nint two;\r\n');
      assert.match(
        await run(`edit_file ${JSON.stringify({ path: path.join(project, 'src', 'b.h'), old: '', new: '#pragma once' })}`),
        /new file/
      );
      assert.equal(text('src/b.h'), '#pragma once\n');
      for (const a of [
        { path: 'src/a.cpp', old: 'nope', new: 'x' },
        { path: path.join(dir, 'out.txt'), old: '', new: 'x' },
        { path: path.join(project, '.env'), old: '', new: 'x' },
        { path: path.join(project, '.git', 'config'), old: '', new: 'x' }
      ])
        assert.match(await run('edit_file ' + JSON.stringify(a)), /did not work/);
      assert.ok(!fs.existsSync(path.join(dir, 'out.txt')));
      assert.equal(text('src/a.cpp'), 'int one;\r\nint two;\r\n');
      step('changes files in a chat without asking, only where it may, and can undo');

      const claude = new Client({ name: 'claude', version: '1' });
      await claude.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [path.join(__dirname, '..', 'bridge', 'server.js')],
          env: { ...process.env, ...env, REMAI_DATA: h.data, CLAUDE_PROJECT_DIR: project },
          stderr: 'inherit'
        })
      );
      replies.push(block('src/a.cpp', 'int one;', 'int broken;'), block('src/a.cpp', 'int broken;', 'int fixed;'));
      const r = (
        await claude.callTool({
          name: 'local_edit',
          arguments: { task: 'Rename one', title: 'Repairs itself', thread: 'T', files: ['src/a.cpp'], check: 'test' }
        })
      ).content[0].text;
      assert.match(r, /1 of 1 tests passed\. It repaired its own work once/);
      assert.equal(text('src/a.cpp'), 'int fixed;\r\nint two;\r\n');
      assert.match(sent.at(-1).messages.at(-1).content, /int broken;[\s\S]*not fixed|not fixed[\s\S]*int broken;/);
      await page.click('#home');
      await page.click('.job >> text=Repairs itself');
      await until(() => /tests passed.*repaired its own work once.*1 file changed/s.test(document.querySelector('.jobcard').textContent));
      await h.shot('30-checked');
      await page.click('.jobcard >> text=Undo these changes');
      await until(() => /then undone/.test(document.querySelector('.changes').textContent));
      assert.equal(text('src/a.cpp'), 'int one;\r\nint two;\r\n');
      await claude.close();
      step('a job builds what it made, repairs it, and can be undone as one');

      assert.equal(await page.locator('.sub:not(:has(.mark))', { hasNotText: /^All/ }).count(), 1);
      await page.click('#list .project button >> nth=0');
      assert.equal(await page.textContent('#page h2'), 'My game');
      await page.click('#home');
      assert.equal(await page.locator('.sub').count(), 0);
      await page.click('#list .project button >> nth=0');
      assert.equal(await page.locator('.sub:not(:has(.mark))', { hasNotText: /^All/ }).count(), 1);
      step('a project folds when you leave it, and unfolds when you are back');
      assert.deepEqual(h.problems, []);
      await h.app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    });
  })
);
