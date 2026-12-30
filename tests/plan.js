// A plan from Claude while the app is open: its steps, a question answered in
// the app, work that waits, and many changed files. Usage: node tests/plan.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { harness } = require('./harness');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const nap = ms => new Promise(r => setTimeout(r, ms)),
  bodies = [];
let script = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  bodies.push(JSON.parse(body));
  const now = script.shift() || { say: 'Nothing left.' };
  let gone = false;
  res.on('close', () => {
    gone = true;
  });
  const out = o =>
    gone ||
    res.write(
      JSON.stringify({ message: { role: 'assistant', content: '', ...o }, logprobs: [{ token: 'x', logprob: 0 }], done: false }) + '\n'
    );
  for (let i = 0; i < (now.slow || 0) && !gone; i++) {
    out({ content: `w${i} ` });
    await nap(100);
  }
  if (now.use) out({ tool_calls: [{ function: { name: now.use[0], arguments: now.use[1] || {} } }] });
  else out({ content: now.say || '' });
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
const edit = (p, old, now) => ({ use: ['edit_file', { path: p, old, new: now }] });

server.listen(0, '127.0.0.1', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'game'),
    url = `http://127.0.0.1:${server.address().port}`,
    env = { REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_CLAUDE_HOME: dir };
  const put = (f, t) => {
      fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true });
      fs.writeFileSync(path.join(home, f), t);
    },
    git = (...a) => execFileSync('git', a, { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  put('src/shop/price.js', 'exports.price = n => n;\n');
  put('src/shop/tax.js', 'exports.tax = () => 0;\n');
  put('check.js', 'process.exit(require("./src/shop/price").price(100) === 125 ? 0 : 1);\n');
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  const h = harness(env);
  h.run(async () => {
    fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
    const { Projects } = require('../lib/projects'),
      known = new Projects(h.data),
      p = known.add(home);
    known.setCheck(p.id, 'node check.js', 'yes', 'you');
    const page = await h.start(),
      { until, step } = h;
    const claude = new Client({ name: 'claude', version: '1' });
    await claude.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(__dirname, '..', 'bridge', 'server.js')],
        env: { ...process.env, ...env, REMAI_DATA: h.data, CLAUDE_PROJECT_DIR: home, CLAUDE_CODE_SESSION_ID: '' }
      })
    );
    const use = async (name, args) => (await claude.callTool({ name, arguments: args }, { timeout: 60000 })).content[0].text;
    const plan = [
      { title: 'Write the tax down', goal: 'tax is 25', files: ['src/shop/tax.js'] },
      { title: 'Use the tax in the price', goal: 'price adds it', check: 'node check.js' },
      { title: 'Show it in the shop', goal: 'shop shows it' }
    ];
    script = [
      edit('src/shop/tax.js', 'exports.tax = () => 0;', 'exports.tax = () => 25;'),
      { say: 'The tax is 25.' },
      { use: ['ask_question', { question: 'Should the price be rounded?', options: ['Round it', 'Keep the cents'] }] },
      edit(
        'src/shop/price.js',
        'exports.price = n => n;',
        "const { tax } = require('./tax');\nexports.price = n => Math.round(n * (1 + tax() / 100));"
      ),
      { say: 'Prices are rounded.', slow: 25 },
      ...[1, 2, 3, 4, 5, 6].map(n =>
        edit(
          `src/view/part${n}.js`,
          '',
          n === 6 ? Array.from({ length: 60 }, (_, i) => `exports.line${i} = ${i};`).join('\n') : `exports.part${n} = () => ${n};`
        )
      ),
      ...[1, 2, 3, 4].map(n => edit(`src/more/more${n}.js`, '', `exports.more${n} = ${n};`)),
      { say: 'Six parts.' }
    ];
    await use('local_work', { task: 'A shop with tax', title: 'Tax in the shop', thread: 'The shop', plan, wait: false });
    await page.click('.job >> text=Tax in the shop');
    await until(() => /Should the price be rounded/.test(document.querySelector('.question')?.textContent || ''));
    assert.match(await page.textContent('.steps'), /Write the tax downcommit \w{7}Use the tax/);
    assert.equal(await page.locator('.steps li.done').count(), 1);
    assert.match(await page.textContent('.jobcard'), /Waiting for an answer.*1 of 3 steps/s);
    await h.shot('40-question');
    await page.locator('.jobcard .steps').scrollIntoViewIfNeeded();
    await h.shot('40-steps');
    await page.click('.question >> text=Round it');
    await until(() => !document.querySelector('.question'));
    await until(
      () => !document.querySelector('#talk').hidden && /It works in a separate copy/.test(document.querySelector('.jobcard').textContent)
    );
    step('a question of a job is answered in the app');
    await page.fill('.say input', 'Short names, pl');
    await nap(1500);
    assert.equal(await page.inputValue('.say input'), 'Short names, pl');
    await page.locator('.say input').press('End');
    await page.keyboard.type('ease');
    await page.keyboard.press('Enter');
    await until(() => /3 of 3 steps/.test(document.querySelector('.jobcard').textContent), null, 20000);
    assert.ok(bodies.some(b => /The answer: Round it/.test(JSON.stringify(b.messages))));
    assert.ok(
      bodies.some(b => /Short names, please/.test(JSON.stringify(b.messages))),
      'the note arrived'
    );
    await until(
      () =>
        /^Done/.test(document.querySelector('.jobcard > p').textContent) &&
        /12 files changed/.test(document.querySelector('.changes')?.textContent || '')
    );
    assert.equal(await page.locator('.steps li.done').count(), 3);
    await h.shot('41-plan');
    step('a plan shows its steps, and hears a note while it works');
    await page.click('.path >> text=The shop');
    await until(() => document.querySelectorAll('#page .commit .names button:not([hidden])').length === 8);
    assert.match(await page.textContent('#page .commit .view'), /tax\.js.*exports\.tax = \(\) => 25/s);
    assert.equal(await page.textContent('#page .path'), 'Work›game›The shop', 'the thread is in the path');
    await page.hover('#page .commit .names >> text=part4.js');
    await nap(400);
    assert.deepEqual(
      await page.$$eval('#page .commit .names .plus', l => l.map(x => getComputedStyle(x).rotate).filter(r => r !== 'none')),
      [],
      'the numbers stay upright'
    );
    await page.click('#page .commit .names >> text=part4.js');
    assert.match(await page.textContent('#page .commit .view'), /part4\.js.*exports\.part4/s);
    assert.equal(await page.locator('#page .commit pre').count(), 1, 'one file at a time');
    await h.shot('42-commit');
    await h.shot('42-commit-light', 'light');
    await page.keyboard.press('ArrowDown');
    await until(() => /part5/.test(document.querySelector('#page .commit .view header').textContent));
    await page.click('#home');
    await page.click('#list .project button >> nth=0');
    await page.click('.sub >> text=The shop');
    assert.match(await page.textContent('#page .commit .view header'), /part5/, 'the picked file is remembered');
    await page.click('#page .commit .names >> text=part6.js');
    assert.equal(await page.locator('#page .commit ins:visible').count(), 25);
    await page.click('text=Show all 61 lines');
    assert.equal(await page.locator('#page .commit ins:visible').count(), 60);
    await page.click('text=Show all 12 files');
    assert.equal(await page.locator('#page .commit .names button:visible').count(), 12);
    assert.deepEqual(
      await page.$$eval(
        '#page .commit, #page .commit *',
        l =>
          l.filter(x => x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY) && !x.matches('.lines'))
            .length
      ),
      0,
      'nothing in it holds the wheel'
    );
    const top = q => page.$eval(q, n => n.getBoundingClientRect().top);
    const apart = () =>
      page.$eval('#page .commit .side', s => {
        const l = [...s.querySelectorAll('.names button:not([hidden])')].at(-1).getBoundingClientRect(),
          b = s.querySelector(':scope > .more').getBoundingClientRect();
        return b.top >= l.bottom;
      });
    await page.$eval('#page', p => {
      const c = p.querySelector('.commit').getBoundingClientRect();
      p.scrollTop += c.top + 400;
    });
    await page.waitForTimeout(150);
    assert.ok(await apart(), 'the button stays below the files');
    assert.ok((await top('#page .commit .side')) < -300, 'the list scrolls away with the page');
    assert.ok(await page.locator('#page .commit header >> text=Show less').isVisible());
    assert.ok((await top('#page .commit header')) >= -1, 'closing it is always in reach');
    await h.shot('44-long');
    await page.click('#page .commit header >> text=Show less');
    assert.equal(await page.locator('#page .commit ins:visible').count(), 25);
    assert.ok((await top('#page .commit')) >= -1, 'and it is still in sight');
    await page.click('text=Show fewer files');
    await page.locator('#page .commit .side > .more').scrollIntoViewIfNeeded();
    await h.shot('45-files');
    assert.equal(await page.locator('#page .commit .names button:visible').count(), 8);
    assert.ok(await apart());
    step('many changed files stand at the side, and one is shown');
    script = [
      { use: ['read_file', { path: 'src/shop/tax.js' }] },
      { ...edit('src/shop/tax.js', 'exports.tax = () => 25;', 'exports.tax = () => 20;'), slow: 12 },
      { say: 'Now 20.' }
    ];
    bodies.length = 0;
    const late = use('local_work', { task: 'tax is 20', title: 'Lower the tax', thread: 'The shop' });
    while (bodies.length < 2) await nap(50);
    put('src/shop/tax.js', 'exports.tax = () => 30;\n');
    await late;
    await page.click('.job >> text=Lower the tax');
    await until(() => /not in the project.*tax\.js was changed by someone else/s.test(document.querySelector('.asked')?.textContent || ''));
    await h.shot('43-waits');
    await page.click('text=Put it into the project');
    await until(() => /still does not fit/.test(document.querySelector('.asked').textContent));
    put('src/shop/tax.js', 'exports.tax = () => 25;\n');
    await page.click('#home');
    await page.click('.job >> text=Lower the tax');
    await page.click('text=Put it into the project');
    await until(() => !document.querySelector('.asked') && /1 file changed/.test(document.querySelector('.changes')?.textContent || ''));
    assert.match(fs.readFileSync(path.join(home, 'src/shop/tax.js'), 'utf8'), /=> 20/);
    step('work that does not fit waits, and is put in when there is room');
    const list = async why => {
      script = [{ say: 'Red.' }];
      const id = /Chat id (\w{8})/.exec(
        await use('local_job', {
          task: 'Which colour?',
          kind: 'general',
          title: 'Colour',
          thread: 'The shop',
          files: ['src/view/part6.js']
        })
      )[1];
      await use('follow_job', { job: id, went: 'corrected', why });
      return id;
    };
    await list('Colours were written into the code.');
    await list('It wrote colours into the code again.');
    const third = await list('Colours belong in the theme, not written in code.');
    script = [{ say: 'Blue.' }];
    await use('local_job', { task: 'And the sky?', kind: 'general', title: 'Sky', continues: third });
    await page.click('#home');
    await page.click('.job >> text=Sky');
    await until(() => /Goes on from Colour/.test(document.querySelector('.jobcard')?.textContent || ''));
    await until(() => /tokens saved for Claude|cost Claude about/.test(document.querySelector('.jobcard')?.textContent || ''));
    await page.click('.from button');
    await until(() => /Claude had to correct it: Colours belong/.test(document.querySelector('.jobcard')?.textContent || ''));
    await page.click('.path >> text=game');
    await until(() => /corrected the same thing 3 times/.test(document.querySelector('.lesson')?.textContent || ''));
    assert.match(await page.textContent('#page .totals'), /saved for Claude/);
    await h.shot('45-lesson');
    await page.fill('.lesson textarea', 'Colours belong in the theme.');
    await nap(1500);
    assert.equal(await page.inputValue('.lesson textarea'), 'Colours belong in the theme.');
    await page.click('text=Make it a rule');
    await until(() => !document.querySelector('.lesson'));
    assert.match(await use('project_rules', {}), /R1 {2}Colours belong in the theme\./);
    assert.doesNotMatch(await use('project_rules', {}), /KEEPS COMING BACK/);
    step('what was saved, how it went, and a correction that keeps coming back becomes a rule');
    await claude.close();
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    assert.deepEqual(h.problems, []);
  });
});
