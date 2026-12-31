// The queue page and deciding about each change, with the app open.
// Usage: node tests/queue.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const nap = ms => new Promise(r => setTimeout(r, ms)),
  order = [];
let hold = true,
  broken = false;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const said = JSON.parse(body).messages.at(-1).content,
    name = /JOB (\w+)/.exec(said)?.[1];
  order.push(name);
  let gone = false;
  res.on('close', () => {
    gone = true;
  });
  const out = content => gone || res.write(JSON.stringify({ message: { role: 'assistant', content }, done: false }) + '\n');
  while (hold && !gone && name !== 'chat') {
    out('. ');
    await nap(100);
  }
  if (broken) {
    res.statusCode = 500;
    return res.end(JSON.stringify({ error: 'no' }));
  }
  const block = (f, a, b) => `FILE: ${f}\n<<<<<<< OLD\n${a}\n=======\n${b}\n>>>>>>> NEW\n`;
  out(name === 'edit' ? block('a.js', 'one', 'ONE') + block('a.js', 'nine', 'NINE') + block('b.js', 'b', 'B') : `Done ${name}.`);
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 1000,
      eval_count: 30,
      eval_duration: 1e9
    }) + '\n'
  );
});

server.listen(0, '127.0.0.1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    url = `http://127.0.0.1:${server.address().port}`,
    env = { REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_CLAUDE_HOME: dir, REMAI_UPDATE: path.join(dir, 'update.json') };
  // A newer version whose tests passed, as GitHub would tell it.
  fs.writeFileSync(
    env.REMAI_UPDATE,
    JSON.stringify({ sha: 'abc1234', state: 'passed', to: '1.0.7', news: ['The queue shows what waits', 'A button installs the newest version'] })
  );
  fs.mkdirSync(home);
  const lines = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n',
    file = f => fs.readFileSync(path.join(home, f), 'utf8');
  fs.writeFileSync(path.join(home, 'a.js'), lines);
  fs.writeFileSync(path.join(home, 'b.js'), 'b\n');
  const h = harness(env);
  h.run(async () => {
    fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
    const { Projects } = require('../lib/projects');
    new Projects(h.data).add(home);
    const page = await h.start(),
      { until, step } = h,
      names = () => page.$$eval('.queued .job b', l => l.map(b => b.textContent.replace('Job ', '')));
    await until(() => /Update\s*Ready/.test(document.querySelector('#open-update')?.textContent || ''));
    assert.match(await page.textContent('#version'), /^1\.0\.\d+$/);
    await page.click('#open-update');
    await until(() => document.querySelector('#update')?.open);
    assert.match(
      await page.textContent('#update'),
      /From version 1\.0\.\d+ to 1\.0\.7.*A button installs the newest version.*no job or answer is running/s
    );
    await h.shot('54-update');
    await page.click('#update .btn.primary');
    await until(() => /Starting\. RemAI closes and opens again/.test(document.querySelector('#update')?.textContent || ''));
    assert.match(await page.textContent('#open-update'), /Working/);
    await page.keyboard.press('Escape');
    step('a newer version that passed its tests is offered, and one press starts it');
    const claude = new Client({ name: 'claude', version: '1' });
    await claude.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(__dirname, '..', 'bridge', 'server.js')],
        env: { ...process.env, ...env, REMAI_DATA: h.data, CLAUDE_PROJECT_DIR: home }
      })
    );
    const use = async (name, args) => (await claude.callTool({ name, arguments: args }, { timeout: 60000 })).content[0].text,
      give = n => use('local_job', { task: `JOB ${n}`, kind: 'general', title: `Job ${n}`, thread: 'Line', wait: false });
    await page.click('#queue');
    await until(() => /Nothing is waiting/.test(document.querySelector('#page').textContent));
    const first = await give('one');
    while (!order.length) await nap(50);
    for (const n of ['two', 'three', 'four']) await give(n);
    await until(() => document.querySelectorAll('.queued').length === 4);
    assert.deepEqual(await names(), ['one', 'two', 'three', 'four']);
    assert.equal(await page.textContent('#count'), '4');
    await page.click('[aria-label="Do this first: Job four"]');
    await until(() => document.querySelectorAll('.queued .job b')[1].textContent === 'Job four');
    await page.click('[aria-label="Do this later: Job two"]');
    await until(() => document.querySelectorAll('.queued .job b')[3].textContent === 'Job two');
    assert.deepEqual(await names(), ['one', 'four', 'three', 'two']);
    assert.ok(await page.isDisabled('[aria-label="Do this earlier: Job four"]'));
    await h.shot('50-queue');
    await page.click('[data-k=pause]');
    await until(() => /Jobs are paused/.test(document.querySelector('#page').textContent) && !document.querySelector('#paused').hidden);
    hold = false;
    await until(() => !document.querySelector('.job.running'));
    await nap(700);
    assert.deepEqual(order, ['one'], 'nothing new begins');
    await h.shot('51-paused', 'light');
    assert.match(await use('local_job', { task: 'x', kind: 'general', title: 'x', only_cost: true }), /user paused all jobs/);
    await page.click('#new');
    await page.fill('#input', 'JOB chat');
    await page.keyboard.press('Enter');
    await until(() => /Done chat/.test(document.querySelector('.reply')?.textContent || ''));
    assert.equal(order.at(-1), 'chat');
    await page.click('#queue');
    await page.click('[data-k=pause]');
    await until(() => !document.querySelector('.queued'));
    assert.deepEqual(order, ['one', 'chat', 'four', 'three', 'two']);
    step('the queue can be put in another order and paused, and chats go on');

    broken = true;
    await give('five');
    await until(() => document.querySelector('.queued .job.failed'));
    broken = false;
    await page.click('text=Try again');
    await until(() => !document.querySelector('.queued'));
    assert.deepEqual(order.slice(-2), ['five', 'five']);
    await page.click('#home');
    await page.click('.job.failed');
    await page.click('.jobcard .from button');
    await until(() => /Done five/.test(document.querySelector('#thread').textContent));
    assert.match(await use('follow_job', {}), /done {2}Job five/);
    step('a job that failed is tried again from the app');

    const said = await use('local_edit', { task: 'JOB edit', title: 'Two files', files: ['a.js', 'b.js'], thread: 'Line' }),
      id = /shared_chats|Chat id ([0-9a-f]{8})/.exec(said)[1];
    assert.equal(file('a.js'), lines.replace('one', 'ONE').replace('nine', 'NINE'));
    await page.click('#home');
    await page.click('.job >> text=Two files');
    await page.click('[aria-label="Undo, line 9"]');
    await until(() => document.querySelector('.commit .gone'));
    assert.equal(file('a.js'), lines.replace('one', 'ONE'));
    await page.click('[aria-label="Keep, line 1"]');
    await until(() => /Kept/.test(document.querySelector('.commit').textContent));
    await h.shot('52-each');
    assert.match(await use('follow_job', { job: id, show: 'summary' }), /THE USER UNDID A PART OF THIS IN REMAI: .*a\.js at line 9/);
    await page.click('[aria-label="Put it back, line 9"]');
    await until(() => !document.querySelector('.commit .gone'));
    assert.match(file('a.js'), /NINE/);
    await page.click('.commit .names >> text=b.js');
    await page.click('[aria-label="Undo, the whole file"]');
    await until(() => /Undone/.test(document.querySelector('.commit .view header').textContent));
    assert.equal(file('b.js'), 'b\n');
    fs.writeFileSync(path.join(home, 'b.js'), 'mine\n');
    await page.click('[aria-label="Put it back, the whole file"]');
    await until(() => /changed again since/.test(document.querySelector('.commit .bad')?.textContent || ''));
    assert.equal(file('b.js'), 'mine\n');
    await page.click('text=Keep all');
    await until(() => /You looked at all of it/.test(document.querySelector('.changes').textContent));
    assert.match(file('a.js'), /ONE[^]*NINE/);
    fs.writeFileSync(path.join(home, 'b.js'), 'b\n');
    await page.click('text=Undo these changes');
    await until(() => /then undone/.test(document.querySelector('.changes').textContent));
    assert.equal(file('a.js'), lines);
    step('each file and each block of a change is kept or undone by itself');
    await page.click('#queue');
    assert.ok(!/Messages from Windows/.test(await page.textContent('#page')));
    await page.click('#page >> text=Settings');
    await page.waitForSelector('#queue-settings[open] >> text=Messages from Windows');
    await page.click('#queue-settings [aria-label="Something long is done"]');
    await until(async () => (await remai.settings({})).tell?.done === false);
    await h.shot('53-queue-settings');
    await page.keyboard.press('Escape');
    step('what Windows says is chosen in the settings of the queue');
    // More projects and chats than fit: both names stay in sight, and a press on one goes there
    for (let i = 0; i < 24; i++) {
      const id = require('crypto').randomUUID();
      fs.writeFileSync(
        path.join(h.data, 'conversations', id + '.json'),
        JSON.stringify({
          id,
          title: `Chat ${i}`,
          createdAt: 1,
          updatedAt: Date.now() - i * 1000,
          messages: [{ role: 'user', content: 'x', at: 1 }]
        })
      );
    }
    await until(() => document.querySelectorAll('#list > .item').length > 20);
    const sees = () =>
      page.evaluate(() => {
        const l = document.querySelector('#list').getBoundingClientRect();
        return [...document.querySelectorAll('#list .part')].map(p => {
          const r = p.getBoundingClientRect();
          return r.top >= l.top - 1 && r.bottom <= l.bottom + 8;
        });
      });
    assert.deepEqual(await sees(), [true, true]);
    assert.ok(await page.evaluate(() => document.querySelector('#below').classList.contains('more')), 'there is more below');
    await page.evaluate(() => {
      document.querySelector('#list').scrollTop = 9999;
    });
    await until(() => document.querySelector('#list .part.under') && !document.querySelector('#below').classList.contains('more'));
    assert.deepEqual(await sees(), [true, true]);
    await h.shot('54-list-end');
    await page.click('#list .part >> text=Projects');
    await until(() => document.querySelector('#list').scrollTop === 0);
    step('the names of both parts of the list stay in sight');
    await claude.close();
    assert.deepEqual(h.problems, []);
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
