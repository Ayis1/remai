// Drives the real app against the real local model, in a throwaway data folder.
// Usage: node tests/smoke.js [path to Nook.exe]
const { _electron } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const shots = path.join(__dirname, 'shots');
const MODEL = process.env.NOOK_TEST_MODEL || 'qwen3.5:9b';

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nook-test-'));
  const env = { ...process.env, NOOK_DATA: data };
  const packed = process.argv[2];
  // Windows pauses drawing in covered windows, which would stall the waits below.
  const args = ['--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding'];
  const launch = () => _electron.launch(packed
    ? { executablePath: path.resolve(packed), args, env }
    : { executablePath: require('electron'), args: [root, ...args], env });
  let app = await launch();
  let page = await app.firstWindow();
  const problems = [];
  const watch = p => { p.on('pageerror', e => problems.push(e.message)); p.on('console', m => m.type() === 'error' && problems.push(m.text())); };
  watch(page);
  const shot = async (name, scheme = 'dark') => { await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, name + '.png') }); };
  const ask = async text => { await page.fill('#input', text); await page.keyboard.press('Enter'); };
  const finished = () => page.waitForFunction(() => !document.querySelector('#send.stop') && document.querySelector('.reply:last-child:not(.live)'), null, { timeout: 240000, polling: 50 });
  const step = n => console.log('ok -', n);

  await page.waitForFunction(m => [...document.querySelectorAll('#model-name')].some(n => n.textContent && n.textContent !== 'Choose a model'), MODEL, { timeout: 30000 });
  await shot('1-empty-dark'); await shot('1-empty-light', 'light');
  await page.click('#model');
  await page.locator('#models > button', { hasText: MODEL }).waitFor();
  await shot('2-models');
  await page.locator('#models > button', { hasText: MODEL }).click();
  assert.equal(await page.textContent('#model-name'), MODEL);
  step('model picker');

  await ask('Write a short Python function that computes damage after armor, with armor / (armor + 100) reduction. Below the code, outside it, add a Markdown table with 3 example values. Keep it brief.');
  await page.waitForFunction(() => document.querySelector('.reply .md')?.textContent.length > 40, null, { timeout: 240000, polling: 50 });
  await shot('3-streaming');
  await finished();
  assert.ok(await page.locator('.code').count() >= 1, 'code block');
  assert.ok(await page.locator('.md table').count() >= 1, 'table');
  await shot('4-reply-dark'); await shot('4-reply-light', 'light');
  step('streamed reply with code and table');

  await ask('Which programming language did you just use? One word.');
  await finished();
  assert.match(await page.locator('.reply .md').last().textContent(), /python/i);
  step('remembers the conversation');

  // Leave a running reply, start another chat, come back.
  await page.keyboard.press('Control+n');
  await ask('Write a 400 word story about a lighthouse.');
  await page.waitForFunction(() => document.querySelector('.reply.live .md')?.textContent.length > 60, null, { timeout: 240000, polling: 50 });
  await page.locator('.item > button:first-child').nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll('.reply').length === 2);
  const before = await page.locator('.reply .md').last().textContent();
  await page.waitForTimeout(700);
  assert.equal(await page.locator('.reply .md').last().textContent(), before, 'no text leaks between chats');
  await page.locator('.item > button:first-child').first().click();
  await page.waitForSelector('.reply.live');
  await page.keyboard.press('Escape');
  await finished();
  assert.match(await page.locator('.note').last().textContent(), /Stopped/);
  step('background reply and stop');

  await page.click('#think');
  await page.keyboard.press('Control+n');
  await ask('Is 91 prime? Answer in one sentence.');
  await finished();
  assert.ok(await page.locator('.thought:not([hidden])').count(), 'thinking shown');
  await page.locator('.thought summary').click();
  await shot('5-thinking');
  step('thinking');
  await page.locator('[data-act=retry]').last().click();
  await page.waitForSelector('.reply.live');
  await finished();
  assert.equal(await page.locator('.reply').count(), 1);
  step('answer again');

  await page.locator('.item').first().click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Rename' }).click();
  await page.fill('.item input', 'Prime check'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#title').textContent === 'Prime check');
  await page.locator('.item').nth(1).click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Delete' }).click();
  await page.locator('#ctx button', { hasText: 'Delete for good?' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.item').length === 2);
  step('rename and delete');

  // Text from a model must stay text.
  const danger = await page.evaluate(() => {
    const d = document.createElement('div');
    markdown(d, '<img src=x onerror="window.bad=1"> [x](javascript:alert(1)) ![p](https://example.com/a.png)');
    return { html: d.innerHTML, bad: window.bad };
  });
  assert.ok(!danger.bad && !/<img src="?x|javascript:/.test(danger.html), danger.html);
  problems.splice(0, problems.length, ...problems.filter(p => !/example\.com/.test(p)));
  step('unsafe markup is neutralised');

  await app.close();
  const ps = await (await fetch('http://127.0.0.1:11434/api/ps')).json();
  assert.ok(!(ps.models || []).some(m => m.name === MODEL), 'model unloaded on close');
  step('closing frees the graphics memory');
  app = await launch(); page = await app.firstWindow(); watch(page);
  await page.waitForFunction(() => document.querySelectorAll('.item').length === 2);
  await page.locator('.item > button:first-child').first().click();
  await page.waitForSelector('.reply');
  await page.setViewportSize?.({ width: 640, height: 560 }).catch(() => {});
  await shot('6-narrow');
  step('chats survive a restart');
  await app.close();
  assert.deepEqual(problems, []);
  fs.rmSync(data, { recursive: true, force: true });
  console.log('all passed');
})().catch(e => { console.error('FAILED', e); process.exit(1); });
