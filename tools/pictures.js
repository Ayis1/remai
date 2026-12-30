// Takes the pictures of the README again, with a made-up shop and a stand-in for
// Ollama, so nothing of the user is in them. Usage: node tools/pictures.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { harness } = require('../tests/harness');

const out = path.join(__dirname, '..', 'docs', 'pictures'),
  MODEL = 'qwen4:35b-a3b',
  wait = ms => new Promise(ok => setTimeout(ok, ms));
const CART = `export function total(lines) {\n  let sum = 0;\n  for (const line of lines) sum += line.price;\n  return sum;\n}\n`;
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
  shop = path.join(dir, 'corner-shop'),
  cart = path.join(shop, 'src', 'cart.js');
fs.mkdirSync(path.join(shop, 'src'), { recursive: true });
fs.writeFileSync(cart, CART);
const ROUNDS = [
  {
    think:
      'The total is wrong when somebody buys two of the same thing. I look at how the cart adds up its lines before I change anything.',
    call: ['read_file', { path: cart }]
  },
  {
    think: 'It adds the price of each line once and never looks at the count. So the price has to be multiplied by the count.',
    call: [
      'edit_file',
      {
        path: cart,
        old: '  for (const line of lines) sum += line.price;',
        new: '  for (const line of lines) sum += line.price * line.count;'
      }
    ]
  },
  {
    text: 'The cart added the price of each line once, whatever the count was. It now multiplies the price by the count, so two apples cost twice as much as one.\n\nThe change is one line in `src/cart.js`. You can undo it above.'
  }
];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const json = o => res.end(JSON.stringify(o)),
    line = o => res.write(JSON.stringify(o) + '\n');
  if (req.url === '/api/tags')
    return json({
      models: [
        [MODEL, 2.2e10],
        ['gemma4:12b', 7.7e9],
        ['qwen3.8:27b', 1.7e10]
      ].map(([name, size]) => ({ name, size, digest: name, details: {} }))
    });
  if (req.url === '/api/ps') return json({ models: [{ name: MODEL, size: 2.2e10, size_vram: 1.3e10, context_length: 16384 }] });
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools', 'thinking'], model_info: {} });
  if (req.url !== '/api/chat') return json({ version: 'test', models: [], done: true });
  const b = JSON.parse(body);
  if (!b.messages?.length) return json({ done: true });
  const at = b.messages.findLastIndex(m => m.role === 'user'),
    r = ROUNDS[b.messages.slice(at).filter(m => m.role === 'tool').length] || ROUNDS[2];
  let n = 0;
  await wait(300);
  const from = Date.now();
  for (const [key, text] of [
    ['thinking', r.think],
    ['content', r.text]
  ])
    for (const t of (text || '').match(/\s*\S+/g) || []) {
      n++;
      line({
        message: { role: 'assistant', content: '', [key]: t },
        logprobs: [{ token: t, logprob: -Math.abs(Math.sin(n * 7)) / 2 }],
        done: false
      });
      await wait(14 + 5 * Math.sin(n / 4));
    }
  if (r.call)
    line({
      message: { role: 'assistant', content: '', tool_calls: [{ function: { name: r.call[0], arguments: r.call[1] } }] },
      done: false
    });
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 1840,
      prompt_eval_duration: 1e9,
      eval_count: n,
      eval_duration: (Date.now() - from) * 1e6
    }) + '\n'
  );
});
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`,
    h = harness({ REMAI_VRAM: String(16 * 1024 ** 3), REMAI_OLLAMA: url, REMAI_CATALOG: url, REMAI_CLAUDE_HOME: dir }),
    save = (f, o) => {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, JSON.stringify(o));
    },
    now = Date.now();
  h.run(async () => {
    process.env.REMAI_CLAUDE_HOME = dir;
    const { Projects } = require('../lib/projects'),
      P = new Projects(h.data),
      p = P.add(shop, true);
    save(path.join(dir, '.claude.json'), { projects: { [shop]: { mcpServers: { remai: { command: 'node' } } } } });
    P.hear(shop); // never in the real settings of Claude
    save(path.join(h.data, 'settings.json'), { model: MODEL });
    save(path.join(h.data, 'shared.json'), { folders: [shop] });
    const job = (min, thread, title, kind, made, more) => {
      const id = randomUUID(),
        at = now - min * 6e4;
      save(path.join(h.data, 'conversations', id + '.json'), {
        id,
        title,
        createdAt: at,
        updatedAt: at + 4e4,
        from: 'claude',
        shared: true,
        project: p.id,
        projectName: p.name,
        messages: [
          { role: 'user', content: title, at },
          {
            id: randomUUID(),
            role: 'assistant',
            content: 'Done.',
            parts: [{ kind: 'text', text: 'Done.', tokens: 2, from: 0, to: 10 }],
            model: MODEL,
            at,
            stats: { tokens: made, promptTokens: made * 9, perSecond: 58, totalMs: made * 22 }
          }
        ],
        job: {
          state: 'done',
          kind,
          thread,
          task: title,
          model: MODEL,
          files: 3,
          parts: 1,
          finished: 1,
          read: made * 9,
          wrote: made,
          ms: made * 22,
          startedAt: at,
          endedAt: at + made * 22,
          ...more
        }
      });
    };
    const change = [{ path: cart, made: false, blocks: [{ line: 3, old: 'a\n', now: 'b\nc\n' }] }];
    job(12, 'Checkout', 'Round prices to whole cents', 'code', 940, { change: true, changes: change });
    job(31, 'Checkout', 'Find every place that reads the cart', 'general', 610);
    job(48, 'Checkout', 'Review the new discount code', 'audit', 1720);
    job(95, 'Stock', 'Warn when fewer than five are left', 'code', 1310, { change: true, changes: change });
    job(130, 'Stock', 'Summarise the log of last night', 'general', 420);
    [
      ['plan-1', 'Build the web shop', process.pid],
      ['art-1', 'Pictures for the front page', process.ppid]
    ].forEach(([sessionId, name, pid]) =>
      save(path.join(dir, '.claude', 'sessions', pid + '.json'), {
        pid,
        sessionId,
        cwd: shop,
        name,
        startedAt: now + 6e4,
        updatedAt: now,
        entrypoint: 'claude-desktop',
        status: 'idle'
      })
    );
    {
      const d = path.join(dir, '.claude', 'projects', shop.replace(/[^a-zA-Z0-9]/g, '-'));
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(
        path.join(d, 'plan-1.jsonl'),
        [
          { type: 'user', message: { role: 'user', content: '<wake>\n<project id="chan_01CornerShop" type="project">' } },
          { type: 'system', content: 'Project: "Corner shop" (id: `chan_01CornerShop`)' }
        ]
          .map(l => JSON.stringify(l))
          .join('\n')
      );
    } // a thread of a project in Claude Desktop
    const page = await h.start();
    await page.setViewportSize({ width: 1360, height: 900 });
    fs.mkdirSync(out, { recursive: true });
    const shot = async name => {
      for (const s of ['dark', 'light']) {
        await page.evaluate(s => {
          document.documentElement.dataset.theme = s;
          document.querySelectorAll('#page *').forEach(n => {
            if (!n.children.length && /remai-test/.test(n.textContent)) n.textContent = 'C:\\Projects\\corner-shop';
          });
        }, s);
        if (/remai-test|AppData/.test(await page.evaluate(() => document.body.innerText)))
          throw new Error('The picture shows a folder of this PC.');
        await wait(400);
        await page.screenshot({ path: path.join(out, `${name}-${s}.png`) });
      }
    };
    await page.locator('#list .project button').first().click();
    await page.waitForFunction(() => /Claude project/.test(document.querySelector('#page').textContent));
    await page.mouse.move(700, 840);
    await shot('project');
    await page.click('#new');
    await h.about('corner-shop');
    await h.ask('Two apples cost as much as one. Can you repair the total?');
    await h.finished(20000);
    await h.stats();
    await page.evaluate(() => {
      document.querySelector('#scroll').scrollTop = 0;
    });
    await page.mouse.move(700, 840);
    await wait(700);
    await shot('chat');
    await h.app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
