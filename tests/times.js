// Work at set times and Windows messages. No model; the app part opens the app.
// On GitHub it also asks the real task scheduler. Usage: node tests/times.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync, spawn } = require('child_process');
const { harness } = require('./harness');
const { Tell } = require('../lib/tell');
const { Times, recent, task, windows } = require('../lib/times');

const nap = ms => new Promise(r => setTimeout(r, ms)),
  asked = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body);
  asked.push(b.messages.at(-1).content);
  res.write(
    JSON.stringify({ message: { role: 'assistant', content: b.format ? '{"findings":[]}' : 'It is in a.js:1.' }, done: false }) + '\n'
  );
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 100,
      eval_count: 30,
      eval_duration: 1e9
    }) + '\n'
  );
});

server.listen(0, '127.0.0.1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    url = `http://127.0.0.1:${server.address().port}`,
    env = {
      REMAI_OLLAMA: url,
      REMAI_CATALOG: url,
      REMAI_CLAUDE_HOME: dir,
      REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"`
    };
  fs.mkdirSync(home);
  Object.assign(process.env, env);
  const h = harness(env),
    root = h.data,
    git = (...a) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], {
        cwd: home,
        encoding: 'utf8'
      }).trim();
  h.run(async () => {
    const said = [];
    let front = false;
    const tell = new Tell({ looking: () => front, wants: () => ({}), show: m => said.push(`${m.title} | ${m.body} | ${m.id}`) }),
      job = (id, state, more = {}, chat = {}) => ({
        id,
        title: 'Job ' + id,
        updatedAt: Date.now(),
        ...chat,
        job: { state, startedAt: Date.now() - 1000, ...more }
      }),
      old = { startedAt: Date.now() - 3e5 };
    tell.start([job('z', 'done')]);
    tell.job(job('z', 'done'));
    tell.job(job('a', 'running'));
    tell.job(job('a', 'done'));
    assert.deepEqual(said, [], 'short work is not worth a message');
    tell.job(job('b', 'running', old), true);
    tell.job(job('b', 'done', old), true);
    assert.equal(said.length, 0);
    tell.job(job('c', 'waiting'));
    tell.job(job('c', 'done'));
    assert.match(said.pop(), /^2 jobs are done \| Job b, Job c \| c$/);
    tell.job(job('d', 'running'));
    tell.job(job('d', 'failed', { note: 'no\nroom' }), true);
    assert.match(said.pop(), /did not work \| Job d: no room/);
    const q = { doing: 'Waiting', question: { text: 'Which one?' } };
    tell.job(job('e', 'running', q));
    tell.job(job('e', 'running', q));
    assert.equal(said.length, 1);
    assert.match(said.pop(), /has a question \| Job e: Which one\?/);
    front = true;
    tell.job(job('f', 'failed'));
    assert.equal(said.length, 0);
    h.step('Windows messages: what needs the user, what failed, and long work together at the end');

    fs.writeFileSync(path.join(home, 'a.js'), 'one\n');
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'one');
    fs.writeFileSync(path.join(root, 'shared.json'), JSON.stringify({ folders: [home] }));
    const { Projects } = require('../lib/projects'),
      projects = new Projects(root),
      p = projects.add(home, true),
      xml = task(
        { title: 'A & "b"', at: '03:05', days: [1, 5], wake: true },
        ['C:\\Program Files\\x.exe', 'C:\\my app\\', '--at=1'],
        new Date(2026, 0, 2)
      );
    assert.match(xml, /<StartBoundary>2026-01-02T03:05:00</);
    assert.match(xml, /<Monday \/><Friday \/>/);
    assert.match(xml, /A &#38; &#34;b&#34;/);
    assert.match(xml, /<Command>C:\\Program Files\\x\.exe<\/Command><Arguments>&#34;C:\\my app\\\\&#34; --at=1</);
    assert.match(xml, /<WakeToRun>true/);
    {
      const often = task({ title: 'x', at: '08:00', days: [1], every: 120 }, ['a.exe']);
      assert.match(often, /<CalendarTrigger><Repetition><Interval>PT120M<\/Interval><Duration>PT960M<\/Duration>/);
      assert.doesNotMatch(task({ title: 'x', at: '23:30', days: [1], every: 60 }, ['a.exe']) + xml, /Repetition/);
    }
    if (process.env.CI) {
      // a real entry, only on a machine that is thrown away afterwards
      const id = 'test-' + process.pid,
        file = path.join(dir, 'ran.txt');
      await windows.put(
        id,
        task({ title: 'Test', at: '03:05', days: [1], every: 30 }, [
          process.execPath,
          '-e',
          `require('fs').writeFileSync(${JSON.stringify(file).replaceAll('"', "'")}, 'yes')`
        ])
      );
      execFileSync('schtasks', ['/run', '/tn', `\\RemAI\\${id}`]);
      for (let i = 0; i < 100 && !fs.existsSync(file); i++) await nap(100);
      assert.ok(fs.existsSync(file), 'Windows ran it');
      await windows.drop(id);
      await windows.drop(id);
      assert.throws(() => execFileSync('schtasks', ['/query', '/tn', `\\RemAI\\${id}`], { stdio: 'ignore' }));
      h.step('the task scheduler of Windows takes it, runs it and forgets it');
    }

    const page = await h.start(),
      { until } = h;
    await until(() => app.get().projects.length);
    await page.click('#queue');
    assert.equal(await page.locator('.times').count(), 0, 'nothing here before there is any');
    await h.shot('70-queue');
    await page.evaluate(() => {
      const { id } = app.get().projects[0];
      app.set({ gave: { [id]: { what: 'review', timed: true, project: id } }, giving: { project: id } });
    });
    await h.shot('70-new');
    await page.click('#give >> text=Save');
    await until(() => /Review of what is new/.test(document.querySelector('.times .entry b')?.textContent || ''));
    await h.shot('70-times');
    const times = new Times(root),
      [t] = times.list(),
      entry = fs.readFileSync(path.join(root, `task-${t.id}.xml`), 'utf8');
    assert.match(entry, new RegExp(`--at=${t.id}`));
    assert.match(entry, /<Sunday \/>.*<Saturday \/>/);
    // The way Windows starts it, without a window
    const at = id =>
      new Promise(ok => {
        const packed = process.argv[2],
          c = spawn(packed ? path.resolve(packed) : require('electron'), [...(packed ? [] : [path.join(__dirname, '..')]), '--at=' + id], {
            env: { ...process.env, ...env, REMAI_DATA: root },
            windowsHide: true,
            stdio: 'ignore'
          });
        c.on('exit', ok);
      });
    await at(t.id);
    assert.equal(times.get(t.id).last?.nothing, true, JSON.stringify(times.get(t.id).last));
    await until(() => /Nothing was new|look at it|Did not start/.test(document.querySelector('.times .entry').textContent));
    const { Jobs } = require('../bridge/jobs'),
      jobs = new Jobs(root, { folder: home });
    fs.writeFileSync(path.join(home, 'a.js'), 'two\n');
    git('commit', '-qam', 'two');
    await at(t.id);
    let last = times.get(t.id).last;
    assert.ok(last.job, JSON.stringify(last));
    const rec = jobs.record(last.job);
    assert.ok(rec.over && !rec.error, 'it stayed until the job was over');
    assert.equal(rec.wish.proof, true);
    assert.ok(asked.some(a => /one[^]*two|a\.js/.test(a)));
    assert.equal(jobs.store.load(last.job).job.thread, 'At set times');
    assert.notEqual(last.from, last.to);
    assert.equal(
      recent(home),
      `${git('rev-list', '--max-parents=0', 'HEAD')}..${git('rev-parse', 'HEAD')}`,
      'a review that starts now takes the last day'
    );
    fs.writeFileSync(path.join(home, 'a.js'), 'three\n');
    assert.equal(recent(home), 'uncommitted');
    git('checkout', '-q', 'a.js');
    assert.throws(() => recent(root), /not a git repository/);
    await at(t.id);
    last = times.get(t.id).last;
    assert.equal(last.nothing, true, 'nothing new, so no job');
    await until(() => /Nothing was new/.test(document.querySelector('.times .entry').textContent));
    h.step('a review at a set time looks at what is new since the last one');

    {
      const id = await page.evaluate(p => remai.giveWork(p, { what: 'review', task: 'Look at the numbers' }), p.id);
      for (let i = 0; i < 200 && !jobs.record(id)?.over; i++) await nap(100);
      const r = jobs.record(id);
      assert.ok(r.over && !r.error, r.error);
      assert.equal(r.wish.proof, true);
      assert.match(r.wish.task, /Also: Look at the numbers/);
      assert.equal(jobs.store.load(id).job.thread, 'Started in RemAI');
    }
    await page.click('[aria-label^="Change Review"]');
    await page.click('#give [data-what=ask]');
    assert.ok(await page.isDisabled('#give .primary'), 'a question has to be written');
    await page.fill('#give textarea', 'Where is one?');
    await page.fill('#give input[type=time]', '04:30');
    await page.click('#give .places >> text=Sat');
    await page.click('#give .places >> text=Sun');
    await h.shot('71-form', 'light');
    await page.click('#give >> text=Save');
    await until(() => /Monday to Friday at 04:30/.test(document.querySelector('.times .entry').textContent));
    assert.match(fs.readFileSync(path.join(root, `task-${t.id}.xml`), 'utf8'), /T04:30:00/);
    await page.click('.times >> text=Do it now');
    await until(() => /Done, look at it/.test(document.querySelector('.times .entry').textContent), null, 20000);
    const { Client } = require('@modelcontextprotocol/client'),
      { StdioClientTransport } = require('@modelcontextprotocol/client/stdio'),
      claude = async () => {
        const c = new Client({ name: 'claude', version: '1' });
        await c.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: [path.join(__dirname, '..', 'bridge', 'server.js')],
            env: { ...process.env, ...env, REMAI_DATA: root, CLAUDE_PROJECT_DIR: home }
          })
        );
        return c;
      };
    let c = await claude(),
      words = c.getInstructions();
    assert.match(words, /Done here without you, at a set time or started by the user in RemAI, and not read yet: .*job [0-9a-f]{8}/);
    for (const [, id] of words.matchAll(/job ([0-9a-f]{8})/g)) await c.callTool({ name: 'follow_job', arguments: { job: id } });
    await c.close();
    c = await claude();
    assert.ok(!/time the user set/.test(c.getInstructions()), 'only what was not read');
    await c.close();
    {
      const sw = '.times [role=switch]',
        entry = path.join(root, `task-${t.id}.xml`);
      await page.click(sw);
      await until(() => /^Review[^]*Off · /.test(document.querySelector('.times .entry').textContent));
      assert.equal(times.get(t.id).off, true);
      assert.ok(!fs.existsSync(entry), 'Windows does not start it any more');
      await page.click('[aria-label^="Change Review"]');
      await page.selectOption('#give [aria-label="How often"]', '240');
      await page.click('#give >> text=Save');
      await until(() => /every 4 hours from 04:30 to midnight/.test(document.querySelector('.times .entry').textContent));
      assert.ok(!fs.existsSync(entry), 'a change leaves it off');
      await h.shot('71-off');
      await page.click(sw);
      await until(() => !/Off · /.test(document.querySelector('.times .entry').textContent));
      assert.match(fs.readFileSync(entry, 'utf8'), /PT240M/);
      assert.equal(times.get(t.id).off, undefined);
      h.step('set times go off and on again, and can come more than once a day');
    }
    {
      await page.evaluate(() => app.set({ gave: {}, giving: { project: app.get().projects[0].id } }));
      await page.click('#give [data-what=claude]');
      assert.equal(await page.inputValue('#give [aria-label="How often"]'), '120', 'it asks on a timer, unless something else was picked');
      assert.ok(!(await page.isDisabled('#give .primary')));
      await h.shot('72-claude', 'light');
      await page.locator('#give .plan').scrollIntoViewIfNeeded();
      await h.shot('72-plan', 'dark');
      fs.writeFileSync(
        path.join(dir, 'claude-script.json'),
        JSON.stringify([{ use: [['nothing_to_do', { why: 'Everything is done.' }]], say: 'ok' }])
      );
      await page.click('#give >> text=Save');
      const row = page.locator('.times .entry', { hasText: 'Work from Claude' });
      await row.waitFor();
      await row.locator('text=Do it now').click();
      await row.locator('text=/Claude had nothing.*Everything is done/').waitFor({ timeout: 20000 });
      await until(() => !app.get().list.some(c => c.title === 'Work from Claude'));
      await h.shot('72-row');
      await row.locator('[aria-label^="Remove"]').click();
      await page.click('.times >> text=Remove?');
      await row.waitFor({ state: 'detached' });
      h.step('Claude is asked for work on a timer, and nothing leaves no empty job');
    }
    await page.click('[aria-label^="Remove"]');
    await page.click('.times >> text=Remove?');
    await until(() => !document.querySelector('.times .entry'));
    assert.ok(!fs.existsSync(path.join(root, `task-${t.id}.xml`)));
    assert.equal(times.list().length, 0);
    await page.click('#queue');
    await page.click('#page .headline >> text=Settings');
    const sw = '#queue-settings [aria-label="Something long is done"]';
    await page.click(sw);
    assert.equal(await page.getAttribute(sw, 'aria-checked'), 'false');
    await until(async () => (await remai.settings({})).tell?.done === false);
    await page.keyboard.press('Escape');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'settings.json'), 'utf8')).tell.done, false);
    h.step('set times are changed, run at once and removed, and Claude hears what was done');
    assert.deepEqual(h.problems, []);
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
