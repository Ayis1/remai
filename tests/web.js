// RemAI's own web search and the hidden browser, against pages made here.
// Usage: node tests/web.js
const assert = require('node:assert/strict');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http');

let engine = 'good',
  asked = [],
  exa = 0;
const seen = [];
const hit = (t, u, s) =>
  `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(u)}">${t}</a><a class="result__snippet">${s}</a></div>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'),
    html = (t, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><title>A page</title><body>${t}`);
    };
  seen.push(u.pathname);
  if (u.pathname === '/engine') {
    asked.push([u.searchParams.get('q'), Date.now()]);
    if (engine === 'no') return html('<div class="anomaly-modal__modal">Select all ducks</div>', 202);
    if (engine === 'odd') return html(hit('Shoes', 'https://shoes.example/', 'Buy them') + hit('Hats', 'https://hats.example/', 'Also'));
    return html(
      hit('Ad', 'https://ad.example/', 'cats cooldown').replace('"result"', '"result result--ad"') +
        hit('Cooldown cats', 'https://cats.example/a', 'All about a cooldown for cats') +
        hit('Cats again', 'https://cats.example/b', 'More cooldown')
    );
  }
  if (u.pathname === '/direct/stack')
    return res.end(
      JSON.stringify({
        items: [
          {
            title: 'Why &quot;cooldown&quot; fails',
            link: 'https://stackoverflow.com/q/1',
            answer_count: 2,
            accepted_answer_id: 5,
            score: 9,
            tags: ['c++']
          }
        ]
      })
    );
  if (u.pathname === '/exa') {
    let b = '';
    req.on('data', d => {
      b += d;
    });
    req.on('end', () => {
      const m = b && JSON.parse(b),
        out = r => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: r }));
        };
      if (!m) {
        res.statusCode = 405;
        return res.end();
      }
      if (m.method === 'initialize')
        return out({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'x', version: '1' } });
      if (m.id == null) {
        res.statusCode = 202;
        return res.end();
      }
      if (m.method === 'tools/call') {
        exa++;
        return out({ content: [{ type: 'text', text: 'from exa' }] });
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'no' } }));
    });
    return;
  }
  if (u.pathname === '/page')
    return html(
      `<nav>Menu Menu</nav><main><h2>Heading</h2><p>${'Some text about ducks. '.repeat(30)}</p><a href="/other">Another page</a><img src="/pic.png"></main><script>fetch('http://127.0.0.1:1/x').catch(()=>{});document.querySelector('main').append('Written by a script.');window.open('/popup');alert('stop')</script><footer>Foot</footer>`
    );
  if (u.pathname === '/late')
    return html(
      `<div id="a"></div><script>setTimeout(()=>{document.querySelector('#a').textContent='${'Late words. '.repeat(50)}'},1200)</script>`
    );
  if (u.pathname === '/robot') return html('Checking your browser. Please verify you are human.');
  if (u.pathname === '/closed') return html('Go away', 403);
  if (u.pathname === '/file') {
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename=a.zip' });
    return res.end('PK');
  }
  html('nothing', 404);
});
server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port,
    base = `http://127.0.0.1:${port}`,
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'));
  Object.assign(process.env, {
    REMAI_ENGINE: base + '/engine',
    REMAI_DIRECT: base + '/direct',
    REMAI_SEARCH: base + '/exa',
    REMAI_PACE: '300',
    REMAI_READER_OPEN: `127.0.0.1:${port}`,
    REMAI_DATA: dir
  });
  const { Search } = require('../lib/search'),
    { fits, askers } = require('../lib/web'),
    { place, open } = require('../lib/filter'),
    { badAddress } = require('../lib/toolbox');
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '192.168.1.1',
    '172.20.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    '::ffff:192.168.1.1',
    '64:ff9b::a00:1',
    '2002:c0a8:101::',
    'x'
  ])
    assert.ok(!open(ip), ip);
  for (const ip of ['1.1.1.1', '140.82.121.4', '2606:4700::1111']) assert.ok(open(ip), ip);
  await assert.rejects(place('localhost', 80), /home network/);
  await assert.rejects(place('1.1.1.1', 22), /usual ports/);
  await assert.rejects(place('127.0.0.1', 80, '127.0.0.1:81'), /home network/);
  assert.ok(badAddress('http://192.168.0.1/') && badAddress('file:///c:/x'));
  console.log('ok - pages cannot reach this PC or the home network');

  const list = (...t) => t.map(x => ({ title: x, text: '', url: 'https://a.example/' }));
  assert.ok(fits('dodge cooldowns unreal', list('Unreal dodge', 'A cooldown')));
  assert.ok(!fits('dodge cooldowns unreal', list('Shoes', 'Hats')));
  assert.ok(!fits('dodge', list('dodge')));
  assert.deepEqual(
    [
      askers('undefined reference to vtable c++'),
      askers('who is Jorn Utzon'),
      askers('best open source library for charts'),
      askers('weather tomorrow')
    ],
    [['stack'], ['wikipedia'], ['github'], []]
  );
  const s = new Search(dir, {
      open() {
        throw new Error('no key');
      }
    }),
    again = () => fs.rmSync(path.join(dir, 'web'), { recursive: true, force: true });
  let r = await s.run({ query: 'c++ cooldown for cats' });
  assert.match(
    r,
    /Title: Cooldown cats\nURL: https:\/\/cats\.example\/a\nAll about.*Why "cooldown" fails \(Stack Overflow\).*one accepted.*\[Found with RemAI's own search: DuckDuckGo, Stack Overflow\]$/s
  );
  assert.ok(!/ad\.example/.test(r));
  assert.equal(exa, 0);
  await s.run({ query: 'C++  cooldown for cats' });
  assert.equal(asked.length, 1, 'remembered');
  await Promise.all([s.run({ query: 'cats one' }), s.run({ query: 'cats two' })]);
  assert.ok(asked[2][1] - asked[1][1] >= 290, 'one after the other, with a pause');
  engine = 'odd';
  r = await s.run({ query: 'cooldown for cats today' });
  assert.match(r, /^from exa.*Found with Exa, the backup, because: What was found does not fit/s);
  assert.ok(!s.resting('own'));
  s.backup(false);
  again();
  r = await s.run({ query: 'cooldown for cats today' });
  assert.match(r, /Shoes.*may not fit the question well.*own search/s);
  assert.equal(exa, 1);
  engine = 'no';
  await assert.rejects(s.run({ query: 'cats three' }), /not available until/);
  assert.equal(s.resting('own').why, 'blocked');
  const n = asked.length;
  s.backup(true);
  assert.match(await s.run({ query: 'cats four' }), /from exa/);
  assert.equal(asked.length, n, 'nothing is sent while it rests');
  console.log('ok - it searches by itself, calmly, and the backup steps in only when needed');

  s.backup(false);
  const read = p => s.run({ url: base + p });
  seen.length = 0;
  r = await read('/page');
  assert.match(
    r,
    /^A page\n.*## Heading\n.*about ducks.*Written by a script\..*Links on this page:\nAnother page: http.*\/other\n\n\[Read with/s
  );
  assert.ok(!/Menu|Foot/.test(r));
  assert.ok(!seen.includes('/pic.png') && !seen.includes('/popup'));
  assert.match(await read('/late'), /Late words/);
  await assert.rejects(read('/robot'), /whether a person is reading/);
  await assert.rejects(read('/closed'), /does not let this page be read \(403\)/);
  await assert.rejects(read('/gone'), /not there \(404\)/);
  await assert.rejects(read('/file'), /file to download/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(s.run({ url: base + '/late?2' }, stop.signal));
  s.backup(true);
  assert.match(await read('/closed'), /from exa.*Read with Exa, the backup, because: The site does not let/s);
  console.log('ok - pages are read without a window, and a site that says no is left alone\nall passed');
  s.web.close();
  setTimeout(() => {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    process.exit(0);
  }, 600);
});
process.on('unhandledRejection', e => {
  console.error('FAILED', e);
  process.exit(1);
});
