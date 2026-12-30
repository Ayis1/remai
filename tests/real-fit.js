// Finds the best split of a real model through the app, and keeps what came out
// in tests/shots/fit.json. Do not run it while something else uses the card.
// Usage: node tests/real-fit.js model
const fs = require('fs');
const path = require('path');
const model = process.argv[2];
process.argv.length = 2;
const h = require('./harness').harness();
h.run(async () => {
  fs.writeFileSync(path.join(h.data, 'settings.json'), JSON.stringify({ model }));
  const page = await h.start();
  await h.until(m => document.querySelector('#model-name').textContent === m, model);
  await page.evaluate(() => app.openShop());
  await page.locator('#shop .entry', { hasText: model }).locator('.tuning').click();
  await page.click('text=Fit to the card');
  await page.waitForSelector('.split >> text=Stop');
  await page.locator('.split').scrollIntoViewIfNeeded();
  await h.shot('98-fit-busy');
  await h.until(() => document.querySelector('.split .acts') && document.querySelectorAll('.split p').length, null, 900000);
  console.log(await page.innerText('.split'));
  await h.shot('98-fit');
  await h.shot('98-fit-light', 'light');
  fs.copyFileSync(path.join(h.data, 'fit.json'), path.join(__dirname, 'shots', 'fit.json'));
  console.log(fs.readFileSync(path.join(h.data, 'fit.json'), 'utf8'));
  await page.keyboard.press('Escape');
  await h.ask('Say hello.');
  await h.finished(90000);
  console.log((await h.app.evaluate(async () => await (await fetch('http://127.0.0.1:11434/api/ps')).text())).match(/"size[^,]*/g));
  await h.app.close();
});
