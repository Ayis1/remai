// Every feature of the interface against a stand-in for Ollama, so it is fast
// and exact. Usage: node tests/ui.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');

const loaded = new Set();
const calls = [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const models = ['alpha:1b', 'beta:2b', 'gamma:3b'];
const shopItem = (n, about, can = 'tools') =>
  `<li><a href="/library/${n}" class="x"><span title="Updated May 1, 2026">1w</span><span class="rounded-md">${can}</span><p class="y">${about}</p><span title="1,234 downloads"></span></a></li>`;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = body ? JSON.parse(body) : {};
  calls.push([req.url, b]);
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/version') return json({ version: 'test' });
  if (req.url === '/api/tags')
    return json({
      models: models.map((name, i) => ({ name, size: (i + 1) * 1e9, digest: name, details: { parameter_size: `${i + 1}B` } }))
    });
  if (req.url === '/api/ps')
    return json({ models: [...loaded].map(name => ({ name, expires_at: new Date(Date.now() + 3e5).toISOString() })) });
  if (req.url === '/api/show')
    return json({
      capabilities: ['completion', 'thinking'],
      parameters: 'temperature   1\ntop_k   20',
      details: { quantization_level: 'Q4_K_M', family: 'test' },
      model_info: { 'general.parameter_count': 1e9, 'x.block_count': 32, 'x.context_length': 262144 }
    });
  if (req.url.startsWith('/search'))
    return res.end(
      /q=coder/.test(req.url)
        ? shopItem('big-coder', 'For code')
        : shopItem('delta', 'A &amp; new <b>one</b>') + shopItem('vec', 'x', 'embedding')
    );
  if (req.url.startsWith('/api/models?')) {
    const one = (id, files, more) => ({
      id,
      downloads: 4321,
      tags: ['gguf'],
      gated: false,
      pipeline_tag: 'text-generation',
      siblings: files.map(rfilename => ({ rfilename })),
      ...more
    });
    return json(
      /uncensored/.test(req.url)
        ? [one('free/Wild-GGUF', ['Wild-Q4_K_M.gguf'], { tags: ['gguf', 'uncensored', 'base_model:x/Wild'] })]
        : [
            one('some/Tame-GGUF', ['Tame-Q4_K_M.gguf', 'mmproj-F16.gguf', 'Tame-Q8_0.gguf', 'Tame-Q2_K.gguf']),
            one('some/Parts', ['P-Q4_K_M-00001-of-00002.gguf']),
            one('some/Draws-GGUF', ['D-Q4_0.gguf'], { pipeline_tag: 'text-to-image' }),
            one('some/Asks-GGUF', ['A-Q4_0.gguf'], { gated: 'auto' })
          ]
    );
  }
  if (req.url.startsWith('/api/models/free/Wild-GGUF'))
    return json({ siblings: ['Wild-Q4_K_M.gguf', 'Wild-Q8_0.gguf', 'Wild-Q2_K.gguf'].map(rfilename => ({ rfilename })) });
  if (req.url.startsWith('/v2/free/Wild-GGUF/manifests/')) {
    if (/Q8/.test(req.url)) {
      res.statusCode = 400;
      return json({ error: 'sharded' });
    }
    return json({
      layers: [
        { digest: req.url, mediaType: 'application/vnd.ollama.image.model', size: 4e9 },
        { digest: 'p', mediaType: 'application/vnd.ollama.image.projector', size: 5e8 }
      ]
    });
  }
  if (req.url === '/library/big-coder/tags')
    return res.end(
      ['big-coder:latest latest', 'big-coder:7b latest', 'big-coder:7b-mlx MLX']
        .map(x => `<b>${x}</b> aaaaaaaaaaa${x.includes('mlx') ? 'c' : 'a'} • 4.7GB • 32K context window • Text`)
        .join(' ') + ' big-coder:900b bbbbbbbbbbbb • 500GB • 32K context window'
    );
  if (req.url === '/api/pull') {
    for (let i = 1; i <= 4; i++) {
      res.write(JSON.stringify({ status: 'x', total: 4e9, completed: i * 1e9 }) + '\n');
      await wait(100);
    }
    models.push(b.model);
    return res.end(JSON.stringify({ status: 'success' }) + '\n');
  }
  if (req.url === '/api/delete') {
    models.splice(models.indexOf(b.model), 1);
    return json({});
  }
  if (req.url === '/api/generate') {
    if (b.keep_alive === 0) loaded.delete(b.model);
    else {
      await wait(500);
      loaded.add(b.model);
    }
    return json({ done: true });
  }
  if (req.url === '/api/chat') {
    loaded.add(b.model);
    let gone = false;
    res.on('close', () => {
      gone = true;
    });
    const slow = /slow/.test(b.messages.at(-1).content);
    const token = async (key, t, p, extra = {}, pause = slow ? 60 : 12) => {
      if (gone) return;
      res.write(
        JSON.stringify({
          message: { role: 'assistant', content: '', ...(key ? { [key]: t } : {}) },
          done: false,
          logprobs: [
            {
              token: t,
              logprob: Math.log(p),
              top_logprobs: [
                { token: t, logprob: Math.log(p) },
                { token: ' other', logprob: Math.log(1 - p || 1e-9) }
              ]
            }
          ],
          ...extra
        }) + '\n'
      );
      if (pause) await wait(pause);
    };
    await wait(150);
    const think = b.think ? 100 : 0;
    for (let i = 0; i < think; i++)
      await token('thinking', i % 10 ? ' idea' : ' **step**', i % 7 ? 0.98 : 0.4, {}, (i + 2) % 10 < 3 ? 0 : undefined); // words around a bold one come at once
    if (think) {
      await token(null, '\n\n', 1);
      await token(null, '</think>', 1);
    }
    for (let i = 0; i < 100; i++) await token('content', ` word${i}`, 0.9);
    if (!gone)
      res.end(
        JSON.stringify({
          message: { role: 'assistant', content: '' },
          done: true,
          done_reason: 'stop',
          total_duration: 3e9,
          load_duration: 5e8,
          prompt_eval_count: 40,
          prompt_eval_cached_count: 10,
          prompt_eval_duration: 1e8,
          eval_count: think + (think ? 102 : 100),
          eval_duration: 2e9
        }) + '\n'
      );
    return;
  }
  res.statusCode = 404;
  json({ error: 'unknown' });
});

server.listen(0, '127.0.0.1', () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const h = harness({
    REMAI_CARD: '15600,16376',
    REMAI_VRAM: String(16 * 1024 ** 3), // other programs fill the card, and a model that writes stays all the same
    REMAI_OLLAMA: base,
    REMAI_CATALOG: base,
    REMAI_HUGGING: base
  });
  h.run(async () => {
    let page = await h.start();
    const { step } = h;
    const until = (...a) => h.until(...a),
      finished = (...a) => h.finished(...a),
      ask = t => h.ask(t);
    const text = s => page.locator(s).last().textContent();
    await until(() => document.querySelector('#model-name').textContent === 'alpha:1b');
    assert.match(await text('#page'), /Work from Claude.*shows up by itself/);
    assert.ok((await page.locator('#panel').isHidden()) && (await page.locator('#peek').isHidden()), 'no stats without a chat');
    await page.keyboard.press('Control+i');
    await page.keyboard.press('Control+2');
    assert.equal(await page.textContent('#model-name'), 'alpha:1b');
    await page.click('#new');
    assert.ok(await page.locator('#panel').isHidden());
    assert.equal(await page.textContent('#think-level'), 'High');
    const chevron = () =>
        page.locator('#model').evaluate(b => b.querySelector('.down').getBoundingClientRect().y - b.getBoundingClientRect().y),
      still = await chevron();
    await page.hover('#model');
    await wait(500);
    {
      const now = await chevron();
      assert.ok(Math.abs(now - still) < 0.1, `the chevron rises with its button, ${still} to ${now}`);
    }
    await page.mouse.move(0, 0);
    models.push('delta:4b', 'epsilon:5b', 'zeta:6b'); // more models than fit above the field
    for (const [w, tall] of [
      [1100, 775],
      [1360, 800],
      [700, 440],
      [1360, 1000]
    ]) {
      await h.app.evaluate(({ BrowserWindow }, [w, tall]) => BrowserWindow.getAllWindows()[0].setSize(w, tall), [w, tall]);
      await wait(300);
      await page.click('#model');
      await until(() => document.querySelectorAll('#models .pick').length === 7);
      await wait(250);
      const at = await page.evaluate(() => {
        const m = document.querySelector('#models').getBoundingClientRect(),
          hit = y => !!document.elementFromPoint(m.x + 40, y)?.closest('#models');
        return {
          top: m.top,
          over: innerHeight - m.bottom,
          high: m.height,
          seen: hit(m.top + 12) && hit(m.bottom - 12),
          column: new Set([...document.querySelectorAll('#models .pickrow')].map(r => r.getBoundingClientRect().x)).size === 1
        };
      });
      assert.ok(
        at.top >= 40 && at.over >= 0 && at.high >= 110 && at.seen && at.column,
        `the list of models stays in a window of ${w} x ${tall}: ${JSON.stringify(at)}`
      );
      assert.ok(
        await page.locator('#models .stay').evaluate(b => {
          const r = b.getBoundingClientRect(),
            m = b.parentNode.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.x + 60, r.y + r.height / 2)) && r.bottom <= m.bottom + 1;
        }),
        'adding models is in view without scrolling'
      );
      assert.equal(
        await page.evaluate(
          () =>
            new Set(
              [...document.querySelectorAll('#models .tuning')].map(
                n =>
                  n.className.replace(' now', '') +
                  Math.round(n.getBoundingClientRect().x) +
                  ' ' +
                  Math.round(n.getBoundingClientRect().width)
              )
            ).size
        ),
        1,
        'the buttons stand in line, also for the model in use'
      );
      if (tall === 775) await h.shot('46-models');
      await page.locator('#models button').last().scrollIntoViewIfNeeded();
      assert.ok(await page.locator('#models button').last().isVisible());
      await page.keyboard.press('Escape');
    }
    models.length = 3;
    await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1360, 800));
    await wait(200);
    await page.click('#model');
    await until(() => document.querySelectorAll('#models .pick').length === 4);
    await page.keyboard.press('Escape');

    await ask('hello');
    await until(() => document.querySelector('.reply.live .thought .md')?.textContent.length > 60);
    assert.ok(
      await page.locator('.thought .md').evaluate(d => d.checkVisibility() && d.clientHeight < 130),
      'the newest thoughts glide by'
    );
    const moving = s => page.evaluate(s => document.getAnimations().some(a => a.effect.target.matches(s) && a.playState === 'running'), s);
    assert.ok((await moving('.thought .alive > i')) && (await moving('.thought .line > span')), 'thinking moves');
    assert.ok(await page.locator('.thought .md .new').count(), 'new text fades in');
    assert.ok(await page.locator('#panel').isHidden(), 'the stats wait until they are asked for');
    await h.stats();
    await h.shot('15-thinking');
    assert.match(await text('#panel-body'), /Speed right now/);
    await wait(400);
    assert.equal(await page.evaluate(() => document.querySelector('#panel-body').scrollTop), 0, 'the panel stays where the reader left it');
    await finished();
    {
      const line = page.locator('.thought .line').first(),
        folded = !(await page.locator('.thought.open').count());
      await line.hover();
      await until(
        to => getComputedStyle(document.querySelector('.thought .line .down')).translate === to,
        folded ? '2px' : '0px 2px'
      ); /* the arrow moves the way it points */
    }
    assert.equal(
      await page.evaluate(() => [...document.querySelectorAll('.reply .alive')].filter(b => b.checkVisibility()).length),
      0,
      'it rests when the reply is done'
    );
    assert.match(await text('.thought .line'), /Thought for .*101 tokens/);
    assert.ok(!(await page.locator('.thought .md').isVisible()), 'folds when it is done');
    await page.click('.thought .line');
    await until(() => {
      const d = document.querySelector('.thought .md');
      return d?.checkVisibility() && d.clientHeight === d.scrollHeight && d.textContent.split('idea').length === 91;
    }); /* opens to every word */
    await h.shot('18-thought');
    await page.click('.thought .line');
    assert.equal(await page.locator('.thought strong').count(), 10, 'thinking is formatted');
    const stats = await text('#panel-body');
    for (const want of [
      /101tokens per second/,
      /6,060tokens per minute/,
      /Loading the model500 ms/,
      /Read by the model40/,
      /Written202/,
      /Thinking101/,
      /Answer100/,
      /Hidden control tokens1/,
      /242 of 16,384/,
      /1\.00 billion/,
      /262,144 tokens/,
      /temperature1/
    ])
      assert.match(stats, want);
    assert.ok(await page.locator('.spark path.line').count(), 'speed curve');
    const picked = await page.evaluate(() => {
      getSelection().selectAllChildren(document.body);
      const t = getSelection().toString();
      getSelection().removeAllRanges();
      return t;
    });
    const said = await page.evaluate(() => [...document.querySelectorAll('.reply .md.text')].at(-1).textContent.trim().slice(0, 20));
    assert.ok(said && picked.includes(said), 'answers can be selected');
    assert.ok(
      !/New chat|Work from Claude|Behind the scenes|Graphics card|tokens per second/.test(picked),
      'the interface cannot: ' + picked.slice(0, 300)
    );
    step('thinking and stats');

    await until(() => /Processor/.test(document.querySelector('#panel-body').textContent));
    step('PC readings');

    await page.click('[data-tab=tokens]');
    assert.equal(await page.locator('.tok').count(), 202);
    assert.equal(await page.locator('.flow h3').count(), 2);
    await page.locator('.tok').first().hover();
    assert.match(await text('.odds'), /Token 1 · thinking.*40% sure.*␣other60%/);
    step('every token with its odds');
    await page.click('[data-tab=raw]');
    const raw = await text('#panel-body');
    assert.match(raw, /"content": "hello"/);
    assert.match(raw, /"eval_count": 202/);
    step('raw request and report');
    await page.click('[data-tab=stats]');

    // Look
    const css = (s, p) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [s, p]);
    const now = () => page.evaluate(() => document.documentElement.dataset.theme);
    assert.ok(
      await page.evaluate(() => document.fonts.check('16px "Lexend Variable"') && [...document.fonts].some(f => f.status === 'loaded')),
      'Lexend is loaded'
    );
    const was = await now(),
      next = was === 'dark' ? 'light' : 'dark';
    await page.click('#theme');
    await until(t => document.documentElement.dataset.theme === t && !document.documentElement.classList.contains('theme-change'), next);
    assert.equal(await css('body', 'backgroundColor'), next === 'dark' ? 'rgb(25, 25, 27)' : 'rgb(250, 250, 250)');
    step('theme');

    // Switching
    await h.model(2);
    assert.equal(await page.textContent('#model-name'), 'beta:2b');
    await wait(700);
    assert.deepEqual([...loaded], ['alpha:1b'], 'to pick one loads nothing');
    await ask('and now');
    await finished();
    await page.waitForSelector('#ready.on');
    assert.deepEqual([...loaded], ['beta:2b'], 'the old model made room');
    assert.equal(
      calls.findLast(c => c[0] === '/api/chat')[1].messages.length,
      4,
      'the new model gets the whole chat, after what RemAI says about itself'
    );
    assert.match(await text('.switched'), /Switched to beta:2b/);
    step('switch model inside a chat');

    await h.model(3);
    await h.model(1);
    await h.model(3);
    await h.model(1);
    await wait(700);
    assert.deepEqual([...loaded], ['beta:2b'], 'nothing is loaded or let go');
    step('rapid switching');

    await page.click('#new');
    await ask('slow please');
    assert.ok(await page.locator('#panel').isHidden(), 'open in one chat is not open in the next');
    await h.stats();
    await until(() => document.querySelectorAll('.reply.live').length && document.querySelector('.thought .md')?.textContent.length > 20);
    await page.locator('.item.busy').hover();
    assert.deepEqual(
      await page.locator('.item.busy').evaluate(n => {
        const R = n.getBoundingClientRect(),
          v = n.querySelector('.more svg').getBoundingClientRect();
        return [v.width, R.right - v.right, getComputedStyle(n, '::after').display];
      }),
      [18, 12, 'none'],
      'the three dots sit inside the row, in place of the working dot'
    );
    await h.model(2);
    await wait(900);
    assert.ok(loaded.has('alpha:1b'), 'a model that is writing is not unloaded');
    assert.equal(await page.textContent('#model-name'), 'beta:2b');
    assert.match(await page.textContent('#panel-body'), /^alpha:1bIs writing this reply now.*Namealpha:1b/s);
    assert.ok(!/beta:2b/.test(await page.textContent('#panel-body')), 'stats stay with the model that writes');
    assert.match(await text('#foot'), /alpha:1b finishes this reply\. beta:2b takes your next message/);
    await page.locator('.item > button:first-child').nth(1).click();
    await until(() => document.querySelectorAll('.reply').length === 2);
    await page.locator('.item > button:first-child').first().click();
    await page.click('[data-tab=tokens]');
    await until(() => document.querySelectorAll('.tok').length > 30);
    const live = await page.evaluate(() => {
      const s = app.get();
      return [s.trace.tokens.length, s.chat.messages.at(-1).thinking.split(/ /).length - 1];
    });
    assert.ok(Math.abs(live[0] - live[1]) <= 1, `no lost or doubled tokens: ${live}`);
    const again = await page.evaluate(async () => {
      // opened again and again while it is written, with a window that is busy
      const out = [];
      for (let i = 0; i < 12; i++) {
        const { id } = app.get();
        app.open(id);
        for (let k = 0; k < 3; k++) {
          const to = performance.now() + 40;
          while (performance.now() < to);
          await new Promise(ok => setTimeout(ok));
        }
      }
      await new Promise(ok => setTimeout(ok, 150));
      const s = app.get(),
        m = s.chat.messages.at(-1),
        n = t => t.split(' ').length - 1;
      return [s.trace.tokens.length - (m.content ? 2 : 0), n(m.thinking) + n(m.content)];
    }); // two tokens between them are no words
    assert.ok(Math.abs(again[0] - again[1]) <= 1, `also when it is opened again and again: ${again}`);
    await page.keyboard.press('Escape');
    await finished();
    step('switch during a reply, leave and come back');
    await page.click('[data-tab=stats]');

    await page.click('#model');
    await page.waitForSelector('#models:not([hidden])');
    assert.match(await text('#models'), /tokens\/s here/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.textContent('#model-name'), 'gamma:3b');
    step('picker by keyboard');

    await page.click('#model');
    await page.click('text=Add models');
    await until(() => /delta.*A & new one.*1,234 downloads/s.test(document.querySelector('#shop').textContent));
    assert.ok(!/vec/.test(await text('#shop .entry.model')));
    await page.selectOption('#shop [aria-label=Coding]', 'beta:2b');
    await until(async () => (await remai.settings({})).codeModel === 'beta:2b');
    await h.shot('12b-usual');
    await page.selectOption('#shop [aria-label=Coding]', '');
    await until(async () => !(await remai.settings({})).codeModel);
    await page.fill('#find-model', 'coder');
    await until(() => document.querySelector('.entry.model b')?.textContent === 'big-coder');
    await page.click('.entry.model button');
    await until(() => document.querySelectorAll('.versions > div').length === 2);
    assert.match(await text('.versions'), /7b4\.7 GBFits your graphics cardDownload900b500\.0 GBBigger than the memory of this PC, very slowDownload/);
    assert.equal(await page.locator('.versions .btn').nth(1).isDisabled(), false);
    await h.shot('12-models');
    await page.locator('.versions .btn').first().click();
    await until(() => /Installed/.test(document.querySelector('.versions')?.textContent || ''));
    const row = page.locator('#shop .entry', { hasText: 'big-coder:7b' }).first();
    await row.locator('.tuning').click();
    await page.fill('.tune input', '9');
    await page.fill('.tune textarea', 'Be brief.');
    await until(() => /0 to 2/.test(document.querySelector('.tune .bad').textContent));
    await page.fill('.tune input', '0.4');
    await page.locator('.tune textarea').focus();
    await until(async () => {
      const t = (await remai.settings({})).tuning?.['big-coder:7b'];
      return t?.temperature === 0.4 && t.extra === 'Be brief.';
    });
    await h.shot('tune');
    await page.fill('.tune input', '');
    await page.fill('.tune textarea', '');
    await page.locator('.tune input').focus();
    await until(async () => !(await remai.settings({})).tuning['big-coder:7b']);
    await row.locator('.tuning').click();
    await row.locator('[data-act=trash]').click();
    await page.locator('#shop .chip.bad').click();
    await until(() => !/big-coder:7b/.test(document.querySelector('#shop').textContent));
    assert.equal(models.length, 3);
    // Hugging Face: only what Ollama can load, and a test before jobs may use it.
    await page.fill('#find-model', '');
    await page.click('.sites >> text=Hugging Face');
    await until(() => /Add models.*Popular now.*some\/Tame-GGUF.*4,321 downloads/s.test(document.querySelector('#shop').innerText));
    assert.ok(!/Parts|Draws|Asks/.test(await text('#shop')));
    await page.click('text=Only uncensored');
    await until(() => /free\/Wild-GGUF.*Made from x\/Wild.*uncensored/s.test(document.querySelector('#shop').innerText));
    await page.locator('.entry.model button', { hasText: 'free/Wild-GGUF' }).click();
    await until(() => /Q4_K_M\s*4\.5 GB, sees pictures/.test(document.querySelector('.versions')?.innerText));
    assert.ok(!/Q8|Q2/.test(await text('.versions')));
    await h.shot('12c-hugging');
    await page.locator('.versions .btn').first().click();
    await until(
      () =>
        /hf\.co\/free\/Wild-GGUF:Q4_K_M\s[\s\S]*Did not pass the test, so jobs cannot use it\. It did not answer/.test(
          document.querySelector('#shop').innerText
        ),
      null,
      15000
    );
    assert.equal((await page.evaluate(() => remai.probes())).done['hf.co/free/Wild-GGUF:Q4_K_M'].chat, false);
    await h.shot('12d-tested');
    const wild = page.locator('#shop .entry', { hasText: 'hf.co/free' }).first();
    await wild.locator('[data-act=trash]').click();
    await page.locator('#shop .chip.bad').click();
    await until(async () => !Object.keys((await remai.probes()).done).length);
    await page.click('.sites >> text=ollama.com');
    await page.keyboard.press('Escape');
    step('finds, downloads and deletes a model');

    // Look behind an older reply
    await page.locator('.item > button:first-child').nth(1).click();
    await until(() => document.querySelectorAll('.reply').length === 2);
    await page.locator('.reply').first().hover();
    await page.locator('[data-act=look]').first().click();
    await until(() => document.querySelector('.reply').classList.contains('seen'));
    await page.click('.thought .line >> nth=0');
    await page.keyboard.press('Control+i');
    assert.ok(await page.locator('#panel').isHidden());
    await h.app.close();

    page = await h.start();
    await until(() => document.querySelectorAll('.item').length === 2);
    assert.ok(await page.locator('#panel').isHidden(), 'remembers the closed panel');
    assert.deepEqual(await now(), next, 'remembers the look');
    await page.locator('.item > button:first-child').nth(1).click();
    await page.waitForSelector('.reply');
    assert.ok(await page.locator('.thought .md').first().isVisible(), 'remembers opened thinking');
    await page.keyboard.press('Control+i');
    await until(() => /Written202/.test(document.querySelector('#panel-body').textContent));
    await page.locator('.item > button:first-child').nth(0).click();
    await until(() => !document.querySelector('#panel').hidden);
    await page.locator('.item > button:first-child').nth(1).click();
    await until(() => /Written202/.test(document.querySelector('#panel-body').textContent));
    assert.ok(!/All time/.test(await text('#panel-body')));
    step('everything survives a restart');

    // Edit and send again
    const mine = i => page.locator('.user').nth(i);
    await mine(0).hover();
    await mine(0).locator('[data-act=edit]').click();
    await page.fill('.rewrite textarea', 'hello again');
    await h.shot('20-edit');
    await page.keyboard.press('Enter');
    await until(() => document.querySelectorAll('.user').length === 1 && document.querySelector('.reply.live'));
    await finished();
    assert.deepEqual(
      calls
        .findLast(c => c[0] === '/api/chat')[1]
        .messages.slice(1)
        .map(m => m.content),
      ['hello again']
    );
    assert.match(await text('.mine'), /2 \/ 2/);
    await page.click('[data-act=before]');
    await until(() => document.querySelectorAll('.reply').length === 2 && /1 \/ 2/.test(document.querySelector('.mine').textContent));
    assert.match(await mine(0).textContent(), /^hello1/);
    assert.match(await mine(1).textContent(), /and now/);
    await mine(1).hover();
    await mine(1).locator('[data-act=edit]').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.rewrite').count(), 0);
    await page.click('[data-act=after]');
    await until(() => /hello again2 \/ 2/.test(document.querySelector('.user').textContent));
    step('edits a message, sends it again and keeps the old version');

    const traces = () => fs.readdirSync(path.join(h.data, 'traces')).length;
    const had = traces();
    await page.locator('.item').nth(0).click({ button: 'right' });
    await page.locator('#ctx button', { hasText: 'Delete' }).click();
    await page.locator('#ctx button', { hasText: 'Delete for good?' }).click();
    await until(() => document.querySelectorAll('.item').length === 1);
    assert.equal(traces(), had - 3, 'traces go with their chat');
    step('delete removes the recordings');
    await h.app.close();
    assert.deepEqual(h.problems, []);
  });
});
