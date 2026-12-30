// A short run against the real Ollama and a real model.
// Usage: node tests/real.js [path to RemAI.exe]
const assert = require('assert');
const { harness } = require('./harness');

const MODEL = process.env.REMAI_TEST_MODEL || 'qwen3.5:9b';
const OTHER = process.env.REMAI_TEST_OTHER || 'gemma4:12b';
const LONG = 240000;
const h = harness();

h.run(async () => {
  const page = await h.start();
  const { until, ask, finished, shot, step } = h;
  await until(() => document.querySelector('#model-name').textContent !== 'Choose a model');
  await page.click('#new');
  await shot('1-empty-dark');
  await shot('1-empty-light', 'light');
  await page.click('#model');
  await page.locator('#models .pick', { hasText: MODEL }).click();
  await ask('Print hello in Python. Only a code block.');
  await until(() => document.querySelector('.reply.live .thought .md')?.textContent.length > 80, null, LONG);
  await shot('3-streaming');
  await finished(LONG);
  assert.ok(await page.locator('.code').count(), 'code block');
  assert.ok(
    await page.evaluate(() => {
      const t = app.get().trace;
      return t.final && t.tokens.length >= t.final.eval_count - 2;
    }),
    'every token recorded'
  );
  await h.stats();
  await page.waitForTimeout(1500);
  await shot('4-stats-dark');
  await shot('4-stats-light', 'light');
  step('real reply, thinking and stats');
  await page.click('[data-tab=tokens]');
  await page.locator('.tok.t').nth(4).hover();
  await shot('5-tokens');
  await page.click('[data-tab=raw]');
  await shot('6-raw');
  await page.click('[data-tab=stats]');
  step('real token odds');

  await page.click('#model');
  await page.locator('#think .button-group button', { hasText: 'Off' }).click();
  await page.keyboard.press('Escape');
  await page.click('#model');
  await page.locator('#models .pick', { hasText: OTHER }).click();
  await ask('Which word did I ask you to print? Only the word.');
  await finished(LONG);
  assert.match(await page.locator('.reply .md.text').last().textContent(), /hello/i);
  await page.click('#model');
  await page.waitForTimeout(600);
  await shot('7-switched');
  step('switched model remembers the chat');

  const danger = await page.evaluate(() => {
    const d = document.createElement('div');
    markdown(d, '<img src=x onerror="window.bad=1"> [x](javascript:alert(1)) ![p](https://example.com/a.png)');
    return { html: d.innerHTML, bad: window.bad };
  });
  assert.ok(!danger.bad && !/<img src="?x|javascript:/.test(danger.html), danger.html);
  await page.waitForTimeout(200);
  assert.deepEqual(
    h.problems.filter(p => !/example\.com/.test(p)),
    []
  );
  await h.app.close();
  const ps = await (await fetch('http://127.0.0.1:11434/api/ps')).json();
  assert.ok(!(ps.models || []).some(m => m.name === MODEL || m.name === OTHER), 'models unloaded on close');
  step('closing frees the graphics memory');
});
