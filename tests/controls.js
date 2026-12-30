// How much a model thinks, picked in the chat; menus, dropdowns, the settings of a
// model, and who did a web search. Usage: node tests/controls.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');

let wordy = 0; // how many tokens a model thinks that may think
const sent = [],
  MODELS = {
    'deep:9b': { values: [false, 'low', 'medium', 'xhigh'], default: 'medium' },
    'always:9b': { values: ['low', 'high'], default: 'high' },
    'plain:3b': { values: [false, true], default: true }
  };
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags')
    return json({ models: Object.keys(MODELS).map((name, i) => ({ name, size: (3 - i) * 1e9, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show')
    return json({ capabilities: ['completion', 'thinking', 'tools'], model_info: {}, thinking: MODELS[JSON.parse(body).model] });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  sent.push(JSON.parse(body));
  if (sent.at(-1).think)
    for (let i = 0; i < wordy && !res.destroyed; i++) {
      res.write(
        JSON.stringify({
          message: { role: 'assistant', content: '', thinking: ' hm' },
          logprobs: [{ token: ' hm', logprob: 0, top_logprobs: [] }],
          done: false
        }) + '\n'
      );
      if (i % 200 === 0) await new Promise(r => setTimeout(r, 2));
    }
  res.write(JSON.stringify({ message: { role: 'assistant', content: 'Yes.' }, done: false }) + '\n');
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 10,
      eval_count: 3,
      eval_duration: 1e9
    }) + '\n'
  );
});
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`,
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
    home = path.join(dir, 'MMO');
  fs.mkdirSync(home);
  const h = harness({ REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_CLAUDE_HOME: dir });
  fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
  const { Projects } = require('../lib/projects');
  new Projects(h.data).add(home, true);
  h.run(async () => {
    const page = await h.start(),
      { until } = h,
      last = () => sent.filter(b => b.messages.at(-1).role === 'user').at(-1),
      say = async t => {
        await h.ask(t);
        await h.finished();
        return last().think;
      };
    const use = async name => {
      await page.click('#new');
      await page.click('#model');
      await page.locator('#models .pick', { hasText: name }).click();
      await until(n => document.querySelector('#model-name').textContent === n, name);
    };
    const level = async () => ((await page.locator('#think-level').count()) ? page.textContent('#think-level') : 'Off'),
      choose = h.think,
      about = () => page.textContent('#think small');
    await use('deep:9b');
    assert.equal(await level(), 'Medium');
    assert.equal(await say('one'), 'medium');
    assert.deepEqual(await h.levels(), ['Off', 'Low', 'Medium', 'Very high']);
    assert.equal(await about(), 'As much as it usually does.');
    await h.shot('80-thinking');
    assert.ok(
      await page.evaluate(() => {
        const m = document.querySelector('#models'),
          was = m.style.maxHeight;
        m.style.maxHeight = '260px';
        m.scrollTop = 999;
        const near =
          m.scrollTop > 20 && Math.abs(document.querySelector('#think').getBoundingClientRect().top - m.getBoundingClientRect().top) < 3;
        m.style.maxHeight = was;
        return near;
      }),
      'thinking stays at the top while the models scroll'
    );
    await page.locator('#think .button-group button', { hasText: 'Very high' }).click();
    assert.ok(await page.locator('#models.menu').isVisible(), 'it stays open, so that both can be picked');
    assert.equal(await about(), 'More is slower, and better on hard questions.');
    await page.keyboard.press('Escape');
    await page.click('#more-of');
    await page.waitForTimeout(350);
    assert.ok(
      await page.$$eval(
        '#ctx button',
        l => l.length === 2 && l.every((b, i) => !i || b.getBoundingClientRect().top >= l[i - 1].getBoundingClientRect().bottom)
      ),
      'the choices stand below each other'
    );
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('#plan').isVisible());
    await page.click('#plan');
    assert.equal(await page.locator('#plan').count(), 0);
    assert.equal(await level(), 'Very high');
    assert.equal(await say('two'), 'xhigh');
    await choose('Off');
    assert.equal(await level(), 'Off');
    assert.equal(await say('three'), false);
    await use('always:9b');
    assert.equal(await level(), 'Low', 'it cannot stop thinking');
    assert.equal(await say('four'), 'low');
    assert.equal((await h.levels()).length, 2);
    await page.keyboard.press('Escape');
    await choose('High');
    assert.equal(await say('five'), 'high');
    await use('plain:3b');
    assert.equal(await level(), 'High');
    assert.equal(await say('six'), true);
    await page.click('#new');
    assert.deepEqual(await h.levels(), ['Off', 'Low', 'Medium', 'High']);
    assert.equal(await about(), 'As long as it needs.');
    await h.shot('85-effort');
    await page.keyboard.press('Escape');
    await choose('Off');
    assert.equal(await level(), 'Off');
    assert.equal(await say('seven'), false);
    await choose('Low');
    wordy = 3000;
    assert.equal(await say('eight'), false, 'it had to answer from its thoughts');
    assert.equal(sent.at(-2).think, true);
    assert.match(await page.locator('.reply').last().innerText(), /reached its limit for thinking/);
    await choose('High');
    assert.equal(await say('nine'), true);
    wordy = 0;
    await use('deep:9b');
    assert.equal(await level(), 'Very high', 'remembered for each model');
    h.step('how much it thinks is picked with the model, with the levels it has');
    {
      const opts = () => last().options,
        off = () => opts().num_gpu === 0 && opts().use_mmap,
        kept = () => JSON.parse(fs.readFileSync(path.join(h.data, 'settings.json'), 'utf8')),
        row = () => page.innerText('#speed');
      const speed = async name => {
        await page.click('#speed');
        await page.click(`#ctx [role=radio]:has-text("${name}")`);
        await until(n => document.querySelector('.speeds header b').textContent === n, name);
        await page.keyboard.press('Escape');
        await until(() => document.querySelector('#ctx').hidden);
      };
      assert.ok(!off(), 'at first the card is used');
      assert.match(await row(), /Max/);
      await speed('Low');
      assert.deepEqual([kept().fullSpeed, kept().mode], [false, 'quiet']);
      assert.match(await row(), /Low/);
      await say('slowly');
      assert.ok(off(), 'it keeps off the card');
      const usual = opts().num_thread;
      await page.click('#speed');
      await until(() => document.querySelector('#ctx .told > span'));
      const high = await page.$$eval('#ctx .well i', l => l.map(i => Math.round(i.getBoundingClientRect().height)));
      assert.ok(high.length === 4 && high.every((x, i) => !i || x > high[i - 1]), `faster is higher: ${high}`);
      assert.equal(await page.locator('#ctx .filled').count(), 2);
      await page.waitForTimeout(400);
      await h.shot('86-speed');
      assert.ok(
        await page.$eval('#ctx', m => {
          const r = m.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= document.querySelector('#speed').getBoundingClientRect().top && m.scrollWidth <= m.clientWidth;
        }),
        'it stands above the row'
      );
      assert.ok(
        !/tokens per second/.test(await page.textContent('.speeds footer')) ||
          /\d tokens per second/.test(await page.textContent('.speeds footer')),
        'no unit without a number'
      );
      const tall = await page.$eval('#ctx', m => m.offsetHeight);
      await page.keyboard.press('ArrowRight');
      await until(() => document.querySelector('.speeds header b').textContent === 'Balanced');
      assert.equal(await page.$eval('#ctx', m => m.offsetHeight), tall, 'nothing moves');
      await h.shot('86-speed-light', 'light');
      await page.keyboard.press('ArrowRight');
      await until(() => document.querySelector('.speeds header b').textContent === 'Max');
      assert.equal(await page.$eval('#ctx', m => m.offsetHeight), tall);
      await page.keyboard.press('Escape');
      assert.equal(kept().fullSpeed, true);
      await speed('Minimal');
      await say('softly');
      assert.ok(off() && opts().num_thread < usual);
      await speed('Balanced');
      await say('together');
      assert.ok(opts().num_gpu !== 0 && opts().num_thread === usual && opts().use_mmap, 'the card is used, with threads to spare');
      await speed('Max');
      await say('at full speed');
      assert.ok(opts().num_thread === undefined && opts().use_mmap === undefined);
      h.step('one scale from slow to fast, and each step holds from the next message on');
    }

    await page.locator('#list .project').click({ button: 'right' });
    const lines = () =>
      page.$$eval('#ctx button', l =>
        l.map(b => {
          const r = document.createRange();
          r.selectNodeContents(b);
          return (
            Math.max(...[...r.getClientRects()].map(x => x.bottom)) - Math.min(...[...r.getClientRects()].map(x => x.top)) < 30 &&
            b.scrollWidth <= b.clientWidth
          );
        })
      );
    assert.deepEqual(await lines(), [true]);
    await h.shot('81-menu');
    await page.click('#ctx button');
    assert.match(await page.textContent('#ctx'), /Jobs are kept/);
    assert.deepEqual(await lines(), [true]);
    await page.keyboard.press('Escape');
    h.step('the menu of a project keeps its words on one line');

    await page.click('#model');
    await page.click('text=Add models');
    await page.locator('#shop .card', { hasText: 'deep:9b' }).locator('.tuning').click();
    await page.waitForSelector('.tune');
    assert.equal(await page.getAttribute('#model', 'aria-expanded'), 'false');
    const fits = await page.evaluate(() => {
      const t = document.querySelector('.tune'),
        c = t.closest('.entry').getBoundingClientRect();
      return [...t.querySelectorAll('b, small, input, select, textarea')].every(n => {
        const r = n.getBoundingClientRect();
        return r.left >= c.left + 12 && r.right <= c.right - 12 && r.bottom <= c.bottom;
      });
    });
    assert.ok(fits, 'everything is inside the card of the model');
    await h.shot('82-settings');
    const pickMind = page.locator('.tune select').last();
    await pickMind.click();
    await until(() => getComputedStyle([...document.querySelectorAll('.tune select')].at(-1), '::picker-icon').rotate === '225deg');
    await page.evaluate(() => app.set(s => ({ models: s.models.map(m => ({ ...m })) })));
    assert.ok(await page.evaluate(() => document.querySelector('.tune select:open')), 'news does not close a list that is open');
    await h.shot('83-dropdown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await until(async () => (await remai.settings({})).tuning?.['deep:9b']?.context === 8192);
    assert.deepEqual(await page.$$eval('.tune select', l => [...l[0].options].map(o => o.text)), [
      'Default, medium',
      'Low',
      'Medium',
      'Very high'
    ]);
    await page.keyboard.press('Escape');
    if (await page.locator('#shop').isVisible()) await page.keyboard.press('Escape');
    h.step('the settings of a model stand in its card, and dropdowns open with their own chevron');

    const by = t => page.evaluate(t => app.through(t), t);
    assert.equal((await by("x\n\n[Found with RemAI's own search: DuckDuckGo, GitHub]")).name, 'RemAI, DuckDuckGo, GitHub');
    assert.equal((await by("x\n\n[Read with RemAI's own search]")).name, 'RemAI');
    assert.equal(await by('[Found with Exa, the backup]\nmore of a page'), null);
    const exa = await by('x\n\n[Found with Exa, the backup, because: RemAI itself: the search engine wants a break.]');
    assert.equal(exa.name, 'Exa');
    assert.ok(exa.backup);
    assert.match(exa.why, /wants a break/);
    await page.locator('#list .item', { hasText: 'one' }).click();
    await page.waitForSelector('.reply');
    await page.evaluate(() => {
      const parts = ["[Found with RemAI's own search: DuckDuckGo]", '[Found with Exa, the backup, because: Nothing was found.]'].map(
        (r, i) => ({
          kind: 'tool',
          id: 's' + i,
          tool: 'web_search',
          status: 'done',
          ms: 1200,
          args: { query: 'weather in Copenhagen tomorrow' },
          result: 'Title: x\n\n' + r
        })
      );
      app.set(s => ({
        chat: { ...s.chat, messages: [...s.chat.messages, { role: 'assistant', id: 'searched', model: 'deep:9b', content: '', parts }] }
      }));
    });
    assert.ok(
      !(await page.$$eval('.step summary', l => l.map(n => n.textContent).join())).match(/DuckDuckGo|Exa/),
      'the line itself does not say who searched'
    );
    assert.deepEqual(await page.$$eval('.step .by', l => l.map(n => n.textContent.split('.')[0])), ['RemAI, DuckDuckGo', 'Exa']);
    const line_ = page.locator('.step:has(.by) details').last();
    await line_.evaluate(d => {
      d.open = false;
    });
    assert.ok(!(await line_.locator('.by').isVisible()));
    await line_.locator('summary').click();
    assert.ok(await line_.locator('.by').isVisible());
    await h.shot('84-search');
    h.step('a web search says who did it');
    await page.evaluate(() => {
      const part = {
        kind: 'tool',
        id: 'pages',
        tool: 'web_search',
        status: 'done',
        ms: 1300,
        args: { query: 'courier jacket colour' },
        result:
          "Title: Courier jackets\nURL: https://www.example.com/jackets\nA jacket for couriers.\nWith a second line.\n\nTitle: Apply as a courier\nURL: https://jobs.example.org/en/apply\nDeliver in the evenings.\n\nAnd one more paragraph.\n\nTitle: Odd\nURL: javascript:alert(1)\n\n\n[Found with RemAI's own search: DuckDuckGo]"
      };
      app.set(s => ({
        chat: {
          ...s.chat,
          messages: [...s.chat.messages, { role: 'assistant', id: 'paged', model: 'deep:9b', content: '', parts: [part] }]
        }
      }));
    });
    assert.deepEqual(
      await page.$$eval('.found-pages li', l =>
        l.map(n => [n.querySelector('button').textContent, n.querySelector('small').textContent, n.querySelector('p').textContent])
      ),
      [
        ['Courier jackets', 'example.com', 'A jacket for couriers.\nWith a second line.'],
        ['Apply as a courier', 'jobs.example.org', 'Deliver in the evenings.\n\nAnd one more paragraph.'],
        ['Odd', '', '']
      ]
    );
    assert.match(await page.textContent('.reply:last-child .step'), /Came back, 3 pages/);
    await page.click('.reply:last-child .step summary');
    await page.locator('.found-pages').scrollIntoViewIfNeeded();
    await h.shot('110-pages');
    await h.shot('110-pages-light', 'light');
    h.step('an opened search shows each page by itself');
    assert.deepEqual(h.problems, []);
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
