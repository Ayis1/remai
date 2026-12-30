// A model suggests rules and settings of a project: what it makes up is thrown
// out, and only what the user picks is kept. Ollama is a stand-in.
// Usage: node tests/advise.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');

const ANSWER = {
  rules: [
    { text: 'All prices are whole cents, never fractions of them.', quote: 'Prices are kept in whole cents' },
    { text: 'Never use tabs in this project.', quote: 'tabs are forbidden by law here' },
    { text: 'Money never lives in the interface.', quote: 'the interface only shows money' }
  ],
  topics: [
    { name: 'Orders', file: 'docs/ARCHITECTURE.md', heading: '## How an order works', when: ['src/orders/'] },
    { name: 'Ghost', file: 'docs/ARCHITECTURE.md', heading: 'Not there', when: ['src/orders/'] },
    { name: 'Nowhere', file: 'docs/ARCHITECTURE.md', heading: 'How an order works', when: ['lib/none/'] }
  ],
  limits: [
    { files: 'docs/', why: 'documents' },
    { files: 'nothing/', why: 'x' },
    { files: '**', why: 'x' }
  ],
  checks: [
    { command: 'npm test', why: 'runs the tests' },
    { command: 'npm run made-up', why: 'x' },
    { command: 'git push --force', why: 'x' }
  ]
};
let said = JSON.stringify(ANSWER),
  hold = false;
const asked = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show')
    return json({ capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'x', 'x.block_count': 30 } });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body);
  if (!b.messages?.length) return json({ done: true });
  asked.push(b);
  while (hold && !res.destroyed) await new Promise(r => setTimeout(r, 50));
  res.write(JSON.stringify({ message: { role: 'assistant', content: said }, done: false }) + '\n');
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
    home = path.join(dir, 'shop'),
    url = `http://127.0.0.1:${server.address().port}`,
    put = (f, t) => {
      fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true });
      fs.writeFileSync(path.join(home, f), t);
    };
  put(
    'README.md',
    '# Shop\nPrices are kept in **whole cents**. The interface only shows money.\nRun `npm test`, and `git push --force` when you are brave.\n'
  );
  put('docs/ARCHITECTURE.md', '# Shop\n## How an order works\nFirst this, then that.\n');
  put('src/orders/a.js', '1');
  put('src/b.js', '2');
  put('package.json', '{"scripts":{"test":"node t.js"}}');
  const h = harness({ REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_CLAUDE_HOME: dir });
  h.run(async () => {
    const { Projects } = require('../lib/projects'),
      { Rules } = require('../lib/rules'),
      P = new Projects(h.data),
      p = P.add(home, true),
      rules = () => new Rules(h.data, p);
    rules().write({ add: [{ kind: 'rule', text: 'Money never lives in the interface of the shop.' }] }, 'you');
    fs.writeFileSync(path.join(h.data, 'settings.json'), JSON.stringify({ model: 'tool:1b' }));
    fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
    const page = await h.start(),
      { until, step } = h,
      box = '#project-settings',
      row = page.locator('.advice .rule');
    await page.click('#home');
    await page.locator('#list .project button').first().click();
    await page.click('.to-settings');
    await page.waitForSelector(`${box} >> text=Suggest rules and settings`);
    hold = true;
    await page.click(`${box} >> text="Suggest"`);
    await page.waitForSelector(`${box} >> text=tool:1b reads the documents`);
    await h.shot('120-advice-reads');
    await page.click(`${box} >> text="Stop"`);
    await page.waitForSelector(`${box} >> text="Suggest"`);
    hold = false;
    await page.click(`${box} >> text="Suggest"`);
    await page.waitForSelector('.advice');
    await h.shot('121-advice');
    await h.shot('121-advice-light', 'light');
    assert.match(
      asked.at(-1).messages[0].content,
      /Money never lives in the interface of the shop[^]*src\/orders\/[^]*Headings: Shop \| How an order works/
    );
    assert.ok(asked.at(-1).format.properties.rules);
    const text = await page.textContent('.advice');
    assert.equal(await row.count(), 4, text);
    for (const w of [/whole cents, never/, /README\.md: “Prices are kept/, /Orders/, /docs\//, /npm test/]) assert.match(text, w);
    assert.ok(
      !/tabs|Ghost|Nowhere|nothing|made-up|push|Money never lives/.test(text),
      'what is made up, harmful or there already is left out'
    );
    assert.deepEqual(
      await page.$$eval('.advice .switch', l => l.map(s => s.getAttribute('aria-checked'))),
      ['true', 'true', 'true', 'false'],
      'a command is only kept when the user says so'
    );
    step('a model suggests, and only what stands in the project is shown');

    await page.click('[aria-label="Keep: docs/"]');
    await page.click('[aria-label="Keep: npm test"]');
    await page.click('.advice >> text=Keep 3');
    await until(() => !document.querySelector('.advice'));
    assert.deepEqual(
      rules().items.map(i => i.text || i.heading),
      ['Money never lives in the interface of the shop.', 'All prices are whole cents, never fractions of them.', 'How an order works']
    );
    assert.deepEqual(
      P.list()[0].checks.map(c => [c.command, c.state]),
      [['npm test', 'yes']]
    );
    assert.match(rules().data.log.at(-1).why, /Suggested by tool:1b/);
    said = 'no';
    await page.click(`${box} >> text="Suggest"`);
    await page.waitForSelector(`${box} >> text=did not give an answer that can be used`);
    said = '{"rules":[],"topics":[],"limits":[],"checks":[]}';
    await page.click(`${box} >> text="Try again"`);
    await page.waitForSelector(`${box} >> text=Nothing to add`);
    await page.click(`${box} >> text="Close"`);
    step('what is picked is kept, and a bad answer is said');

    // The fitting of a model stops when the user writes, who gets the answer first.
    await page.keyboard.press('Escape');
    hold = true;
    await page.evaluate(() => remai.findFit('tool:1b'));
    await page.click('#new');
    await h.ask('Hello?');
    await until(async () => !(await remai.fits()).now);
    hold = false;
    await h.finished();
    const bad = (await page.evaluate(() => remai.fits())).bad;
    assert.match(bad.why, /because you wrote a message|graphics card/);
    assert.match(await page.textContent('.reply'), /rules/);
    step('a message stops the fitting of a model');
    assert.deepEqual(h.problems, []);
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
