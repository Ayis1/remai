// The first steps when Ollama or a model is missing, and finding the way: opening
// and folding projects, starting work, adding rules, and the settings of a model.
// Usage: node tests/begin.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');

let has = [],
  pull;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags') return json({ models: has.map(name => ({ name, size: 7.7e9, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (req.url === '/api/pull') {
    pull = { res, name: JSON.parse(body).model };
    res.write(JSON.stringify({ status: 'pulling', total: 7.7e9, completed: 3.1e9 }) + '\n');
    return;
  }
  if (req.url === '/api/chat')
    return res.end(
      JSON.stringify({
        message: { role: 'assistant', content: 'In a.txt.' },
        done: true,
        done_reason: 'stop',
        eval_count: 3,
        eval_duration: 1e9,
        prompt_eval_count: 5,
        prompt_eval_duration: 1e9
      }) + '\n'
    );
  json({ version: 'test', models: [] });
});
(async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port,
    url = `http://127.0.0.1:${port}`;
  await new Promise(ok => {
    server.close(ok);
    server.closeAllConnections();
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
    game = path.join(dir, 'game');
  fs.mkdirSync(path.join(game, 'Docs'), { recursive: true });
  fs.writeFileSync(path.join(game, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(game, 'package.json'), '{"scripts":{"test":"node -e 0"}}');
  fs.writeFileSync(path.join(game, 'Docs', 'plan.md'), '# Plan\n\n## Damage\n\nHalf from behind.\n');
  const h = harness({
    REMAI_VRAM: String(16 * 1024 ** 3),
    REMAI_OLLAMA: url,
    REMAI_CATALOG: url,
    REMAI_REGISTRY: url,
    REMAI_GITHUB: url,
    REMAI_CLAUDE_HOME: dir,
    REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"`,
    LOCALAPPDATA: dir
  });
  fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [game] }));
  fs.writeFileSync(path.join(h.data, 'projects.json'), JSON.stringify([{ id: 'p1', name: 'game', folder: game, edit: true }]));
  h.run(async () => {
    const page = await h.start(),
      { until, step } = h;
    await page.waitForSelector('#begin >> text=Get Ollama');
    assert.equal(await page.locator('#composer').isVisible(), false);
    assert.equal(await page.locator('#hello').isVisible(), false);
    await h.shot('100-begin-ollama');
    await h.shot('100-begin-ollama-light', 'light');
    await new Promise(ok => server.listen(port, '127.0.0.1', ok));
    await page.waitForSelector('.starter', { timeout: 12000 });
    assert.match(await page.textContent('#begin'), /One thing left.*It is installed and running/s);
    await h.shot('101-begin-model');
    await h.shot('101-begin-model-light', 'light');
    const name = await page
      .locator('.starter b')
      .first()
      .evaluate(n => n.firstChild.data);
    await page.locator('.starter').first().click();
    await until(() => /40%/.test(document.querySelector('#begin').textContent));
    assert.equal(pull.name, name);
    await h.shot('102-begin-download');
    pull.res.end('{"error":"no space left"}\n');
    await until(() => /no space left/.test(document.querySelector('#begin').textContent));
    await page.locator('.starter').first().click();
    await until(() => /40%/.test(document.querySelector('#begin').textContent));
    has = [name];
    pull.res.end('{"status":"success"}\n');
    await page.waitForSelector('#composer', { state: 'visible' });
    assert.equal(await page.locator('#begin').isVisible(), false);
    assert.equal(await page.isVisible('#hello'), true);
    assert.ok(await page.locator('#input').evaluate(n => n.offsetHeight >= 20), 'there is a place to write');
    await page.fill('#input', 'a\nb\nc');
    assert.ok(await page.locator('#input').evaluate(n => n.offsetHeight >= 60), 'it grows with the text');
    await page.fill('#input', '');
    step('the first steps show what is missing, and go away when nothing is');

    await h.ask('hello');
    await h.finished();
    await h.about('game').catch(() => {});
    await page.click('#new');
    await h.about('game');
    await page.fill('#input', 'hi');
    await page.keyboard.press('Enter');
    await h.finished();
    const row = page.locator('#list .project button').first(),
      subs = () => page.locator('.threads .item').count(),
      open = () => page.isVisible('#page h2 >> text=game');
    assert.equal(await subs(), 1, 'a chat of it is open');
    await page.click('#home');
    assert.equal(await subs(), 0, 'it folds when you leave');
    await row.click();
    assert.ok(await open());
    assert.equal(await subs(), 1, 'one click opens and unfolds');
    await row.click();
    assert.equal(await subs(), 1, 'and it stays so');
    await page.click('.threads .item button');
    await until(() => app.get().id && document.querySelectorAll('.threads .item').length === 1);
    await page.click('#new');
    await until(() => !document.querySelector('.threads'));
    await page.click('#home');
    const still = () => page.$eval('.fold .i', n => [getComputedStyle(n).translate, getComputedStyle(n).rotate].join());
    await page.mouse.move(700, 700);
    await page.waitForTimeout(350);
    const at = await still();
    await page.hover('.fold');
    await page.waitForTimeout(350);
    assert.equal((await still()).replace('none', '0px'), at.replace('none', '0px'), 'the arrow stays still when pointed at');
    await page.click('.fold');
    assert.equal(await subs(), 1, 'the arrow looks in without going there');
    assert.ok(!(await open()));
    await page.click('#queue');
    assert.equal(await subs(), 1, 'until another project is entered');
    await row.click();
    step('a project unfolds when you are in it, and folds when you leave');

    assert.match(await page.textContent('.connect'), /Let Claude and RemAI work together.*it answers there/);
    await h.shot('103-project');
    await h.shot('103-project-light', 'light');
    assert.equal(await page.locator('#page [role=tab]').count(), 0);
    assert.equal(await page.textContent('.work-head'), 'Work');
    assert.ok(
      await page.evaluate(() => {
        const [a, b, r] = ['#page header .answers .chip', '.to-settings', '#page header .answers'].map(q =>
          document.querySelector(q).getBoundingClientRect()
        );
        return a.top === b.top && a.left - r.left < 2 && r.right - b.right < 2;
      }),
      'Settings is on the same line, on the right'
    );
    await page.click('text=Start or schedule work');
    assert.equal(await page.getAttribute('#give .kind:first-child', 'data-what'), 'claude');
    assert.equal(await page.getAttribute('#give .kind:first-child', 'aria-checked'), 'true', 'work from Claude is what is usual');
    assert.match(await page.textContent('#give'), /Every day, every 2 hours from 08:00 to midnight/);
    await h.shot('104-first');
    await page.click('#give [data-what=goal]');
    assert.match(await page.textContent('#give .primary'), /Start/);
    await until(
      () =>
        document.querySelector('#giving[open]') &&
        /Allow and use npm test/.test(document.querySelector('[aria-label="Check the work"]').textContent)
    );
    await h.shot('104-give');
    await h.shot('104-give-light', 'light');
    assert.equal(await page.isDisabled('#give .primary'), true);
    assert.ok(
      await page.$eval('#give .scroll', n => innerHeight < 740 || n.scrollHeight <= n.clientHeight + 1),
      'all of it is in sight, on a screen that is not as small as that of GitHub'
    );
    await page.selectOption('[aria-label="Check the work"]', 'allow npm test');
    await until(() => document.querySelector('[aria-label="Check the work"]').value === 'npm test');
    assert.deepEqual(
      (await page.evaluate(() => remai.projects()))[0].checks.map(c => [c.command, c.state, c.by]),
      [['npm test', 'yes', 'you']]
    );
    await page.selectOption('[aria-label="Check the work"]', 'own');
    await page.fill('#give .own input', 'npm run own');
    await page.keyboard.press('Enter');
    await until(() => document.querySelector('[aria-label="Check the work"]').value === 'npm run own');
    assert.equal(await page.isVisible('#giving'), true, 'Enter there starts nothing');
    await page.evaluate(() => remai.setCheck('p1', 'npm run own', ''));
    await page.fill('#give textarea', 'Make it blue');
    await page.click('#give [data-what=ask]');
    assert.equal(await page.inputValue('#give textarea'), 'Make it blue', 'what was written stays');
    assert.equal(await page.isVisible('[aria-label="Check the work"]'), false);
    await page.keyboard.press('Escape');
    await page.click('text=Start or schedule work');
    assert.equal(await page.inputValue('#give textarea'), 'Make it blue', 'also when the window was closed');
    await page.click('#give [data-what=goal]');
    await page.click('#give >> text=Repeat');
    assert.match(await page.textContent('#give .primary'), /Save/);
    await page.click('#give .plan >> text=Sat');
    await page.click('#give .plan >> text=Sun');
    await page.fill('#give input[type=time]', '02:30');
    await until(() => /Monday to Friday at 02:30/.test(document.querySelector('#give').textContent));
    await h.shot('104-repeat');
    await h.shot('104-repeat-light', 'light');
    await page.click('#give .primary');
    await until(
      () =>
        !document.querySelector('dialog[open]') &&
        /Make it blue.*Monday to Friday at 02:30 · Change something/.test(document.querySelector('#page .times')?.textContent)
    );
    {
      const [t] = await page.evaluate(() => remai.times());
      assert.equal(t.what, 'goal');
      assert.equal(t.project, 'p1');
      assert.equal(t.wake, false);
    }
    await h.shot('104-planned');
    await page.click('[aria-label^="Change Make"]');
    assert.equal(await page.inputValue('#give textarea'), 'Make it blue');
    await page.click('#give >> text=Cancel');
    await page.click('[aria-label^="Remove Make"]');
    await page.click('.times >> text=Remove?');
    await until(() => !document.querySelector('#page .times'));
    await page.click('text=Start or schedule work');
    await page.click('#give >> text=Cancel');
    assert.equal(await page.isVisible('#giving'), false);
    step('starting work explains itself, once or again and again, and a check can be allowed right there');

    fs.writeFileSync(path.join(dir, 'auth.json'), '{"loggedIn":false}');
    assert.equal(await page.locator('.claude-switch').count(), 0, 'it is under Settings');
    await page.click('.to-settings');
    await page.waitForSelector('.claude-switch');
    await page.click('.claude-switch .switch');
    await page.waitForSelector('#project-settings .bad >> text=Claude Code is not signed in');
    assert.equal(await page.getAttribute('.claude-switch .switch', 'aria-checked'), 'false');
    fs.rmSync(path.join(dir, 'auth.json'));
    fs.writeFileSync(
      path.join(h.data, 'claude.json'),
      JSON.stringify({
        at: Date.now(),
        windows: { five_hour: { used: 0.26, resets: Date.now() + 36e5 }, seven_day: { used: 0.43, resets: Date.now() + 2e8 } }
      })
    );
    await page.waitForSelector('.claude-line.off');
    assert.ok(await page.$$eval('.claude-line select', l => l.every(s => s.disabled)), 'off, there is nothing to choose');
    assert.deepEqual(await page.$$eval('.group h3', l => l.map(n => n.textContent)), [
      'Claude settings',
      'Project settings',
      'What models may do'
    ]);
    await h.shot('107-off');
    await h.shot('107-off-light', 'light');
    await page.click('.claude-switch .switch');
    await until(() => document.querySelector('.claude-switch .switch').getAttribute('aria-checked') === 'true');
    await page.waitForSelector('.claude-line .use');
    await page.waitForTimeout(300);
    assert.ok(
      await page.evaluate(() => {
        const [a, b] = ['.claude-switch .switch', '.claude-line .picks'].map(q => document.querySelector(q).getBoundingClientRect().right);
        return Math.abs(a - b) <= 3;
      }),
      'the switch stands on the right'
    );
    await page.hover('.explain');
    await until(
      () =>
        document.querySelector('#tip').matches(':popover-open') && /on your Claude plan/.test(document.querySelector('#tip').textContent)
    );
    {
      const mid = await page.$$eval('.set-name, .explain, .claude-switch .switch', l =>
        l.map(n => {
          const r = n.getBoundingClientRect();
          return [r.left, r.top + r.height / 2];
        })
      );
      assert.ok(
        mid.every(m => Math.abs(m[1] - mid[0][1]) <= 1),
        `on one line: ${JSON.stringify(mid)}`
      );
    }
    await h.shot('107-switch');
    await h.shot('107-switch-light', 'light');
    await page.mouse.move(700, 700);
    assert.ok(
      await page.evaluate(() => {
        const [a, b, c] = ['.set-name', '.explain', '.claude-switch .switch'].map(
          q => document.querySelector(q).getBoundingClientRect().left
        );
        return a < b && b < c;
      }),
      'the question mark is after the words'
    );
    await page.waitForSelector('.claude-line .use');
    assert.match(await page.textContent('.claude-line'), /Work you start goes to Claude first.*5 hours26%This week43%/s);
    assert.ok(
      await page.$$eval('.claude-line select', l => l.every(s => s.offsetWidth > 140 && s.scrollWidth <= s.clientWidth)),
      'the choices fit in their boxes'
    );
    await h.shot('107-claude');
    await h.shot('107-claude-light', 'light');
    await page.evaluate(() => document.querySelector('.group:nth-of-type(3)')?.scrollIntoView({ block: 'end' }));
    await h.shot('107-groups');
    fs.writeFileSync(
      path.join(h.data, 'claude.json'),
      JSON.stringify({ at: Date.now(), windows: { five_hour: { used: 0.94, resets: Date.now() + 36e5 } } })
    );
    await until(() =>
      /A local model does the work until.*94% of your 5-hour limit is used/s.test(document.querySelector('.claude-line').textContent)
    );
    await page.selectOption('.claude-line [aria-label^=How]', '80');
    await page.selectOption('.claude-line [aria-label^=Which]', 'sonnet');
    await until(async () => {
      const c = (await remai.projects())[0].claude;
      return c.on && c.limit === 80 && c.model === 'sonnet';
    });
    await page.click('.claude-switch .switch');
    await until(() => /Once the switch is on/.test(document.querySelector('.claude-line').textContent));
    await page.keyboard.press('Escape');
    step('Claude first can be switched on, and shows how much of the limit is used');

    await page.click('.to-settings');
    await page.click('summary >> text=Project rules');
    const values = () => page.$$eval('.rule textarea', l => l.map(t => t.value).join());
    const add = async (place, text) => {
      const line = page.locator('.addline', { has: page.locator(`[placeholder="${place}"]`) });
      assert.equal(await line.locator('button').isDisabled(), true);
      await line.locator('input').fill(text);
      await line.locator('button').click();
    };
    await add('Add a rule', 'Be kind.');
    await until(() => document.querySelectorAll('.rule textarea').length === 1);
    await add('Add a file or folder', 'Docs/');
    await until(() => document.querySelectorAll('.rule textarea').length === 2);
    assert.equal(await values(), 'Be kind.,Docs/');
    await page.click('text=Add a topic');
    await page.fill('[placeholder=Damage]', 'Damage');
    await page.fill('[placeholder="Docs/MASTER.md"]', 'Docs/plan.md');
    await page.fill('[placeholder="How damage works"]', 'Nowhere');
    await page.click('.topic >> text=Add topic');
    await h.shot('105-rules');
    await page.waitForSelector('.rules .bad');
    assert.match(await page.textContent('.rules .bad'), /no heading "Nowhere"/);
    await page.fill('[placeholder="How damage works"]', 'Damage');
    await page.click('.topic >> text=Add topic');
    await until(
      () =>
        /Damage: “Damage” in Docs\/plan\.md/.test(
          document.querySelector('.rules')?.textContent || [...document.querySelectorAll('.rules')].map(n => n.textContent).join()
        ) || [...document.querySelectorAll('.rule span')].some(n => /Docs\/plan\.md/.test(n.textContent))
    );
    await page.click('summary >> text=Checks');
    await add('Add a command', 'npm run lint');
    await until(async () => (await remai.projects())[0].checks.some(c => c.command === 'npm run lint'));
    await page.keyboard.press('Escape');
    step('rules, topics, limits and checks have a button that adds them');

    await page.click('#open-models');
    await page.waitForSelector('#shop[open] >> text=On this PC');
    await page.keyboard.press('Escape');
    await page.click('#new');
    await page.click('#model');
    await page.locator('.pickrow').first().hover();
    await h.shot('106-menu');
    await page.click(`[aria-label="Settings of ${name}"]`);
    await page.waitForSelector('#shop[open] .tune .split');
    await h.shot('106-model-settings');
    await page.selectOption('.tune select >> nth=-1', '32768');
    await page.waitForSelector('.tune label .kept >> text=Saved');
    await h.shot('108-saved');
    await until(() => !document.querySelector('.tune label .kept'));
    assert.equal(await page.locator('.tag.good').count(), 0);
    assert.match(await page.textContent('.card.open .tag.own'), /Customised/);
    fs.writeFileSync(
      path.join(h.data, 'fit.json'),
      JSON.stringify({
        best: {
          [name]: {
            16384: { usual: 40, layers: 41, total: 66, speed: 20.5, was: 20, at: Date.now() },
            32768: { usual: 48, layers: 57, total: 66, speed: 33.6, was: 21, at: Date.now() }
          }
        }
      })
    );
    await page.evaluate(async name => {
      const f = await remai.fits();
      app.set({
        fits: { ...f, best: { [name]: { 32768: { crowded: true, usual: 20, layers: 20, total: 66, others: 5120, at: Date.now() } } } }
      });
    }, name);
    assert.match(await page.textContent('.split'), /Other programs held 5 GB.*20 of its 66 layers fitted beside them\. Close them/);
    await page.evaluate(() => app.lookAtFits());
    await until(
      () =>
        document.querySelectorAll('.tag.good').length === 1 &&
        /60% faster with RemAI's setting: 33\.6 tokens per second instead of 21\. By default, Ollama puts 48 of its 66 layers.*room for 57/.test(
          document.querySelector('.split').textContent
        )
    );
    assert.ok(!/41/.test(await page.textContent('.split')), 'only for the memory it has now');
    await page.locator('.split').scrollIntoViewIfNeeded();
    await h.shot('109-fitted');
    await h.shot('109-fitted-light', 'light');
    {
      const at = (share, doing) =>
        page.evaluate(
          async ([share, doing, model]) => {
            const f = await remai.fits();
            app.set({ fits: { ...f, now: { model, doing, share, part: { at: 1, of: 2, context: 16384 } } } });
          },
          [share, doing, name]
        );
      await at(0.1, 'Testing 49 of 66 layers on the graphics card');
      const bar = await page.$('.fitting progress');
      await at(0.42, 'Testing 55 of 66 layers on the graphics card');
      assert.ok(await bar.evaluate(n => n.isConnected && n.value === 0.42), 'the same bar goes on');
      assert.match(
        await page.textContent('.fitting'),
        /Part 1 of 2: chats and normal jobs, 16,384 tokens of memoryAbout 42%Testing 55 of 66/
      );
      assert.ok(
        await page.evaluate(
          () =>
            document.querySelector('.fitting progress').getBoundingClientRect().bottom <=
            document.querySelector('.fitting .wait').getBoundingClientRect().top
        ),
        'above the step'
      );
      await page.waitForTimeout(900);
      assert.equal(await page.locator('#shop .tag.fits-now').count(), 1);
      assert.notEqual(await page.$eval('#shop .tag.fits-now', n => getComputedStyle(n).animationName), 'none');
      await h.shot('110-fitting');
      await h.shot('110-fitting-light', 'light');
      await page.evaluate(() => app.lookAtFits());
      await until(() => !document.querySelector('.fitting'));
    }
    await page.click('.card.open .tuning');
    await until(() => !document.querySelector('.tune'));
    await page.locator('.card .tuning').first().click();
    await page.waitForSelector('.card.open .tune');
    assert.equal(
      await page
        .locator('.card .top')
        .first()
        .evaluate(n => getComputedStyle(n).cursor),
      'pointer'
    );
    await page.click('.card.open .tuning');
    await page.keyboard.press('Escape');
    await page.click('#new');
    await page.click('#model');
    await page.waitForTimeout(200);
    await page.evaluate(model => app.set(s => ({ fits: { ...s.fits, now: { model, doing: 'Testing' } } })), name);
    await page.waitForSelector('#models .tag.fits-now');
    await h.shot('114-menu-fitting');
    await page.click('#models >> text=Add models');
    await page.evaluate(() => app.lookAtFits());
    await until(() => {
      const s = document.querySelector('#shop .scroll').getBoundingClientRect(),
        a = document.querySelector('#shop .to-add').getBoundingClientRect();
      return document.activeElement.id === 'find-model' && a.top >= s.top - 1 && a.bottom <= s.bottom;
    });
    await h.shot('111-adding');
    await page.keyboard.press('Escape');
    // Only what can be done gets a word: nothing for a model that fits the card, a line that leads to the fitting for one that is too big
    await page.evaluate(() =>
      app.set(s => ({
        fits: { best: {}, usual: 16384, now: null },
        models: [s.models[0], { ...s.models[0], name: 'big:30b', size: 24e9, loaded: false }]
      }))
    );
    await page.click('#new');
    await page.click('#model');
    await page.waitForTimeout(200);
    await page.evaluate(() =>
      app.set(s => ({
        fits: { ...s.fits, best: {} },
        models: [s.models[0], { ...s.models[0], name: 'big:30b', size: 24e9, loaded: false }]
      }))
    );
    assert.deepEqual(
      await page.$$eval('#models .pickrow', l =>
        l.map(r => [r.querySelectorAll('.tag').length, r.querySelector('.to-fit')?.textContent || ''])
      ),
      [
        [0, ''],
        [0, 'Fitting available'],
        [0, '']
      ]
    );
    await h.shot('115-menu-link');
    await h.shot('115-menu-link-light', 'light');
    await page.click('#models .to-fit');
    await page.waitForSelector('#shop[open] .card.open .split >> text=Fit to the card');
    await page.waitForTimeout(300);
    const split = () =>
      page.evaluate(() => {
        const s = document.querySelector('#shop .scroll').getBoundingClientRect(),
          a = document.querySelector('.split').getBoundingClientRect();
        return document.querySelector('.card.open b').textContent === 'big:30b' && a.top >= s.top && a.bottom <= s.bottom + 1;
      });
    assert.ok(await split(), 'the menu leads to the fitting');
    await page.click('.card.open .tuning');
    await until(() => !document.querySelector('.tune'));
    await page.evaluate(() => {
      document.querySelector('#shop .scroll').scrollTop = 0;
    });
    assert.equal(await page.locator('#shop .card .to-fit').count(), 1);
    assert.ok(!/Fits the card/.test(await page.textContent('#shop')));
    await h.shot('116-card-link');
    await h.shot('116-card-link-light', 'light');
    await page.click('#shop .card .to-fit');
    await page.waitForSelector('.card.open .split >> text=Fit to the card');
    assert.ok(await split(), 'and so does the card');
    await page.click('.card.open .tuning');
    // Like the menu: a click picks a model, the check mark goes with it, and the window stays open
    const used = () =>
      page.$$eval('#shop .card', l =>
        l.map(c => [
          c.querySelector('b').textContent,
          !!c.querySelector('.in-use'),
          [...c.querySelectorAll('.top > :not(.words)')].map(n => n.dataset.act || n.className).join(' ')
        ])
      );
    const first = (await used())[0][0];
    assert.deepEqual(await used(), [
      [first, true, 'in-use trash sliders'],
      ['big:30b', false, 'trash sliders']
    ]);
    await page.locator('#shop .card .tuning').nth(1).click();
    await page.waitForSelector('.card.open');
    await page.click('.card.open .top small');
    await until(() => !document.querySelector('.card.open'));
    assert.equal((await used())[0][1], true, 'the top of an open one closes it, and picks nothing');
    assert.equal(
      await page.evaluate(async () => {
        document.querySelectorAll('#shop .card small')[1].click();
        await null;
        return !!document.querySelectorAll('#shop .card')[1].querySelector('.in-use');
      }),
      true
    );
    /* loading it fetches the real list again, and there is no such model in it */ assert.ok(await page.locator('#shop[open]').count());
    await page.locator('#shop .card .who').first().click();
    assert.equal((await used())[0][1], true);
    assert.ok(
      await page.evaluate(async () => {
        app.set({ shop: null });
        await new Promise(ok => {
          const m = new MutationObserver(ok);
          m.observe(document.querySelector('#shop'), { attributes: true });
        });
        app.openShop();
        await new Promise(ok => setTimeout(ok, 200));
        return document.querySelector('#shop').open;
      }),
      'a window that is opened right after it closed stays open'
    );
    // About five models to download at a time
    await page.evaluate(() => {
      app.keepList(
        Array.from({ length: 12 }, (_, i) => ({
          name: 'model-' + i,
          about: 'An open model for coding and agents that runs on one card, with image input and a long memory for whole projects.',
          can: ['tools', 'thinking'],
          updated: 'December 19, 2026',
          downloads: '27,341'
        }))
      );
      app.set({ shop: null });
    });
    await page.evaluate(() => app.openShop({ adding: true }));
    await page.waitForSelector('.found');
    await page.evaluate(() => {
      document.querySelector('.to-add').scrollIntoView({ block: 'start' });
    });
    const seen = await page.evaluate(() => {
      const f = document.querySelector('.found'),
        b = f.getBoundingClientRect(),
        whole = [...f.children].filter(n => n.getBoundingClientRect().bottom <= b.bottom).length;
      f.scrollTop = 200;
      app.set(s => ({ models: s.models.map(m => ({ ...m })) }));
      return [whole, f.children.length, document.querySelector('.found').scrollTop];
    });
    assert.ok(seen[0] >= 4 && seen[0] <= 7 && seen[1] === 12 && seen[2] === 200, 'list: ' + seen);
    await page.evaluate(() => {
      document.querySelector('.found').scrollTop = 0;
      document.querySelector('.to-add').scrollIntoView({ block: 'start' });
    });
    await h.shot('118-add');
    await page.evaluate(() => {
      document.querySelector('#shop .scroll').scrollTop = 0;
    });
    await page.keyboard.press('Escape');
    await page.evaluate(() => app.refreshModels());
    // Connected to Claude: a light around the box while you write
    await page.evaluate(() => {
      app.newChat(app.get().projects[0].id);
      app.set(s => ({ projects: s.projects.map((p, i) => (i ? p : { ...p, linked: false })) }));
    });
    const light = q =>
      page.evaluate(q => {
        const s = getComputedStyle(document.querySelector(q), '::before');
        return [s.content !== 'none' && s.animationName === 'around', s.animationPlayState];
      }, q);
    await page.click('#input');
    await page.evaluate(() => document.body.classList.remove('away'));
    assert.deepEqual(await light('#composer'), [true, 'running'], 'the box has it always');
    assert.equal((await light('#project'))[0], false);
    await page.evaluate(() => app.set(s => ({ projects: s.projects.map((p, i) => (i ? p : { ...p, linked: true })) })));
    await until(() => getComputedStyle(document.querySelector('#composer'), '::before').opacity === '1');
    assert.equal((await light('#project'))[0], false, 'the project has none, connected or not');
    await h.shot('112-light');
    await page.waitForTimeout(1500);
    await h.shot('112-light-2', 'light');
    await page.evaluate(() => {
      document.activeElement.blur();
      document.body.classList.add('away');
    });
    assert.match((await light('#composer'))[1], /paused/, 'it rests while another window is in front');
    await page.evaluate(() => document.body.classList.remove('away'));
    assert.equal((await light('#composer'))[0], true);
    // Pages of work from Claude, only when there is more than one page
    const pages = n =>
        page.evaluate(n => {
          const list = Array.from({ length: n }, (_, i) => ({
            id: 'j' + i,
            title: `Job ${i + 1}`,
            updatedAt: Date.now() - i * 36e5,
            job: { project: app.get().projects[0].id, thread: 't', state: 'done', kind: 'code', model: 'm', read: 10, wrote: 5, ms: 900 }
          }));
          if (app.get().place !== 'work') app.go('work');
          app.set({ list, page: 0 });
        }, n),
      rows = () => page.$$eval('#page .job b', l => l.map(b => b.textContent));
    await pages(20);
    await until(() => document.querySelectorAll('#page .job').length === 20);
    assert.equal(await page.locator('.pager').count(), 0);
    await pages(207);
    await page.waitForSelector('.pager');
    assert.equal((await rows()).length, 20);
    assert.equal(await page.textContent('.pager small'), '1 to 20 of 207');
    assert.deepEqual(await page.$$eval('.pager .num, .pager i:not(.i)', l => l.map(n => n.textContent)), ['1', '2', '3', '4', '…', '11']);
    await page.click('.pager .after');
    assert.equal((await rows())[0], 'Job 21');
    assert.equal(await page.evaluate(() => document.querySelector('#page').scrollTop), 0);
    await page.click('.pager .num >> text=11');
    assert.deepEqual(await rows(), ['Job 201', 'Job 202', 'Job 203', 'Job 204', 'Job 205', 'Job 206', 'Job 207']);
    assert.ok(await page.locator('.pager .after').isDisabled());
    await pages(207);
    await page.click('.pager .after');
    await page.locator('.pager').scrollIntoViewIfNeeded();
    await h.shot('113-pages');
    await h.shot('113-pages-light', 'light');
    step('a light shows the connection to Claude, and older work stands on pages');
    step('the settings of a model are one click away, say that they are saved, and show that it is fitted');
    await h.app.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(h.problems, []);
  });
})();
