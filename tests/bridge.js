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
const sent = [],
  replies = [];
const block = (file, old, now) => `FILE: ${file}\n<<<<<<< OLD\n${old}${old && '\n'}=======\n${now}${now && '\n'}>>>>>>> NEW\n`;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags')
    return json({ models: ['tool:1b', 'code:2b'].map((name, i) => ({ name, size: (i + 1) * 1e9, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body),
    last = b.messages.at(-1).content;
  sent.push(b);
  if (/HANG/.test(last) && (b.model === 'code:2b' || /ALL/.test(last))) return; // never answers
  let gone = false;
  res.on('close', () => {
    gone = true;
  });
  const out = o => gone || res.write(JSON.stringify(o) + '\n');
  const call = /^CALL (\S+) (.*)$/m.exec(b.messages.findLast(m => m.role === 'user').content);
  if (call && b.tools && b.messages.at(-1).role !== 'tool')
    out({ message: { content: '', tool_calls: [{ function: { name: call[1], arguments: JSON.parse(call[2]) } }] }, done: false });
  else if (/^EDIT (.*)$/m.test(last)) out({ message: { content: replies.shift() || 'nothing' }, done: false });
  else {
    const n = /SLOW/.test(last) ? 80 : /LONG/.test(last) ? 3000 : 3;
    for (let i = 0; i < n && !gone; i++) {
      out({ message: { content: `w${i} ` }, logprobs: [{ token: 'w', logprob: 0 }], done: false });
      if (n === 80) await wait(100);
    }
  }
  out({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 1000, eval_count: 3, eval_duration: 1e7 });
  res.end();
});

server.listen(0, '127.0.0.1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
    project = path.join(dir, 'game');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  const put = (f, t) => fs.writeFileSync(path.join(project, f), t);
  put('src/a.cpp', 'int apple;\n');
  put('src/b.cpp', 'int banana;\n');
  put('.env', 'KEY=hush');
  put('big.txt', ('x'.repeat(99) + '\n').repeat(800));
  fs.writeFileSync(path.join(dir, 'outside.txt'), 'not yours');
  // What Claude leaves on a PC: its setup, and one record per thread with the title in it.
  const home = path.join(dir, 'home'),
    other = path.join(dir, 'website'),
    records = path.join(home, '.claude', 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(records, { recursive: true });
  fs.mkdirSync(other);
  fs.mkdirSync(path.join(project, '.git'));
  fs.writeFileSync(
    path.join(records, 'abc-1.jsonl'),
    JSON.stringify({ cwd: project }) +
      '\n' +
      'x'.repeat(9e5) +
      '\n' +
      JSON.stringify({ type: 'ai-title', aiTitle: 'Fix the "jump"' }) +
      '\n'
  );
  fs.writeFileSync(
    path.join(home, '.claude.json'),
    JSON.stringify({ projects: { [project]: { mcpServers: { remai: {} } }, [other]: {} } })
  );
  fs.writeFileSync(
    path.join(home, 'claude.js'),
    `const f=require('path').join(__dirname,'.claude.json'),fs=require('fs'),d=JSON.parse(fs.readFileSync(f));d.projects[process.cwd()]={mcpServers:{remai:process.argv.slice(2)}};fs.writeFileSync(f,JSON.stringify(d));`
  );
  const env = {
    REMAI_OLLAMA: `http://127.0.0.1:${server.address().port}`,
    REMAI_TEST_FOLDER: project,
    REMAI_CATALOG: `http://127.0.0.1:${server.address().port}`,
    REMAI_CLAUDE_HOME: home,
    REMAI_CLAUDE: `node "${path.join(home, 'claude.js')}"`
  };
  const h = harness(env);
  h.run(async () => {
    const page = await h.start(),
      { until, step } = h;
    await page.click('#new');
    await page.click('#project');
    assert.ok(!/All shared folders/.test(await page.textContent('#ctx')));
    await page.keyboard.press('Escape');
    await page.click('#open-extras');
    await page.click('#extras >> text=Add a folder');
    await until(() => /game/.test(document.querySelector('#extras').textContent));
    await page.keyboard.press('Escape');

    const claude = new Client({ name: 'claude', version: '1' });
    await claude.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(__dirname, '..', 'bridge', 'server.js')],
        env: {
          ...env,
          REMAI_DATA: h.data,
          REMAI_STALL: '2500',
          CLAUDE_PROJECT_DIR: path.join(project, 'src'),
          CLAUDE_CODE_SESSION_ID: 'abc-1'
        }
      })
    );
    const use = async (name, args) => {
      const r = await claude.callTool({ name, arguments: args });
      return (r.isError ? 'ERROR ' : '') + r.content[0].text;
    };
    assert.deepEqual(
      (await claude.listTools()).tools.map(t => t.name),
      [
        'local_job',
        'local_edit',
        'local_search',
        'local_web',
        'local_work',
        'ready_job',
        'local_jobs',
        'project_rules',
        'follow_job',
        'shared_chats',
        'answer_chat',
        'share_note',
        'link_project'
      ]
    );

    let r = await use('local_job', { task: 'List the fruit', files: ['src/*.cpp'], title: 'Fruit', kind: 'audit' });
    assert.match(r, /tool:1b.*Not checked.*w0 w1 w2.*1,000 tokens read, 3 written.*1 of 1 parts/s);
    assert.ok(/apple/.test(sent.at(-1).messages.at(-1).content) && /banana/.test(sent.at(-1).messages.at(-1).content));
    assert.match(r, /Kept in RemAI under game > Fix the "jump"/);
    await page.click('#home');
    await until(() =>
      /Fruit.*game › Fix the "jump" · Auditing · tool:1b · 2 files.*1,000 tokens read/.test(document.querySelector('#page').textContent)
    );
    await page.click('#list .project');
    await until(() => /Fix the "jump".*1 job · 1,000 tokens read.*Fruit/.test(document.querySelector('.workthread').textContent));
    await page.click('#home');
    assert.equal(await page.locator('.sub').count(), 0);
    await page.click('#list .project button >> nth=0');
    await page.click('#list .sub >> text=Fix the "jump"');
    await until(
      () =>
        document.querySelector('#page h2')?.textContent === 'Fix the "jump"' &&
        /Work›game.*Fruit/.test(document.querySelector('#page').textContent) &&
        document.querySelector('.sub.on') &&
        !document.querySelector('.project.on')
    );
    await page.click('.fold');
    assert.equal(await page.locator('.sub').count(), 0);
    await page.click('.fold');
    await page.click('.job');
    await until(() => document.querySelector('.reply'));
    assert.match(await page.textContent('.user'), /Claudea\.cppb\.cppList the fruit/);
    assert.match(await page.textContent('#shared'), /Job from Claude/);
    assert.ok(await page.locator('#panel').isHidden());
    await h.stats();
    await until(() => /Read by the model1,000/.test(document.querySelector('#panel-body').textContent));
    assert.ok(
      (await page.locator('#dock').isHidden()) && !(await page.locator('#thread [data-act=edit], #thread [data-act=retry]').count()),
      'work from Claude is only watched'
    );
    assert.match(await page.textContent('#panel-body'), /^tool:1bWrote this reply/);
    assert.equal(await page.evaluate(() => remai.send({ id: app.get().id, text: 'x', model: 'tool:1b' })), null);
    await h.shot('14-job');
    assert.match(await page.textContent('.jobcard'), /Work›game›Fix the "jump"Done · Auditing · tool:1b · 1,000 tokens read · 3 written/);
    step('a job from Claude is filed under its project and thread');

    await page.click('#home');
    await page.click('#add-project');
    await page.waitForSelector('#adding .entry');
    assert.match(await page.textContent('#adding'), /website/);
    assert.ok(!/game/.test(await page.textContent('#adding')), 'offers only what is not there yet');
    await h.shot('17-add-project');
    await page.click('[aria-label="Add website"]');
    await page.click('text=Connect Claude');
    await page.waitForSelector('text=Start a session of Claude Code that is already open');
    assert.match(
      JSON.parse(fs.readFileSync(path.join(home, '.claude.json'))).projects[fs.realpathSync(other)].mcpServers.remai.join(' '),
      /mcp add --scope local remai -- node .*bridge.server\.js$/
    );
    assert.equal(await page.locator('#page header >> text=New chat').count(), 1);
    assert.match(await page.textContent('#list'), /^Projects/);
    assert.ok(await page.locator('#panel').isHidden(), 'a project has no stats');
    await page.click('.to-settings');
    await page.click('text=Remove from RemAI');
    await page.click('text=Remove? Jobs are kept');
    await until(() => document.querySelectorAll('#list .project').length === 1);
    const rows = page.locator('#list .project');
    await page.click('#home');
    await page.click('#add-project');
    await page.click('[aria-label="Add website"]');
    await until(() => document.querySelector('#page h2')?.textContent === 'website');
    await rows.nth(0).click();
    await until(() => document.querySelector('#page h2').textContent === 'game');
    await rows.nth(1).click({ button: 'right' });
    assert.equal(await page.textContent('#ctx'), 'Remove from RemAI');
    await page.click('#ctx button');
    assert.equal(await rows.count(), 2, 'asks once more');
    await h.shot('34-project-menu');
    await page.click('#ctx button');
    await until(() => document.querySelectorAll('#list .project').length === 1 && document.querySelector('#ctx').hidden);
    assert.equal(await page.textContent('#page h2'), 'game', 'the page on screen stays');
    // Its jobs stay, and it comes back with the next one
    await rows.nth(0).click({ button: 'right' });
    await page.click('#ctx button');
    await page.click('#ctx button');
    await until(
      () => !document.querySelector('#list .project') && /Work from Claude.*Fruit/.test(document.querySelector('#page').textContent)
    );
    await use('local_job', { task: 'x', kind: 'general', title: 'Back again', thread: 'Fix the "jump"' });
    await until(() => /game/.test(document.querySelector('#list .project')?.textContent || ''));
    await page.click('#list .project');
    await page.waitForSelector('.sub');
    assert.equal(await page.evaluate(() => app.get().list.filter(c => c.job?.project).length), 2, 'with all its jobs');
    step('adds other projects from Claude, connects them, and takes them off the list by page or menu');

    r = await use('local_job', {
      task: 'One by one',
      kind: 'general',
      title: 'Each',
      thread: 'Second thing',
      files: ['src/*.cpp'],
      each: true
    });
    assert.match(r, /## .*a\.cpp\nw0.*## .*b\.cpp\nw0.*2 of 2 parts/s);
    assert.ok(!/apple/.test(JSON.stringify(sent.at(-1).messages)), 'parts do not see each other');
    await until(() => document.querySelectorAll('.sub').length === 2);
    await page.click('#list .sub >> text=Second thing');
    await until(() => document.querySelector('#page h2').textContent === 'Second thing' && document.querySelectorAll('.job').length === 1);
    assert.ok(await page.locator('#panel').isHidden(), 'open on a job is not open in a thread');
    await h.stats();
    assert.match(await page.textContent('#panel-body'), /This threadJobs1.*Models in this thread.*tool:1b1/);
    assert.ok(await page.locator('#tabs').isHidden());
    await h.shot('25-thread');
    r = await use('local_job', { kind: 'general', title: 't', task: 'Sum up', files: ['big.txt'] });
    assert.match(r, /Joined from 3 parts.*3 of 3 parts/s);
    assert.match(await use('shared_chats', { id: /Chat id (\S+)/.exec(r)[1] }), /lines 1 to \d+/);
    step('one job for many or long files');
    for (const f of ['.env', '../outside.txt', path.join(dir, 'outside.txt'), 'C:/Windows/win.ini']) {
      const e = await use('local_job', { kind: 'general', title: 't', task: 'x', files: [f] });
      assert.match(e, /^ERROR/);
      assert.ok(!/hush|not yours/.test(e));
    }
    step('secrets and other folders are out of reach');

    r = await use('local_job', { kind: 'general', title: 't', task: 'LONG', save_as: 'draft' });
    const saved = /Saved to (.*)/.exec(r)[1];
    assert.ok(r.length < 1200 && fs.readFileSync(saved, 'utf8').length > 12000);
    r = await use('local_job', { kind: 'general', title: 't', task: 'LONG' });
    const id = /follow_job with job (\w{8}), show changes and from (\d+)/.exec(r);
    assert.match(await use('follow_job', { job: id[1], show: 'changes', from: +id[2] }), /w2999/);
    step('long results stay on the PC until asked for');

    const job = use('local_job', { task: 'SLOW work', title: 'Slow one', kind: 'general' });
    await until(() => app.get().list.some(c => c.title === 'Slow one' && c.job?.state === 'running'));
    const queued = use('local_job', { task: 'quick', title: 'Next one', kind: 'general' });
    await page.click('#home');
    await until(() => /Now.*Slow one.*Working.*Next one.*Waiting for its turn/.test(document.querySelector('.now')?.textContent || ''));
    // The job before may still be ending.
    await until(() => document.querySelector('#count').textContent === '2');
    assert.ok(await page.locator('.project.busy').count());
    await h.shot('16-work');
    await h.shot('16-work-light', 'light');
    await page.click('.now .job >> nth=0');
    await until(() => /w9 /.test(document.querySelector('.reply.live')?.textContent || ''));
    await page.keyboard.press('Escape');
    await wait(1500);
    assert.ok(await page.locator('.reply.live').count(), 'Escape does not stop work from Claude');
    await page.click('text=Stop this job');
    assert.match(await job, /user stopped the job/);
    assert.match(await queued, /w0 w1 w2/);
    await until(() => !document.querySelector('.item.busy') && /Stopped by you/.test(document.querySelector('.jobcard').textContent));
    step('can be watched and stopped in the app');

    await page.click('#new');
    await h.ask('my private plan');
    await h.finished();
    assert.ok(!/private plan/.test(await use('shared_chats', {})));
    const mine = page.locator('.item', { hasText: 'my private plan' });
    await mine.click({ button: 'right' });
    await page.click('text=Share with Claude');
    await page.waitForSelector('#shared:visible');
    const line = (await use('shared_chats', { search: 'plan' })).split(' ')[0];
    assert.match(await use('shared_chats', { id: line }), /User: my private plan.*tool:1b: w0/s);
    await mine.click({ button: 'right' });
    await page.click('text=Stop sharing');
    await until(() => document.querySelector('#shared').hidden);
    assert.match(await use('shared_chats', { id: line }), /^ERROR/);
    step('Claude reads only the chats that are shared');

    const note = await use('share_note', { name: '../../plan', text: 'Ship the mango.' });
    assert.equal(path.dirname(note), path.join(fs.realpathSync(h.data), 'shared'));
    assert.notEqual(await use('share_note', { name: 'plan', text: 'second' }), note);
    for (const [call, want] of [
      ['search_files {"text":"mango"}', /Ship the mango/],
      ['read_file {"path":"src/a.cpp"}', /int apple/],
      ['find_files {"pattern":"*"}', /b\.cpp/],
      ['read_file {"path":".env"}', /can hold secrets/]
    ]) {
      await page.click('#new');
      await until(() => !document.querySelector('.reply'));
      await h.about('All shared folders');
      await h.ask('CALL ' + call);
      await h.finished();
      const s = await page.textContent('.step');
      assert.match(s, want);
      assert.ok(!/hush/.test(s));
    }
    step('the local model reads the project and notes from Claude');
    await page.evaluate(() => remai.settings({ jobModel: 'tool:1b', codeModel: 'tool:1b' }));
    await page.click('#model');
    assert.ok(!/Everyday|Coding|Auditing/.test(await page.textContent('#models')));
    await page.keyboard.press('Escape');
    await page.click('#list .project');
    await h.shot('32-project-work');
    await page.click('.to-settings');
    await h.shot('32-project-settings');
    await page.click('.test-link button');
    await until(() => /Test again/.test(document.querySelector('.test-link')?.textContent || ''));
    assert.ok(!/Cannot find module|Error invoking/.test(await page.textContent('.test-link')));
    await h.shot('32-link-tested');
    await page.click('summary >> text=Models');
    await until(() => /Default \(tool:1b\)/.test(document.querySelector('.models .picks')?.textContent || ''));
    await page.locator('.models .picks select').nth(1).selectOption('code:2b');
    await page.locator('.models .picks select').nth(2).selectOption('code:2b');
    await until(async () => (await remai.projects())[0].models?.audit === 'code:2b');
    assert.equal((await page.evaluate(() => remai.settings())).codeModel, 'tool:1b', 'the defaults stay as they were');
    await h.shot('32-project');
    await page.keyboard.press('Escape');
    assert.match(await use('local_job', { task: 'x', kind: 'code', title: 'c' }), /Written by code:2b/);
    assert.match(await use('local_job', { kind: 'general', title: 't', task: 'x' }), /Written by tool:1b/);
    assert.match(await use('local_job', { task: 'x', kind: 'audit', title: 'a' }), /Written by code:2b/);
    step('each kind of work uses the model chosen for it');
    r = await use('local_job', { task: 'HANG', kind: 'code', title: 'c' });
    assert.match(r, /Written by tool:1b.*w0 w1 w2.*code:2b got stuck/s);
    assert.match(await use('local_job', { task: 'HANG ALL', kind: 'code', title: 'c' }), /^ERROR The model got stuck/);
    assert.match(await use('local_job', { kind: 'general', title: 't', task: 'fine' }), /w0 w1 w2/);
    step('a stuck model is let go, and the lighter one takes over');

    await page.keyboard.press('Escape');
    // The local model changes files
    const file = f => path.join(project, f),
      text = f => fs.readFileSync(file(f), 'utf8'),
      edit = a => use('local_edit', { task: 'EDIT it', title: 'Edit', thread: 'Changes', ...a });
    put('src/c.cpp', 'int one;\r\nint two;\r\nint two;\r\nend\r\n');
    fs.mkdirSync(file('.claude'));
    put('.claude/settings.json', '{}');
    replies.push(
      block('src/c.cpp', 'int one;', 'int uno;\nint extra;') + block('c.cpp', 'end', '') + block('src/new.h', '', '#pragma once')
    );
    r = await edit({ files: ['src/c.cpp'], new_files: ['src/new.h'], title: 'Rename one' });
    assert.match(r, /^Changed by code:2b.*c\.cpp\n@@ line 1\n-int one;\n\+int uno;\n\+int extra;.*new\.h \(new\)/s);
    assert.equal(text('src/c.cpp'), 'int uno;\r\nint extra;\r\nint two;\r\nint two;\r\n');
    assert.equal(text('src/new.h'), '#pragma once\n');
    await page.click('#home');
    await page.click('.job >> text=Rename one');
    await until(() =>
      /2 files changed \+3 −2.*c\.cpp\+2−2.*new\.hnew file\+1−0.*c\.cpp\+2−2.*int uno;/.test(
        document.querySelector('.changes')?.textContent || ''
      )
    );
    assert.equal(await page.locator('#thread .reply h1, #thread .reply h2, #thread .reply blockquote').count(), 0);
    assert.ok(await page.locator('.changes').isVisible());
    assert.ok(await page.locator('#down').isVisible(), 'there is more below');
    await h.shot('26-changes');
    await page.click('text=Undo these changes');
    await until(() => /then undone/.test(document.querySelector('.changes').textContent));
    assert.equal(text('src/c.cpp'), 'int one;\r\nint two;\r\nint two;\r\nend\r\n');
    assert.ok(!fs.existsSync(file('src/new.h')));
    assert.match(await page.textContent('#thread .reply .file'), /c\.cpp\+2−1int one;int uno;int extra;/);
    step('changes files for Claude, shows the change and undoes it');
    put('src/d.cpp', 'int d;\n');
    replies.push(block('src/d.cpp', 'int d;', 'int dd;'));
    await edit({ files: ['src/d.cpp'], title: 'Longer name' });
    await page.click('.path >> text=Changes');
    await until(() => /1 file changed in this thread \+1 −1d\.cpp1 job/.test(document.querySelector('#page .changes')?.textContent || ''));
    assert.match(await page.textContent('#page .commit'), /Longer nameLine 1int d;int dd;/);
    await h.shot('33-thread-code');
    step('a thread shows all code its jobs changed');
    replies.push(block('src/c.cpp', 'end', 'fin'));
    r = await edit({ files: ['src/c.cpp:3-4'], look_at: ['src/a.cpp', 'src/c.cpp:1-1'] });
    assert.match(r, /@@ line 4\n-end\n\+fin/);
    assert.equal(text('src/c.cpp'), 'int one;\r\nint two;\r\nint two;\r\nfin\r\n');
    assert.match(sent.at(-1).messages.at(-1).content, /a\.cpp \(only to read[\s\S]*c\.cpp, lines 3 to 4/);
    put('src/c.cpp', 'int one;\r\nint two;\r\nint two;\r\nend\r\n');
    replies.push(block('src/a.cpp', 'int apple;', 'z'), block('src/a.cpp', 'int apple;', 'z'));
    assert.match(await edit({ files: ['src/c.cpp:1-2'], look_at: ['src/a.cpp'] }), /^ERROR.*no file was changed/);
    assert.equal(text('src/a.cpp'), 'int apple;\n');
    replies.length = 0;
    assert.match(await edit({ files: ['src/c.cpp:90-95'] }), /^ERROR.*has 5 lines/);
    step('shows the model only the lines it needs, and files it may only read');
    replies.push(block('src/c.cpp', 'int two;', 'x'), block('src/c.cpp', 'int one;\nint two;', 'int one;\nint 2;'));
    assert.match(await edit({ files: ['src/c.cpp'] }), /^Changed.*@@ line 2\n-int two;\n\+int 2;\n\n/s);
    assert.match(text('src/c.cpp'), /^int one;\r\nint 2;\r\nint two;/);
    assert.match(sent.at(-1).messages.at(-1).content, /in src\/c\.cpp 2 times/);
    const was = text('src/c.cpp'),
      bad = async (a, want) => {
        assert.match(await edit(a), want);
        assert.equal(text('src/c.cpp'), was);
        replies.length = 0;
      };
    replies.push(block('src/c.cpp', 'int uno;', 'y') + block('src/a.cpp', 'int apple;', 'z'), 'sorry');
    await bad({ files: ['src/c.cpp'] }, /^ERROR.*no file was changed/);
    await bad({ files: ['.claude/settings.json'] }, /^ERROR.*may not be changed/);
    await bad({ files: ['src/c.cpp'], new_files: ['../out.txt'] }, /^ERROR.*may not be changed/);
    await bad({ files: ['src/c.cpp'], new_files: ['.env.local'] }, /^ERROR.*secrets/);
    await bad({ files: [path.join(h.data, 'shared', 'plan.md')] }, /^ERROR.*may not be changed/);
    replies.push('NO CHANGE, it is fine.');
    await bad({ files: ['src/c.cpp'] }, /No file was changed/);
    await page.click('#list .project');
    await page.click('.to-settings');
    await page.click('[aria-label="RemAI may change files"]');
    await until(async () => (await remai.projects())[0].edit === false);
    await bad({ files: ['src/c.cpp'] }, /^ERROR The user switched off file changes/);
    await page.keyboard.press('Escape');
    step('a change that does not fit, or is out of bounds, writes nothing');

    // Closed halfway: the file stays as it was, and nobody says so
    const dirOf = path.join(h.data, 'conversations'),
      some = fs
        .readdirSync(dirOf)
        .filter(f => f.endsWith('.json'))
        .map(f => JSON.parse(fs.readFileSync(path.join(dirOf, f), 'utf8')))
        .find(c => c.job && c.title === 'Rename one');
    const { stats, ...half } = some.messages.at(-1),
      gone = {
        ...some,
        id: require('crypto').randomUUID(),
        title: 'Closed halfway',
        updatedAt: Date.now(),
        beat: Date.now() - 24000,
        job: { ...some.job, state: 'running', changes: undefined },
        messages: [some.messages[0], { ...half, content: '', parts: [], at: Date.now() - 24000 }]
      };
    fs.writeFileSync(path.join(dirOf, gone.id + '.json'), JSON.stringify(gone));
    await page.click('#home');
    await page.click('.job >> text=Closed halfway');
    await until(() => document.querySelector('.reply.live') && /Working/.test(document.querySelector('.jobcard').textContent));
    await until(
      () => !document.querySelector('.reply.live') && /Broke off.*closed or restarted/.test(document.querySelector('.jobcard').textContent),
      null,
      15000
    );
    assert.equal(await page.locator('#thread .wait:visible').count(), 0);
    await h.shot('31-broke-off');
    step('a job that was closed halfway says so, also on its open page');

    // Three quiet days: shown under Earlier work, while the chat itself keeps its thread
    const old = {
      ...gone,
      id: require('crypto').randomUUID(),
      title: 'Long ago',
      beat: undefined,
      updatedAt: Date.now() - 4 * 864e5,
      job: { ...gone.job, state: 'done', thread: 'Old thing' }
    };
    fs.writeFileSync(path.join(dirOf, old.id + '.json'), JSON.stringify(old));
    await page.click('#list .project');
    await until(
      () =>
        [...document.querySelectorAll('.sub')].some(n => n.textContent === 'Earlier work') &&
        !/Old thing/.test(document.querySelector('#list').textContent) &&
        /Earlier work.*Long agoOld thing/.test(document.querySelector('#page').textContent)
    );
    assert.equal(JSON.parse(fs.readFileSync(path.join(dirOf, old.id + '.json'), 'utf8')).job.thread, 'Old thing');
    await use('local_job', { task: 'again', kind: 'general', title: 'Picked up again', thread: 'Old thing' });
    await until(
      () =>
        [...document.querySelectorAll('.sub')].some(n => n.textContent === 'Old thing') &&
        ![...document.querySelectorAll('.sub')].some(n => n.textContent === 'Earlier work')
    );
    step('quiet threads gather under Earlier work, and come back when Claude goes on');

    await page.click('#home');
    await page.locator('#list .project button').first().click();
    await page.click('.to-settings');
    await until(() => /None yet/.test([...document.querySelectorAll('.rules summary')].map(n => n.textContent).join()));
    await page.click('summary >> text=Project rules');
    await page.fill('[placeholder="Add a rule"]', 'Fruit first.');
    await page.keyboard.press('Enter');
    await until(() => [...document.querySelectorAll('.rule textarea')].some(t => t.value === 'Fruit first.'));
    assert.match(
      await use('project_rules', { change: [{ id: 'R1', text: 'Fruit last.' }], add_limits: ['src/c.cpp'], why: 'the plan says so' }),
      /R1  Fruit last/
    );
    await until(
      () =>
        [...document.querySelectorAll('.rule textarea')].map(t => t.value).join() === 'Fruit last.,src/c.cpp' &&
        /Claude, .*the plan says so.*Fruit first.*Fruit last/s.test(document.querySelector('.rules details').textContent)
    );
    await page.click('.rules details summary');
    await h.shot('rules');
    await h.shot('rules-light', 'light');
    await page.click('.rules details >> text=Undo >> nth=0');
    await until(
      () =>
        [...document.querySelectorAll('.rule textarea')].map(t => t.value).join() === 'Fruit first.' &&
        /Undone/.test(document.querySelector('.rules details').textContent)
    );
    await page.keyboard.press('Escape');
    const rec = path.join(h.data, 'projects.json'),
      plist = JSON.parse(fs.readFileSync(rec));
    plist[0].edit = true;
    fs.writeFileSync(rec, JSON.stringify(plist));
    assert.match(
      await use('local_edit', { task: 'x', title: 'x', files: ['src/a.cpp'], check: 'npm test' }),
      /^ERROR "npm test" is not allowed here yet/
    );
    await page.click('#home');
    await page.locator('#list .project button').first().click();
    await page.waitForSelector('.asked');
    await h.shot('asked');
    await page.click('.asked >> text=Allow');
    await until(async () => (await remai.projects())[0].checks[0].state === 'yes' && !document.querySelector('.asked'));
    await page.click('.to-settings');
    await until(() => /npm test may run after a change/.test(document.querySelector('#project-settings').textContent));
    await h.shot('checks');
    await page.keyboard.press('Escape');
    step('Claude asks for a check, and it runs only when the user allows it');
    step('the rules of a project are on its page, with every change Claude made');
    await claude.close();
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(h.problems, []);
  });
});
