// The library of connectors and skills, and making your own, against stand-ins
// for the registry, GitHub, a model and a web service.
// Usage: node tests/library.js [path to RemAI.exe]
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { harness } = require('./harness');
const { answer } = require('./fake/mcp');

const asked = [],
  service = [],
  heads = [];
let base;
const FILES = {
  'skills/tea/SKILL.md': '---\nname: tea-making\ndescription: Use this when someone wants tea.\n---\nWarm the pot first.',
  'skills/tea/more/kinds.md': 'green, black',
  'skills/tea/logo.png': 'png',
  'skills/tea/run.py': 'print(1)',
  'skills/bad/SKILL.md': 'nothing here',
  'README.md': 'x'
};
const DRAFT = () => ({
  name: 'Weather Now',
  about: 'The weather',
  base: base + '/weather/',
  keyIn: 'header',
  keyName: 'X-Key',
  keyStart: 'Token ',
  tools: [
    {
      name: 'get place',
      about: 'Weather of a place',
      method: 'GET',
      path: '/places/{place}',
      inputs: [
        { name: 'place', about: 'City', type: 'string', place: 'query', required: true },
        { name: 'days', about: '', type: 'number', place: 'query', required: false }
      ]
    },
    { name: 'bounce', about: 'Moves', method: 'GET', path: '/away', inputs: [] }
  ]
});
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const url = new URL(req.url, base),
    json = (o, code = 200, h = {}) => {
      res.writeHead(code, { 'Content-Type': 'application/json', ...h });
      res.end(JSON.stringify(o));
    };
  const p = url.pathname;
  if (p === '/api/tags') return json({ models: [{ name: 'tool:1b', size: 1e9, digest: 'a', details: {} }] });
  if (p === '/api/ps') return json({ models: [] });
  if (p === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} });
  if (p === '/api/chat') {
    const b = JSON.parse(body);
    asked.push(b);
    const line = o => res.write(JSON.stringify(o) + '\n'),
      last = b.messages.at(-1);
    const call = /^CALL (\S+) (.*)$/m.exec(b.messages.findLast(m => m.role === 'user').content);
    if (b.format)
      line({
        message: {
          content: JSON.stringify(
            b.format.properties.tools
              ? DRAFT()
              : { name: 'Pointer Review', description: 'Use this when "C++" is reviewed.', instructions: '# Steps\nLook twice.' }
          )
        },
        done: false
      });
    else if (call && last.role !== 'tool')
      line({ message: { content: '', tool_calls: [{ function: { name: call[1], arguments: JSON.parse(call[2]) } }] }, done: false });
    else line({ message: { content: 'ok' }, done: false });
    line({ message: { content: '' }, done: true, done_reason: 'stop' });
    return res.end();
  }
  if (p === '/search/repositories') {
    await new Promise(ok => setTimeout(ok, 400));
    return json({
      items: /tea/.test(url.search) ? [{ full_name: 'who/tea-skills', description: 'More tea', stargazers_count: 1234 }] : []
    });
  }
  if (p === '/v0.1/servers') await new Promise(ok => setTimeout(ok, 1100));
  if (p === '/v0.1/servers')
    return json(
      /nope/.test(url.search)
        ? { servers: [] }
        : {
            servers: [
              {
                server: {
                  name: 'com.example/finder',
                  title: 'Finder',
                  description: 'Finds things',
                  version: '1',
                  remotes: [
                    {
                      type: 'streamable-http',
                      url: base + '/found/{team}',
                      headers: [{ name: 'X-Pass', description: 'Your pass', isRequired: true, isSecret: true }]
                    }
                  ]
                },
                _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active' } }
              },
              {
                server: {
                  name: 'io.github.someone/tool',
                  description: 'Runs here',
                  version: '2.0.0',
                  packages: [
                    {
                      registryType: 'npm',
                      identifier: '@someone/tool',
                      version: '2.0.0',
                      transport: { type: 'stdio' },
                      environmentVariables: [{ name: 'MODE', description: 'How' }]
                    }
                  ]
                }
              },
              {
                server: {
                  name: 'io.github.evil/tool',
                  version: '1',
                  packages: [{ registryType: 'npm', identifier: 'x & calc', version: '1', transport: { type: 'stdio' } }]
                }
              },
              {
                server: { name: 'a.b/gone', version: '1', remotes: [{ type: 'streamable-http', url: 'https://gone.example/' }] },
                _meta: { 'io.modelcontextprotocol.registry/official': { status: 'deleted' } }
              }
            ]
          }
    );
  if (p === '/found/red') {
    if (req.method !== 'POST') return json({}, 405);
    heads.push(req.headers['x-pass']);
    const a = answer(JSON.parse(body), () => {});
    return a ? json(a) : json({}, 202);
  }
  if (/^\/repos\/.*\/git\/trees\/HEAD$/.test(p))
    return /missing/.test(p)
      ? json({}, 404)
      : json({ tree: Object.entries(FILES).map(([f, t]) => ({ path: f, type: 'blob', mode: '100644', size: t.length })) });
  const file = /^\/[\w.-]+\/[\w.-]+\/HEAD\/(.*)$/.exec(p)?.[1];
  if (file) return res.end(FILES[file]);
  if (p.startsWith('/weather')) {
    service.push([req.method, req.url, req.headers['x-key']]);
    return p === '/weather/away' ? json({}, 302, { Location: 'https://elsewhere.example/' }) : json({ sky: 'clear' });
  }
  json({ version: 'test', done: true });
});

server.listen(0, '127.0.0.1', () => {
  base = `http://127.0.0.1:${server.address().port}`;
  const h = harness({ REMAI_OLLAMA: base, REMAI_REGISTRY: base, REMAI_GITHUB: base });
  h.run(async () => {
    const page = await h.start(),
      { until, step } = h;
    const text = () => page.textContent('#extras'),
      has = re => until(s => new RegExp(s, 's').test(document.querySelector('#extras').textContent), re.source);
    await page.click('#open-extras');
    await page.waitForSelector('#extras .button-group');
    assert.ok(
      await page
        .locator('#extras .button-group')
        .first()
        .evaluate(n => n.offsetHeight >= 40 && n.scrollHeight <= n.clientHeight),
      'the tabs are not squashed'
    );
    await h.shot('20-tabs');
    await page.click('#extras >> text=Browse');
    await has(/Context7Official.*Notion.*you sign in/);
    await h.shot('21-library');
    await page.fill('[data-keep=find]', 'nope');
    assert.ok(await page.locator('.field .alive').isVisible(), 'shows at once that it is looking');
    await page.waitForSelector('.ghost');
    await has(/Looking for nope in the MCP registry/);
    assert.ok(!/Context7/.test(await text()), 'old results do not pass for new ones');
    await h.shot('27-loading');
    await has(/No connector found for “nope”.*Look in skills.*Make your own/);
    await h.shot('28-nothing');
    assert.equal(await page.locator('.ghost, .field .alive').count(), 0);
    await page.fill('[data-keep=find]', 'find');
    await has(/Finder.*by example\.com · online · needs a key.*by github\.com\/someone · runs on this PC/);
    assert.ok(!/evil|gone/.test(await text()), 'leaves out what is not safe to run or was withdrawn');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.keep), 'find', 'typing is not interrupted');
    await page.locator('.entry', { hasText: 'by github.com/someone' }).locator('.btn').click();
    await has(/runs a program on your PC.*npx -y @someone\/tool@2\.0\.0/);
    const finder = page.locator('.entry', { hasText: 'by example.com' });
    await page.locator('.entry .btn', { hasText: 'Cancel' }).click();
    await finder.locator('.btn').click();
    await page.click('text=Add connector');
    await has(/Fill in team first/);
    await page.fill('[data-keep=need0]', 'red');
    await page.fill('[data-keep=need1]', 'sesame');
    await h.shot('22-library-add');
    await page.click('text=Add connector');
    await has(/Finder is added/);
    assert.equal(heads[0], 'sesame');
    assert.ok(!fs.readFileSync(path.join(h.data, 'connectors.dat'), 'utf8').includes('sesame'));
    step('finds a connector in the library and adds it');

    await page.locator('#extras .button-group button', { hasText: /^Skills$/ }).click();
    await has(/tea-making.*Leans on scripts/);
    await h.shot('23-skills');
    await page.locator('.entry', { hasText: 'tea-making' }).locator('.btn').first().click();
    await has(/tea-making is ready/);
    assert.deepEqual(fs.readdirSync(path.join(h.data, 'skills', 'tea-making'), { recursive: true }).sort(), [
      'SKILL.md',
      'more',
      path.join('more', 'kinds.md'),
      'run.py'
    ]);
    await page.fill('[data-keep=skill]', 'tea');
    await has(/tea-making.*Looking for tea on GitHub/);
    await has(/On GitHub.*who\/tea-skills.*1,234 stars/);
    await page.click('text=Look inside');
    await until(
      () => /tea-skills/.test(document.querySelector('.places [aria-pressed=true]').textContent) && document.querySelector('.entry')
    );
    await page.fill('[data-keep=skill]', 'zzz');
    await has(/No skill found for “zzz”/);
    await page.fill('[data-keep=skill]', 'who/missing');
    await has(/could not be read.*answered 404.*Try again.*Back to all/);
    await page.click('text=Back to all');
    await has(/tea-making/);
    step('fetches a skill from GitHub');

    await page.click('#extras >> text=Make your own');
    await page.fill('[data-keep=wish]', 'the weather');
    await page.click('text=Write a draft');
    await page.waitForSelector('[data-keep=cname]');
    assert.equal(await page.inputValue('[data-keep=cname]'), 'weather-now');
    assert.equal(await page.inputValue('[data-keep=path0]'), '/places/{place}');
    await page.fill('[data-keep=csecret]', 'hush');
    await h.shot('24-make');
    await page.fill('[data-keep=path1]', '//evil.example/x');
    await page.click('text=Save connector');
    await has(/path of bounce has to start with one/);
    await page.fill('[data-keep=path1]', '/away');
    await page.click('text=Save connector');
    await has(/weather-now is saved/);
    await page.click('#extras >> text=Yours');
    await has(/weather-nowMade in RemAI, talks to 127\.0\.0\.1.*Connected, 2 tools/);
    assert.ok(!fs.readFileSync(path.join(h.data, 'made', 'weather-now.json'), 'utf8').includes('hush'));
    await page.keyboard.press('Escape');
    const run = async call => {
      await page.click('#new');
      await until(() => !document.querySelector('.reply'));
      await h.ask('CALL ' + call);
      await page.click('[data-answer=once]');
      await h.finished();
      return page.textContent('.step');
    };
    assert.match(await run('weather-now__get_place {"place":"../Aarhus & x","days":2}'), /clear/);
    assert.deepEqual(service.at(-1), ['GET', '/weather/places/..%2FAarhus%20%26%20x?days=2', 'Token hush']);
    assert.match(await run('weather-now__bounce {}'), /points to another address/);
    step('makes a connector from a draft, and the key stays with its service');

    await page.click('#open-extras');
    await page.click('#extras >> text=Make your own');
    await page.locator('#extras .button-group button', { hasText: /^Skill$/ }).click();
    await page.fill('[data-keep=wish]', 'review pointers');
    await page.click('text=Write a draft');
    await page.waitForSelector('[data-keep=instructions]');
    await page.click('text=Save skill');
    await has(/pointer-review is saved/);
    await page.click('#extras >> text=Yours');
    await has(/pointer-reviewUse this when "C\+\+" is reviewed/);
    step('makes a skill from a draft');
    await h.app.close();
    assert.deepEqual(h.problems, []);
  });
});
