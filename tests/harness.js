// Shared by both tests: starts the app in a throwaway data folder.
const PATIENCE = process.env.CI ? 30000 : 8000; // ms; the machines of GitHub stand still for seconds now and then
const { _electron } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const shots = path.join(__dirname, 'shots');

function harness(extraEnv = {}) {
  fs.mkdirSync(shots, { recursive: true });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'));
  const env = {
    ...process.env,
    REMAI_DATA: data,
    REMAI_UNSEEN: '1',
    REMAI_CLAUDE_HOME: data,
    REMAI_CLAUDE: `node "${path.join(__dirname, 'fake', 'claude.js')}"`,
    ...(extraEnv.REMAI_OLLAMA ? { REMAI_CARD: '1600,16376' } : {}),
    ...extraEnv
  };
  const packed = process.argv[2];
  // Windows pauses drawing in covered windows, which would stall the waits.
  const args = ['--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding'];
  const h = { problems: [], data, step: n => console.log('ok -', n) };
  h.start = async () => {
    h.app = await _electron.launch(
      packed ? { executablePath: path.resolve(packed), args, env } : { executablePath: require('electron'), args: [root, ...args], env }
    );
    const page = (h.page = await h.app.firstWindow());
    page.setDefaultTimeout(Math.max(10000, PATIENCE));
    await page.waitForLoadState('load');
    page.on('pageerror', e => h.problems.push(e.message));
    page.on('console', m => m.type() === 'error' && h.problems.push(m.text()));
    h.until = (fn, arg, timeout = PATIENCE) => page.waitForFunction(fn, arg, { timeout, polling: 50 });
    h.finished = timeout =>
      h.until(() => !document.querySelector('#send.stop') && document.querySelector('.reply:last-child:not(.live)'), null, timeout);
    h.ask = async text => {
      if (!(await page.locator('#input').isVisible())) await page.click('#new');
      const n = await page.locator('.reply').count();
      await page.fill('#input', text);
      await page.keyboard.press('Enter');
      await h.until(n => document.querySelectorAll('.reply').length > n, n);
    };
    h.stats = async () => {
      if (await page.locator('#panel').isHidden()) await page.keyboard.press('Control+i');
      await page.waitForSelector('#panel:not([hidden])');
    }; // closed until it is opened, chat by chat
    h.plan = async () => {
      await page.click('#more-of');
      await page.click('#ctx >> text=Make a plan first');
    };
    // How much the chosen model thinks: Off, Usual, Low and so on. Returns what there is to pick.
    h.levels = async () => {
      if (!(await page.locator('#models.menu:not([hidden])').count())) await page.click('#model');
      return page.$$eval('#think .button-group button', l => l.map(b => b.textContent));
    };
    h.think = async words => {
      await h.levels();
      await page.locator('#think .button-group button', { hasText: new RegExp(`^${words}$`) }).click();
      await page.keyboard.press('Escape');
    };
    // Picks what the next chat is about: the name of a project, No project, or All shared folders.
    h.about = async name => {
      await page.click('#project');
      await page.click(`#ctx >> text=${name}`);
      await h.until(() => document.querySelector('#ctx').hidden);
    };
    h.model = async n => {
      await page.click('#model');
      await page
        .locator('#models .pick')
        .nth(n - 1)
        .click();
    }; // the nth model in the menu
    h.shot = async (name, scheme = 'dark') => {
      await page.evaluate(s => {
        document.documentElement.dataset.theme = s;
      }, scheme);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(shots, name + '.png') });
    };
    return page;
  };
  h.run = main =>
    main()
      .then(() => {
        fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        console.log('all passed');
        process.exit(0);
      })
      .catch(async e => {
        console.error('FAILED', e, h.problems);
        try {
          console.error('Jobs that ended early:', fs.readFileSync(path.join(data, 'log.txt'), 'utf8'));
        } catch {
          /* none did */
        }
        console.error(
          (await h.page.evaluate(() => (document.querySelector('dialog[open]') || document.body).innerText).catch(() => '')).slice(0, 700)
        );
        await h.shot('failed').catch(() => {});
        await h.app?.close().catch(() => {});
        process.exit(1);
      });
  return h;
}
module.exports = { harness };
