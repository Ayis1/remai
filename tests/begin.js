// The first steps when Ollama or a model is missing, and finding the way: opening
// and folding projects, starting work, adding rules, and the settings of a model.
// Usage: node tests/begin.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');

let has = [], pull;
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c; const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: has.map(name => ({ name, size: 7.7e9, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url === '/api/pull') { pull = { res, name: JSON.parse(body).model }; res.write(JSON.stringify({ status: 'pulling', total: 7.7e9, completed: 3.1e9 }) + '\n'); return; }
  if (req.url === '/api/chat') return res.end(JSON.stringify({ message: { role: 'assistant', content: 'In a.txt.' }, done: true, done_reason: 'stop', eval_count: 3, eval_duration: 1e9, prompt_eval_count: 5, prompt_eval_duration: 1e9 }) + '\n');
  json({ version: 'test', models: [] });
});
(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); const port = server.address().port, url = `http://127.0.0.1:${port}`; await new Promise(ok => { server.close(ok); server.closeAllConnections(); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')), game = path.join(dir, 'game'); fs.mkdirSync(path.join(game, 'Docs'), { recursive: true });
  fs.writeFileSync(path.join(game, 'a.txt'), 'one\n'); fs.writeFileSync(path.join(game, 'package.json'), '{"scripts":{"test":"node -e 0"}}'); fs.writeFileSync(path.join(game, 'Docs', 'plan.md'), '# Plan\n\n## Damage\n\nHalf from behind.\n');
  const h = harness({ REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_REGISTRY: url, REMAI_GITHUB: url, REMAI_CLAUDE_HOME: dir, REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"`, LOCALAPPDATA: dir });
  fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [game] })); fs.writeFileSync(path.join(h.data, 'projects.json'), JSON.stringify([{ id: 'p1', name: 'game', folder: game, edit: true }]));
  h.run(async () => {
    const page = await h.start(), { until, step } = h;
    await page.waitForSelector('#begin >> text=Get Ollama'); assert.equal(await page.locator('#composer').isVisible(), false); assert.equal(await page.locator('#hello').isVisible(), false); await h.shot('100-begin-ollama'); await h.shot('100-begin-ollama-light', 'light');
    await new Promise(ok => server.listen(port, '127.0.0.1', ok)); await page.waitForSelector('.starter', { timeout: 12000 }); assert.match(await page.textContent('#begin'), /One thing left.*It is installed and running/s); await h.shot('101-begin-model'); await h.shot('101-begin-model-light', 'light');
    const name = await page.locator('.starter b').first().evaluate(n => n.firstChild.data); await page.locator('.starter').first().click(); await until(() => /40%/.test(document.querySelector('#begin').textContent)); assert.equal(pull.name, name); await h.shot('102-begin-download');
    pull.res.end('{"error":"no space left"}\n'); await until(() => /no space left/.test(document.querySelector('#begin').textContent)); await page.locator('.starter').first().click(); await until(() => /40%/.test(document.querySelector('#begin').textContent)); has = [name]; pull.res.end('{"status":"success"}\n');
    await page.waitForSelector('#composer', { state: 'visible' }); assert.equal(await page.locator('#begin').isVisible(), false); assert.equal(await page.isVisible('#hello'), true);
    step('the first steps show what is missing, and go away when nothing is');

    await h.ask('hello'); await h.finished(); await h.about('game').catch(() => {}); await page.click('#new'); await h.about('game'); await page.fill('#input', 'hi'); await page.keyboard.press('Enter'); await h.finished();
    const row = page.locator('#list .project button').first(), subs = () => page.locator('.threads .item').count(), open = () => page.isVisible('#page h2 >> text=game');
    assert.equal(await subs(), 1); await row.click(); assert.ok(await open()); assert.equal(await subs(), 1, 'the first click only opens'); await row.click(); assert.equal(await subs(), 0); assert.ok(await open()); await page.click('#home'); await row.click(); assert.equal(await subs(), 0, 'and does not unfold either'); assert.ok(await open()); await row.click(); assert.equal(await subs(), 1);
    step('a project opens with the first click, and folds with the next');

    assert.match(await page.textContent('.connect'), /Claude does not know about RemAI in this project yet/); await h.shot('103-project'); await h.shot('103-project-light', 'light');
    await page.click('text=Start work'); await until(() => /Allow and use npm test/.test(document.querySelector('.proofs')?.textContent)); assert.equal(await page.locator('.connect').count(), 0, 'one thing at a time'); await h.shot('104-give'); await h.shot('104-give-light', 'light'); assert.equal(await page.isDisabled('#give .primary'), true);
    await page.click('text=Allow and use npm test'); await until(() => document.querySelector('.proofs [aria-pressed=true]').textContent === 'npm test'); assert.deepEqual((await page.evaluate(() => remai.projects()))[0].checks.map(c => [c.command, c.state, c.by]), [['npm test', 'yes', 'you']]);
    await page.fill('#give textarea', 'Make it blue'); await page.click('#give [data-what=ask]'); assert.equal(await page.inputValue('#give textarea'), 'Make it blue', 'what was written stays'); assert.equal(await page.isVisible('.proofs'), false); await page.click('#give >> text=Where in the code'); assert.equal(await page.inputValue('#give textarea'), 'Where in the code is decided ');
    await page.click('#give >> text=Cancel'); assert.equal(await page.locator('#give').count(), 0);
    step('starting work explains itself, and a check can be allowed right there');

    fs.writeFileSync(path.join(dir, 'auth.json'), '{"loggedIn":false}'); await page.click('.claude-first .set'); await page.waitForSelector('#page .bad >> text=Claude Code is not signed in'); assert.equal(await page.getAttribute('.claude-first .set', 'aria-checked'), 'false'); fs.rmSync(path.join(dir, 'auth.json'));
    fs.writeFileSync(path.join(h.data, 'claude.json'), JSON.stringify({ at: Date.now(), windows: { five_hour: { used: 0.26, resets: Date.now() + 36e5 }, seven_day: { used: 0.43, resets: Date.now() + 2e8 } } }));
    await page.click('.claude-first .set'); await until(() => document.querySelector('.claude-first .set').getAttribute('aria-checked') === 'true'); assert.equal(await page.locator('.claude-line').count(), 0, 'its settings are under Settings'); await page.click('.explain'); await page.waitForSelector('.about-claude >> text=on your Claude plan'); assert.ok(await page.$$eval('#page .about', l => l.length > 0 && l.every(n => n.offsetWidth > 100)), 'the rows keep their shape'); await h.shot('107-switch'); await h.shot('107-switch-light', 'light'); await page.click('.explain'); await until(() => !document.querySelector('.about-claude'));
    await page.click('.segment >> text=Settings'); await page.waitForSelector('.claude-line .use'); assert.match(await page.textContent('.claude-line'), /Your Claude limit.*5 hours26%This week43%/s); assert.ok(await page.$$eval('.claude-line select', l => l.every(s => s.offsetWidth > 140 && s.scrollWidth <= s.clientWidth)), 'the choices fit in their boxes'); await h.shot('107-claude'); await h.shot('107-claude-light', 'light');
    fs.writeFileSync(path.join(h.data, 'claude.json'), JSON.stringify({ at: Date.now(), windows: { five_hour: { used: 0.94, resets: Date.now() + 36e5 } } })); await until(() => /A local model does the work until.*94% of your 5-hour limit is used/s.test(document.querySelector('.claude-line').textContent)); await page.selectOption('.claude-line [aria-label^=How]', '80'); await page.selectOption('.claude-line [aria-label^=Which]', 'sonnet'); await until(async () => { const c = (await remai.projects())[0].claude; return c.on && c.limit === 80 && c.model === 'sonnet'; }); await page.click('.claude-first .set'); await until(() => /once Prioritise Claude limit is on/.test(document.querySelector('.claude-line').textContent));
    step('Claude first can be switched on, and shows how much of the limit is used');

    await page.click('.segment >> text=Settings'); await page.click('summary >> text=Project rules'); const values = () => page.$$eval('.rule textarea', l => l.map(t => t.value).join());
    const add = async (place, text) => { const line = page.locator('.addline', { has: page.locator(`[placeholder="${place}"]`) }); assert.equal(await line.locator('button').isDisabled(), true); await line.locator('input').fill(text); await line.locator('button').click(); };
    await add('Add a rule', 'Be kind.'); await until(() => document.querySelectorAll('.rule textarea').length === 1); await add('Add a file or folder', 'Docs/'); await until(() => document.querySelectorAll('.rule textarea').length === 2); assert.equal(await values(), 'Be kind.,Docs/');
    await page.click('text=Add a topic'); await page.fill('[placeholder=Damage]', 'Damage'); await page.fill('[placeholder="Docs/MASTER.md"]', 'Docs/plan.md'); await page.fill('[placeholder="How damage works"]', 'Nowhere'); await page.click('.topic >> text=Add topic'); await h.shot('105-rules'); 
    await page.waitForSelector('.rules .bad'); assert.match(await page.textContent('.rules .bad'), /no heading "Nowhere"/); await page.fill('[placeholder="How damage works"]', 'Damage'); await page.click('.topic >> text=Add topic'); await until(() => /Damage: “Damage” in Docs\/plan\.md/.test(document.querySelector('.rules')?.textContent || [...document.querySelectorAll('.rules')].map(n => n.textContent).join()) || [...document.querySelectorAll('.rule span')].some(n => /Docs\/plan\.md/.test(n.textContent)));
    await page.click('summary >> text=Checks'); await add('Add a command', 'npm run lint'); await until(async () => (await remai.projects())[0].checks.some(c => c.command === 'npm run lint'));
    step('rules, topics, limits and checks have a button that adds them');

    await page.click('#open-models'); await page.waitForSelector('#shop[open] >> text=On this PC'); await page.keyboard.press('Escape'); await page.click('#new'); await page.click('#model'); await page.locator('.pickrow').first().hover(); await h.shot('106-menu'); await page.click(`[aria-label="Settings of ${name}"]`); await page.waitForSelector('#shop[open] .tune .split'); await h.shot('106-model-settings');
    await page.selectOption('.tune select >> nth=-1', '32768'); await page.waitForSelector('.tune label .kept >> text=Saved'); await h.shot('108-saved'); await until(() => !document.querySelector('.tune label .kept')); assert.equal(await page.locator('.fitted').count(), 0);
    fs.writeFileSync(path.join(h.data, 'fit.json'), JSON.stringify({ best: { [name]: { 16384: { layers: 57, speed: 33.6, was: 21, at: Date.now() } } } })); await page.evaluate(() => lookAtFits()); await until(() => document.querySelectorAll('.fitted').length === 2 && /Fit it again/.test(document.querySelector('.split').textContent)); await page.locator('.split').scrollIntoViewIfNeeded(); await h.shot('109-fitted'); await h.shot('109-fitted-light', 'light');
    step('the settings of a model are one click away, say that they are saved, and show that it is fitted'); await h.app.close(); server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(h.problems, []);
  });
})();
