// How replies are run, against a stand-in for Ollama, without a window.
// Usage: node tests/engine.js
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const sent = [],
  HOW = {
    bool: { values: [false, true], default: true },
    levels: { values: [false, 'low', 'medium', 'xhigh'], default: 'medium' },
    always: { values: ['low', 'medium', 'high'], default: 'high' },
    old: undefined
  };
let gone = 0,
  tool = false,
  hang = false;
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  if (req.url === '/api/show')
    return res.end(
      JSON.stringify({ capabilities: b.model === 'plain' ? ['completion'] : ['completion', 'thinking', 'tools'], thinking: HOW[b.model] })
    );
  if (/tags|ps$/.test(req.url)) return res.end('{"models":[]}');
  sent.push(b);
  let closed = false;
  res.on('close', () => {
    closed = true;
    if (!res.writableFinished) gone++;
  });
  const out = (o, t) =>
    res.write(
      JSON.stringify({ message: { role: 'assistant', content: '', ...o }, logprobs: [{ token: t, logprob: 0 }], done: false }) + '\n'
    );
  if (hang) return;
  for (let i = 0; b.think && i < 20000 && !closed; i++) {
    out({ thinking: `t${i} ` }, `t${i} `);
    if (i % 50 === 0) await new Promise(r => setTimeout(r, 1));
  }
  if (tool && !b.think) {
    tool = false;
    res.write(
      JSON.stringify({ message: { content: '', tool_calls: [{ function: { name: 'look', arguments: {} } }] }, done: false }) + '\n'
    );
  } else out({ content: 'the answer' }, 'the answer');
  res.end(
    JSON.stringify({
      message: { content: '' },
      done: true,
      done_reason: 'stop',
      prompt_eval_count: 10,
      eval_count: 5,
      eval_duration: 1e6
    }) + '\n'
  );
});
server.listen(0, '127.0.0.1', async () => {
  process.env.REMAI_OLLAMA = `http://127.0.0.1:${server.address().port}`;
  const { Ollama } = require('../lib/ollama'),
    { Chats } = require('../lib/chats'),
    { Store } = require('../lib/store');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
    store = new Store(root),
    ollama = new Ollama();
  let finished;
  const offered = new Map([['look', { kind: 'skill', tool: { name: 'look' } }]]);
  const chats = new Chats(
    store,
    ollama,
    {
      prepare: async () => ({ system: 'rules', offered, specs: [{ function: { name: 'look' } }] }),
      judge: () => ({ ok: true }),
      perform: async () => 'seen'
    },
    e => {
      if (e.type === 'done') finished(e.reply);
    }
  );
  const say = o =>
    new Promise(ok => {
      finished = ok;
      chats.send({ text: 'Do it', model: 'bool', think: true, ...o });
    });

  const how = async m => Promise.all([false, true, 'low', 'high'].map(t => ollama.thinking(m, t)));
  assert.deepEqual(await how('bool'), [false, true, true, true]);
  assert.deepEqual(await how('levels'), [false, 'medium', 'low', 'xhigh']);
  assert.deepEqual(await how('always'), ['low', 'high', 'low', 'high']);
  assert.deepEqual(await how('old'), [false, true, true, true]);
  assert.deepEqual(await how('plain'), [undefined, undefined, undefined, undefined]);
  console.log('ok - asks each model to think in the way it knows');

  const { tuning, clean } = require('../lib/tuning'),
    set = { tuning: { m: clean({ temperature: '0,3', think: 'high', extra: ' Be brief. ' }) } };
  assert.deepEqual(tuning(set, 'm', { kind: 'code', think: true }), { think: 'high', options: { temperature: 0.3 }, extra: 'Be brief.' });
  assert.equal(tuning(set, 'm', { think: 'low' }).think, 'low');
  assert.equal(tuning(set, 'm', { think: false }).think, false);
  assert.deepEqual(tuning({}, 'qwen3.8:27b', { kind: 'code', think: false }).options, { temperature: 0.7, top_p: 0.8 });
  assert.deepEqual(tuning({}, 'qwen3.8:27b', { kind: 'code', think: true }).options, {});
  assert.deepEqual(tuning({}, 'gemma4', { kind: 'general' }).options, {});
  assert.throws(() => clean({ temperature: 5 }), /0 to 2/);
  assert.deepEqual(clean({ temperature: '', think: 'x', extra: ' ' }), {});
  store.settings({ tuning: { bool: clean({ temperature: 0.2, extra: 'Be brief.' }) } });
  await say({ limit: 300 });
  assert.equal(sent[0].options.temperature, 0.2);
  assert.equal(sent[0].options.num_ctx, 16384);
  assert.equal(sent[0].messages[0].content, 'rules\n\nBe brief.');
  assert.equal(sent[1].options.temperature, 0.2);
  store.settings({ tuning: {} });
  sent.length = 0;
  gone = 0;
  // A model can keep more in mind, jobs leave out the odds, and their model goes sooner.
  assert.throws(() => clean({ temperature: 9 }));
  assert.deepEqual(clean({ context: '32768' }), { context: 32768 });
  assert.deepEqual(clean({ context: 5 }), {});
  store.settings({ tuning: { bool: clean({ context: 32768 }) } });
  await say({});
  assert.equal(sent.at(-1).options.num_ctx, 32768);
  assert.ok(sent.at(-1).logprobs && !sent.at(-1).keep_alive);
  assert.equal(sent.at(-1).top_logprobs, undefined, 'the odds of other tokens cost speed');
  chats.watched = () => true;
  await say({});
  assert.equal(sent.at(-1).top_logprobs, 5, 'they come while somebody looks');
  chats.watched = undefined;
  Object.assign(chats, { odds: false, stays: '60s', context: 8192 });
  await say({});
  assert.deepEqual(
    [sent.at(-1).options.num_ctx, sent.at(-1).logprobs, sent.at(-1).top_logprobs, sent.at(-1).keep_alive],
    [8192, undefined, undefined, '60s']
  );
  Object.assign(chats, { odds: true, stays: undefined, context: null });
  store.settings({ tuning: {} });
  sent.length = 0;
  gone = 0;
  {
    // The card is given back when a game needs it, and only then.
    const { Idle } = require('../lib/idle');
    let card = { load: 90, used: 0.95 },
      busy = false;
    const gone = [],
      i = new Idle({
        ollama: { running: async () => [{ name: 'mine' }, { name: 'other' }], unload: async l => gone.push(...l) },
        working: async () => busy,
        mine: () => ['mine'],
        read: async () => card
      });
    await i.look();
    assert.equal(gone.length, 0);
    busy = true;
    await i.look();
    busy = false;
    await i.look();
    assert.equal(gone.length, 0, 'work in between starts the count again');
    await i.look();
    assert.deepEqual(gone, ['mine']);
    for (card of [null, { load: 5, used: 1 }, { load: 99, used: 0.3 }]) {
      await i.look();
      await i.look();
      await i.look();
    }
    assert.equal(gone.length, 1);
  }
  console.log('ok - each model has its own settings, and code its own default');

  let r = await say({ limit: 300 });
  assert.equal(r.content, 'the answer');
  assert.ok(r.enough && !r.error && !r.stopped);
  assert.equal(sent.length, 2);
  assert.equal(gone, 1, 'the endless request was closed');
  assert.equal(sent[1].think, false);
  assert.match(sent[1].messages.at(-1).content, /t298 .*<\/thoughts>\nGive the complete final answer/s);
  assert.equal(sent[1].messages.at(-2).content, 'Do it');
  assert.equal(r.stats.thinking, 300);
  assert.equal(r.stats.tokens, 305);
  assert.equal(r.stats.promptTokens, 10);
  sent.length = 0;
  r = await say({});
  assert.ok(r.enough);
  assert.ok(r.stats.thinking > 11000 && r.stats.thinking < 12289, 'a quarter of the memory is left');
  sent.length = 0;
  r = await say({ text: 'x'.repeat(36000) });
  assert.ok(r.stats.thinking < 400 || r.stats.thinking === 1024, `little room: ${r.stats.thinking}`);
  console.log('ok - thinking stops in time, and the answer builds on it');
  sent.length = 0;
  tool = true;
  r = await say({ limit: 100 });
  assert.equal(r.content, 'the answer');
  assert.deepEqual(
    r.parts.map(p => p.kind),
    ['thinking', 'tool', 'thinking', 'text']
  );
  assert.equal(sent[2].messages.at(-1).content, 'seen');
  assert.equal(sent[2].messages.filter(m => /long enough/.test(m.content)).length, 1);
  console.log('ok - it can still use tools after that');

  sent.length = 0;
  hang = true;
  chats.stall = 300;
  const heard = [],
    tell = chats.emit;
  chats.emit = e => {
    heard.push(e);
    tell(e);
  };
  ollama.fit = { crowd: async () => ({ names: ['Unreal Editor'], gb: 8.2 }), layers: async () => null, bites: async () => ({}) };
  r = await say({ think: false });
  hang = false;
  ollama.fit = undefined;
  chats.emit = tell;
  assert.deepEqual(heard.find(e => e.type === 'crowd')?.crowd, { names: ['Unreal Editor'], gb: 8.2 }, 'the user hears what holds the card');
  assert.match(r.error, /^bool got stuck: it said nothing/);
  r = await say({ think: false });
  assert.equal(r.content, 'the answer');
  chats.stall = 0;
  assert.ok(
    sent.some(b => b.keep_alive === 0),
    'it is let go'
  );
  console.log('ok - a chat notices a model that is stuck');

  const { Line } = require('../lib/line'),
    a = new Line(root),
    b = new Line(root),
    order = [],
    nap = ms => new Promise(r => setTimeout(r, ms));
  const end = await a.take({ at: 5 });
  assert.ok(await b.busy());
  const go = (l, name, o) =>
    l.take(o).then(async e => {
      order.push(name);
      await nap(20);
      await e();
    });
  const all = [go(b, 'late', { at: 9 }), go(a, 'early', { at: 7 }), go(b, 'chat', { rank: 0, at: 20 })];
  const ctrl = new AbortController(),
    given = b.take({ at: 1, signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(given);
  await nap(400);
  assert.deepEqual(order, []);
  await end();
  await Promise.all(all);
  assert.deepEqual(order, ['chat', 'early', 'late']);
  {
    // the end of a job is noticed, also when Windows does not tell of it
    const eye = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
      other = new Store(eye.root),
      heard = [];
    eye.watch(
      () => false,
      c => heard.push(c.job.state)
    );
    const c = Object.assign(other.create('a job'), { beat: Date.now(), job: { state: 'running' } });
    other.save(c);
    for (let i = 0; i < 40 && !heard.length; i++) await nap(100);
    assert.deepEqual(heard.slice(-1), ['running']);
    await nap(300);
    eye.watcher.close();
    delete c.beat;
    c.job.state = 'done';
    other.save(c);
    for (let i = 0; i < 40 && heard.at(-1) !== 'done'; i++) await nap(100);
    assert.equal(heard.at(-1), 'done');
    fs.rmSync(eye.root, { recursive: true, force: true });
  }
  const one = await a.together(),
    two = await a.together();
  assert.ok(!(await a.busy()) && (await b.busy()));
  one();
  one();
  assert.ok(await b.busy());
  two();
  await nap(50);
  assert.ok(!(await b.busy()));
  assert.deepEqual(fs.readdirSync(a.dir), []);
  console.log('ok - one turn at a time, chats before jobs, and then who asked first\nall passed');
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(0);
});
