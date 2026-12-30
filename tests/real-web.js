// Real models with the real web search. Usage: node tests/real-web.js [path to RemAI.exe]
const assert = require('assert');
const { harness } = require('./harness');
const LONG = 90000;
const h = harness();
h.run(async () => {
  const page = await h.start();
  await h.until(() => document.querySelector('#model-name').textContent !== 'Choose a model');
  for (const model of ['qwen3.5:9b', 'gemma4:12b']) {
    await page.click('#new');
    await page.click('#model');
    await page.locator('#models .pick', { hasText: model }).click();
    await h.ask('What is the newest stable Unreal Engine version and when did it come out? Look it up, answer in one sentence.');
    await h.finished(LONG);
    await page.waitForTimeout(500);
    console.log(
      model,
      '|',
      (await page.locator('.step summary').allTextContents()).join(' | '),
      '|',
      await page.locator('.md.text').last().textContent()
    );
    assert.ok(await page.locator('.step details.done').count(), 'it searched');
    await h.shot('11-web-' + model.split(':')[0]);
    h.step(model + ' answers from the web');
  }
  await h.app.close();
});
