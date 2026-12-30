// Files and pictures in a message, shortcuts, plans, going back, and saving a
// chat, with the app open. Usage: node tests/chat.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');
const { harness } = require('./harness');

const crc = b => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
};
const chunk = (t, d) => {
  const b = Buffer.concat([Buffer.from(t), d]),
    n = Buffer.alloc(4),
    c = Buffer.alloc(4);
  n.writeUInt32BE(d.length);
  c.writeUInt32BE(crc(b));
  return Buffer.concat([n, b, c]);
};
const png = () => {
  const h = Buffer.alloc(13);
  h.writeUInt32BE(40);
  h.writeUInt32BE(30, 4);
  h[8] = 8;
  h[9] = 2;
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', h),
    chunk(
      'IDAT',
      zlib.deflateSync(Buffer.concat(Array.from({ length: 30 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(120, 200)]))))
    ),
    chunk('IEND', Buffer.alloc(0))
  ]);
};

const asked = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o));
  if (req.url === '/api/tags')
    return json({ models: ['sees:1b', 'tool:1b'].map((name, i) => ({ name, size: 1e9 + i, digest: name, details: {} })) });
  if (req.url === '/api/ps') return json({ models: [] });
  if (req.url === '/api/show')
    return json({
      capabilities: JSON.parse(body).model === 'sees:1b' ? ['completion', 'tools', 'vision'] : ['completion', 'tools'],
      model_info: {}
    });
  if (req.url !== '/api/chat') return json({ version: 'test', done: true });
  const b = JSON.parse(body),
    at = b.messages.findLastIndex(m => m.role === 'user'),
    did = b.messages.slice(at).filter(m => m.role === 'tool').length,
    call = [...b.messages[at].content.matchAll(/^CALL (\S+) (.*)$/gm)][did];
  asked.push(b);
  if (call)
    res.write(
      JSON.stringify({
        message: { role: 'assistant', content: '', tool_calls: [{ function: { name: call[1], arguments: JSON.parse(call[2]) } }] },
        done: false
      }) + '\n'
    );
  else res.write(JSON.stringify({ message: { role: 'assistant', content: 'All done.' }, done: false }) + '\n');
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
    home = path.join(dir, 'game'),
    url = `http://127.0.0.1:${server.address().port}`;
  fs.mkdirSync(home);
  const h = harness({ REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_CLAUDE_HOME: dir, REMAI_TEST_SAVE: dir }),
    file = f => fs.readFileSync(path.join(home, f), 'utf8');
  fs.writeFileSync(path.join(home, 'a.txt'), 'one\ntwo\n');
  fs.writeFileSync(path.join(home, 'b.txt'), 'bee\n');
  fs.writeFileSync(path.join(dir, 'notes.md'), '# Notes\nremember the milk\n');
  fs.writeFileSync(path.join(dir, 'big.txt'), 'word '.repeat(30000));
  fs.writeFileSync(path.join(dir, 'x.zip'), Buffer.from([80, 75, 0, 0, 1]));
  fs.writeFileSync(path.join(dir, 'pic.png'), png());
  h.run(async () => {
    fs.writeFileSync(path.join(h.data, 'shared.json'), JSON.stringify({ folders: [home] }));
    fs.writeFileSync(path.join(h.data, 'settings.json'), JSON.stringify({ model: 'sees:1b' }));
    const { Projects } = require('../lib/projects');
    new Projects(h.data).add(home);
    const page = await h.start(),
      { until, step } = h,
      last = () => asked.at(-1).messages.at(-1),
      edit = (f, a, b) => `CALL edit_file ${JSON.stringify({ path: path.join(home, f), old: a, new: b })}`;
    await page.click('#new');
    await until(() => document.querySelector('#model-name').textContent === 'sees:1b');
    await page.setInputFiles('#files', [path.join(dir, 'notes.md'), path.join(dir, 'pic.png'), path.join(dir, 'x.zip')]);
    await until(
      () =>
        document.querySelectorAll('#held .one:has(small), #held img').length === 2 &&
        /x\.zip is not a text or a picture/.test(document.querySelector('#notice').textContent),
      null,
      30000
    ); // a program of its own makes the picture smaller, and has to start first
    assert.ok(await page.isDisabled('#send'));
    await h.shot('60-attached');
    await h.ask('What is this?');
    await h.finished();
    assert.match(last().content, /^<file path="notes\.md">\n# Notes\nremember the milk[^]*What is this\?$/);
    assert.equal(last().images.length, 1);
    assert.equal(Buffer.from(last().images[0], 'base64')[0], 0xff);
    assert.ok(await page.isHidden('#held'));
    assert.ok(await page.isHidden('#notice'));
    // Dropped and pasted, too big, taken out, and a model that cannot see
    await page.evaluate(() => {
      const d = new DataTransfer();
      d.items.add(new File(['dropped text'], 'drop.txt'));
      const at = document.querySelector('#thread');
      for (const t of ['dragenter', 'dragover', 'drop'])
        at.dispatchEvent(new DragEvent(t, { dataTransfer: d, bubbles: true, cancelable: true }));
    });
    await until(() => /drop\.txt/.test(document.querySelector('#held').textContent) && !document.querySelector('.drop'));
    await page.evaluate(b => {
      const d = new DataTransfer();
      d.items.add(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
      document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, png().toString('base64'));
    await until(
      () =>
        /Pasted/.test(document.querySelector('#held b:last-of-type') && document.querySelector('#held').textContent) &&
        document.querySelector('#held img')
    );
    await h.model(2);
    await until(() => /tool:1b cannot see pictures/.test(document.querySelector('#held').textContent));
    await page.click('[aria-label^="Take out Pasted"]');
    assert.ok(!(await page.locator('#held img').count()));
    await page.setInputFiles('#files', path.join(dir, 'big.txt'));
    await until(() => /big\.txt/.test(document.querySelector('#held').textContent) && !document.querySelector('#held .alive'));
    const before = asked.length;
    await page.fill('#input', 'read it');
    await page.keyboard.press('Enter');
    await until(() => /tokens, and tool:1b keeps 16,384 in mind/.test(document.querySelector('#notice').textContent));
    assert.equal(await page.inputValue('#input'), 'read it');
    assert.equal(asked.length, before);
    assert.equal(await page.locator('#held .one').count(), 2);
    await page.click('[aria-label="Take out big.txt"]');
    await page.keyboard.press('Enter');
    await until(n => document.querySelectorAll('.reply').length === n, 2);
    await h.finished();
    assert.match(last().content, /dropped text/);
    // The box is empty the moment a message goes, the next one has no picture, and going back brings it back.
    const idle = async () => {
      await until(() => !document.querySelector('#held .alive') && document.querySelector('#held img'));
    };
    await h.model(1);
    await page.click('#new');
    await page.setInputFiles('#files', path.join(dir, 'pic.png'));
    await idle();
    await page.fill('#input', 'Look at it');
    assert.deepEqual(
      await page.evaluate(async () => {
        document.querySelector('#send').click();
        await null;
        return [
          document.querySelector('#held').hidden,
          document.querySelectorAll('#held .one').length,
          document.querySelector('#input').value
        ];
      }),
      [true, 0, '']
    );
    await until(() => document.querySelector('.reply'));
    await h.finished();
    assert.equal(last().images.length, 1);
    await h.ask('And now?');
    await h.finished();
    assert.equal(last().images, undefined, 'only the message it was sent with has it');
    assert.equal(await page.locator('.user').nth(1).locator('img').count(), 0);
    assert.equal(await page.locator('#held .one').count(), 0);
    await page.locator('.user').nth(0).hover();
    await page.locator('.user [data-act=undo]').nth(0).click();
    await until(() => document.querySelector('.leftover') && document.querySelector('#held img'));
    assert.equal(await page.inputValue('#input'), 'Look at it');
    await h.model(2);
    step('files and pictures go with a message, and what does not fit is said');

    await page.click('#new');
    await page.fill('#input', '/');
    await until(() => !document.querySelector('#slash').hidden);
    await h.shot('61-shortcuts', 'light');
    await page.keyboard.type('exp');
    await page.keyboard.press('Enter');
    assert.equal(await page.inputValue('#input'), '/explain ');
    await page.keyboard.type('the queue');
    await page.keyboard.press('Enter');
    await until(() => document.querySelector('.reply'));
    await h.finished();
    assert.match(last().content, /^Explain this in plain words[^]*\n\nthe queue$/);
    assert.equal(await page.textContent('#title'), '/explain the queue');
    await page.fill('#input', '/');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await page.click('text=New shortcut');
    await page.fill('#prompts input', '/Danish Text');
    await page.fill('#prompts textarea', 'Write {details} in Danish.');
    await page.click('#prompts >> text=Save');
    await until(() => /\/danish-text/.test(document.querySelector('#prompts').textContent));
    await h.shot('62-own');
    await page.keyboard.press('Escape');
    await h.ask('/danish-text good morning');
    await h.finished();
    assert.equal(last().content, 'Write good morning in Danish.');
    await h.ask('/usr/bin is a folder');
    await h.finished();
    assert.equal(last().content, '/usr/bin is a folder');
    step('shortcuts put a saved prompt in, and can be made and changed');

    await page.click('#new');
    await h.about('game');
    await h.plan();
    await h.ask(edit('a.txt', 'two', 'TWO'));
    await h.finished();
    assert.equal(file('a.txt'), 'one\ntwo\n');
    assert.ok(!asked.at(-1).tools.some(t => /edit_file|run_command/.test(t.function.name)));
    assert.match(asked.at(-1).messages[0].content, /The user wants a plan first/);
    await until(() => !document.querySelector('.reply:last-of-type .ahead').hidden);
    assert.deepEqual(
      await page.$eval('.step summary', s => [s.querySelector('.what').textContent, s.title.endsWith('game\\a.txt')]),
      ['a.txt', true],
      'the name of the file is not cut off by the folder'
    );
    await h.shot('63-plan');
    await page.click('text=Go ahead');
    await until(n => document.querySelectorAll('.reply').length === n, 2);
    await h.finished();
    assert.equal(last().content, 'Go ahead with the plan.');
    assert.ok(asked.at(-1).tools.some(t => t.function.name === 'edit_file'));
    assert.equal(await page.locator('#plan').count(), 0);
    assert.equal(await page.locator('.ahead:visible').count(), 0);
    step('a plan first, and nothing can change until the user says so');

    await page.click('#new');
    await h.about('game');
    await h.ask(`${edit('a.txt', 'two', 'TWO')}\n${edit('a.txt', 'one', 'ONE')}`);
    await h.finished();
    await h.ask(`${edit('a.txt', 'TWO', 'three')}\n${edit('b.txt', 'bee', 'BEE')}`);
    await h.finished();
    assert.equal(file('a.txt'), 'ONE\nthree\n');
    const back = async (n, what) => {
      await page.locator('.user').nth(n).hover();
      await page.locator('.user [data-act=undo]').nth(n).click();
      if (what) await page.click(`#ctx >> text=${what}`);
      await until(() => document.querySelector('.leftover'));
    };
    await back(1, 'Chat and 2 files');
    assert.equal(file('a.txt'), 'ONE\nTWO\n');
    assert.equal(file('b.txt'), 'bee\n');
    assert.equal(await page.locator('.reply').count(), 1);
    assert.match(await page.inputValue('#input'), /CALL edit_file/);
    await h.shot('64-back');
    await back(0, 'Chat and 1 file');
    assert.equal(file('a.txt'), 'one\ntwo\n');
    assert.match(await page.textContent('.leftover'), /4 messages and 2 files/);
    await page.click('text=Put it back');
    await until(() => document.querySelectorAll('.reply').length === 2);
    assert.equal(file('a.txt'), 'ONE\nthree\n');
    assert.equal(file('b.txt'), 'BEE\n');
    fs.writeFileSync(path.join(home, 'b.txt'), 'somebody\n');
    await back(1, 'Chat and 2 files');
    assert.equal(file('b.txt'), 'somebody\n');
    assert.equal(file('a.txt'), 'ONE\nTWO\n');
    assert.match(await page.textContent('#notice'), /b\.txt was changed by somebody else since/);
    await h.ask('something else');
    await h.finished();
    assert.equal(await page.locator('.leftover').count(), 0);
    assert.ok(!JSON.stringify(asked.at(-1).messages).includes('three'));
    assert.match(await page.locator('.user').nth(1).textContent(), /2 \/ 2/);
    await page.locator('.user').nth(0).hover();
    await page.locator('.user [data-act=edit]').nth(0).click();
    assert.match(await page.textContent('.rewrite'), /Put back 1 file changed after it/);
    await page.fill('.rewrite textarea', 'start over');
    await page.keyboard.press('Enter');
    await until(() => document.querySelectorAll('.reply').length === 1);
    await h.finished();
    assert.equal(file('a.txt'), 'one\ntwo\n');
    step('back to an earlier point, files included, and forward again');

    await page.click('[aria-label="Earlier version"]');
    await until(() => document.querySelectorAll('.reply').length === 2);
    await page.click('#save');
    await page.click('text=Save as Markdown');
    await page.waitForTimeout(400);
    await page.click('#save');
    await page.click('text=Save as JSON');
    await page.waitForTimeout(400);
    const md = fs.readdirSync(dir).find(f => f.startsWith('CALL') && f.endsWith('.md')),
      js = JSON.parse(
        fs.readFileSync(
          path.join(
            dir,
            fs.readdirSync(dir).find(f => f.startsWith('CALL') && f.endsWith('.json'))
          ),
          'utf8'
        )
      ),
      text = fs.readFileSync(path.join(dir, md), 'utf8');
    assert.match(
      text,
      /^# CALL[^]*## You[^]*## tool:1b\n\n- edit_file `[^\n]*a\.txt`\n\n\*\*Changed\*\*, and|^# CALL[^]*## tool:1b\n\n- edit_file/
    );
    assert.match(text, /```diff\n@@ line 2 @@[^\n]*\n-two\n\+TWO\n```/);
    assert.match(text, /All done\./);
    assert.equal(js.from, 'RemAI');
    assert.equal(js.messages.length, 4);
    step('a chat is saved as Markdown and as JSON');
    assert.deepEqual(h.problems, []);
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
