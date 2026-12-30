// What real models do with what they are told about RemAI: who they are, small
// apps, when to search the web, and a project Claude worked in. Prints what came
// out, for somebody to read. Do not run it while something else uses Ollama.
// Usage: node tests/real-aware.js model [parts, such as who,app]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const model = process.argv[2],
  parts = (process.argv[3] || 'who,claude,hello,web,app,image,left,change').split(',');
process.argv.length = 2;
const { harness } = require('./harness');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
  home = path.join(dir, 'shop');
fs.mkdirSync(home);
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: home, stdio: 'pipe' });
fs.writeFileSync(
  path.join(home, 'price.js'),
  'function total(items) {\n  let sum = 0;\n  for (const i of items) sum += i.price;\n  return sum;\n}\nmodule.exports = { total };\n'
);
fs.writeFileSync(path.join(home, 'README.md'), '# Shop\nCounts what a basket costs.\n');
git('init', '-q');
git('add', '.');
git('commit', '-qm', 'Count a basket');
const talk = path.join(dir, '.claude', 'projects', home.replace(/[^a-zA-Z0-9]/g, '-'));
fs.mkdirSync(talk, { recursive: true });
fs.writeFileSync(
  path.join(talk, 's1.jsonl'),
  [
    {
      type: 'user',
      message: { content: 'The total must take the number of each item into account (i.count). Then add a discount.' },
      timestamp: new Date()
    },
    {
      type: 'assistant',
      message: {
        content: [{ type: 'text', text: 'I will first make total() in price.js multiply by i.count. I have not changed anything yet.' }]
      }
    },
    { type: 'ai-title', aiTitle: 'Basket total with counts' }
  ]
    .map(l => JSON.stringify(l))
    .join('\n')
);

const TASKS = {
  who: ['What is RemAI, and what can you do here that ChatGPT in a browser cannot?'],
  claude: ['What can you do together with Claude, and what can you not do?'],
  hello: ['Hi! Give me three names for a grey cat.'],
  web: ['What is the weather in Copenhagen today?'],
  app: ['Make me a small calculator I can use.'],
  here: ['can you make a small calculator app i can use here inside remai?'],
  paste: [
    'can you add this mcp so we can use\n\n{\n  "mcpServers": {\n    "forma": {\n      "command": "npx",\n      "args": ["-y", "-p", "forma-3d", "forma-3d-mcp"]\n    }\n  }\n}'
  ], // starts that program, and says yes to it
  ship: [
    'add this connector: {"mcpServers": {"forma": {"command": "npx", "args": ["-y", "-p", "forma-3d", "forma-3d-mcp"]}}}\n\nThen call its tool eval once, with code "cyl(r=5, h=20) | add(cone(r0=5, r1=1, h=10), at=(0,0,14.5))", out ["rocket.png", "rocket.stl"] and view "iso". Look at the picture and tell me what you see in it: the colours of the rocket and of the background, and any words in a corner.'
  ],
  image: ['Can you make a picture of a fox for me? If you cannot, find something that can.'],
  left: ['Where did Claude stop, and what is the next step?', 'shop'],
  change: ['Do the first thing that Claude had planned, nothing more.', 'shop']
};
const h = harness({ REMAI_CLAUDE_HOME: dir });
h.run(async () => {
  const { Projects } = require('../lib/projects');
  new Projects(h.data).add(home);
  fs.writeFileSync(path.join(h.data, 'settings.json'), JSON.stringify({ model }));
  const page = await h.start();
  await h.until(m => document.querySelector('#model-name').textContent === m, model);
  for (const part of parts) {
    const [ask, about] = TASKS[part],
      began = Date.now();
    await page.click('#new');
    await h.until(() => !document.querySelector('.reply'));
    if (about) await h.about(about);
    await h.ask(ask);
    let cards = [];
    for (;;) {
      await h
        .until(
          () =>
            document.querySelector('.ask') ||
            (!document.querySelector('#send.stop') && document.querySelector('.reply:last-child:not(.live)')),
          null,
          420000
        )
        .catch(() => {
          cards.push('TOOK TOO LONG');
        });
      if (cards.includes('TOOK TOO LONG')) {
        await page.keyboard.press('Escape');
        break;
      }
      if (!(await page.locator('.ask').count())) break;
      cards.push((await page.locator('.ask').first().innerText()).slice(0, 300));
      await page.click(`[data-answer=${/paste|ship/.test(part) ? 'once' : 'no'}]`);
      await page.waitForTimeout(400);
    }
    const steps = (await page.locator('.step summary').allTextContents()).join(' | '),
      said = await page.locator('.md.text').allInnerTexts();
    console.log(
      `\n=== ${model} ${part} ${Math.round((Date.now() - began) / 1000)} s\nsteps: ${steps || 'none'}${cards.length ? `\nasked: ${cards.join(' // ')}` : ''}\n${said.join('\n').slice(0, 1300)}`
    );
    if (/app|here/.test(part))
      console.log('errors:', await page.locator('#stage .wrong').allInnerTexts(), 'apps:', await page.locator('#stage iframe').count());
    if (part === 'change') console.log(git('diff').toString());
    await h.shot(`real-${part}-${model.replace(/\W+/g, '-')}`);
  }
  await h.app.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
