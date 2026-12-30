// By hand, with real models and the real internet: a library connector, a
// draft and the thinking. Usage: node tests/real-new.js <RemAI.exe>
const { harness } = require('./harness');
const h = harness({});
h.run(async () => {
  const page = await h.start(),
    has = (s, t = 45000) => h.until(s => new RegExp(s, 's').test(document.querySelector('#extras').textContent), s, t);
  await page.waitForFunction(() => app.get().models.length);
  await page.evaluate(async () => {
    app.set({ defaults: await remai.settings({ jobModel: 'gemma4:12b', codeModel: 'gemma4:12b' }) });
    app.pick('gemma4:12b');
  });
  await page.click('#open-extras');
  await page.click('#extras >> text=Browse');
  await has('Context7');
  await page.locator('.entry .btn').first().click();
  await page.click('text=Add connector');
  await has('Context7 is added');
  await page.click('#extras >> text=Yours');
  await has('Connected, \\d+ tool');
  h.step('Context7 connects');
  await page.click('#extras >> text=Make your own');
  await page.fill('[data-keep=wish]', 'Look up coordinates of a city and the current temperature with open-meteo.com. It needs no key.');
  await page.click('text=Write a draft');
  await page.waitForSelector('[data-keep=cname]', { timeout: 60000 });
  console.log(JSON.stringify(await page.evaluate(() => K.draft)).slice(0, 900));
  await h.shot('30-real-draft');
  await page.keyboard.press('Escape');
  await page.click('#new');
  await page.fill('#input', 'A farmer has 17 sheep, all but 9 run away, then he buys half as many as he has left, rounded up. How many?');
  await page.keyboard.press('Enter');
  await h.until(() => document.querySelector('.thought .md')?.textContent.length > 120, null, 60000);
  await h.shot('31-real-thinking');
  await h.finished(60000);
  await page.click('.thought .line');
  await h.shot('32-real-thought');
  h.step('thinks and answers');
  await h.app.close();
});
