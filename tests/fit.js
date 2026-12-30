// Finding how much of a model goes on the graphics card, and giving way when
// something else holds more of it. Ollama and the card are stand-ins.
// Usage: node tests/fit.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { Fit } = require('../lib/fit');
const { Room } = require('../lib/room');

(async () => {
  {
    // Half of the card at the most, less when others hold more of it, and none when it is full. A change of the share is noticed.
    const f = new Fit(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')), { read: async () => ({ used: 500, all: 16376 }) }),
      big = { bytes: 17.7e9, blocks: 65 },
      takes = others => f.takes('big', 16384, others, { all: 16376 }, big, true);
    assert.ok(takes(500) > 4000 && takes(500) < 8188, `${takes(500)}`);
    assert.ok(takes(9000) < takes(500) && takes(9000) > 0);
    assert.equal(takes(15000), 0);
    assert.equal(f.takes('small', 16384, 500, { all: 16376 }, { bytes: 3e9, blocks: 30 }, true), 3e9 / 1048576);
    const half = await f.layers('big', 16384, [], big, true);
    assert.ok(half > 0 && half < 40, `${half}`);
    f.pace('big', 'full', 31.26);
    f.pace('big', 'quiet', 4);
    assert.deepEqual(f.pace('big'), { full: 31.3, quiet: 4 });
    assert.ok(f.changed('big', false) && !f.changed('big', true));
  }
  {
    // A big model that finds no memory beside the card is read from its file instead, once, and from then on.
    const { Ollama } = require('../lib/ollama'),
      o = new Ollama(),
      tried = [];
    let why = 'ggml_backend_cpu_buffer_type_alloc_buffer: failed to allocate buffer';
    o.answer = async function* (b) {
      tried.push(!!b.options.use_mmap);
      if (!b.options.use_mmap) throw new Error(why);
      yield 'word';
    };
    const go = async () => {
      const l = [];
      for await (const x of o.chat({ model: 'big', options: {} })) l.push(x);
      return l;
    };
    assert.deepEqual(await go(), ['word']);
    assert.deepEqual(tried, [false, true]);
    assert.ok(o.mapped.has('big'));
    why = 'something else';
    await assert.rejects(go(), /something else/);
    assert.equal(tried.length, 3);
  }
  {
    // Off the card at the slow speeds, always and at once, with patience for a slow disk; on it again at Max.
    let full = false,
      mode;
    const room = new Room({ settings: () => ({ fullSpeed: full, mode }), still: true });
    assert.equal(room.low, true);
    assert.deepEqual([room.options().num_gpu, room.options().use_mmap], [0, true]);
    assert.equal(room.patience(90000), 3600000);
    assert.equal(room.patience(0), 0);
    full = true;
    room.doing = 'quiet';
    assert.equal(room.patience(90000), 3600000, 'an answer keeps the patience it began with');
    room.doing = null;
    full = false;
    mode = 'shared';
    assert.deepEqual([room.patience(120000, true), room.patience(120000)], [1200000, 120000], 'loading beside half of a card takes long');
    assert.equal(await room.reading(), null);
    mode = 'whisper';
    const { num_thread } = room.options();
    mode = 'quiet';
    assert.ok(num_thread < room.options().num_thread);
    mode = 'nonsense';
    assert.equal(room.now, 'quiet');
    mode = 'shared';
    assert.deepEqual([room.low, room.half], [false, true]);
    full = true;
    assert.deepEqual([room.low, room.half], [false, false]);
    assert.equal(room.patience(90000), 90000);
    assert.equal(await room.up('nothing.exe', 'x'), null);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
    MB = 1048576;
  let others = 1600,
    tried = [],
    last = null,
    down = 0;
  // 66 layers of 250 MB. Ollama picks 48. It gets quicker up to 57 and then much slower.
  const speed = n => (n <= 57 ? { write: 10 + (n - 40), read: 1000 } : { write: 15, read: 60 });
  const ollama = {
    blocks: async () => 66,
    unload: async () => {
      down++;
    },
    time: async (_m, _t, o) => {
      last = o.num_gpu ?? 48;
      if (last > 62) throw new Error('out of memory');
      tried.push(last);
      return speed(last);
    },
    running: async () => [{ name: 'big', context: 16384, bytes: last * 250 * MB, onCard: last / 66 }]
  };
  let on = false;
  const fit = new Fit(dir, { read: async () => ({ used: others + (on ? last * 240 : 0), all: 16376 }) });
  {
    const { time, unload } = ollama;
    ollama.time = async (...a) => {
      const r = await time(...a);
      on = true;
      return r;
    };
    ollama.unload = async () => {
      on = false;
      return unload();
    };
  }
  const real = global.setTimeout;
  global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
  const told = [];
  const r = await fit.measure(ollama, 'big', 16384, { say: (t, share) => told.push([t, share]) });
  global.setTimeout = real;
  assert.match(told[0][0], /usual setting/);
  assert.ok(
    told.every(([, s], i) => s >= (told[i - 1]?.[1] ?? 0) && s < 1),
    'the bar never goes back'
  );
  assert.ok(told.at(-1)[1] > 0.9, `it is nearly full at the end: ${told.at(-1)}`);
  assert.equal(r.usual, 48);
  assert.equal(r.total, 66);
  {
    const { best } = fit.all();
    delete best.big[16384].total;
    fit.save({ best });
    await fit.complete(ollama);
    assert.equal(fit.of('big')[16384].total, 66, 'older results get it later');
  }
  assert.ok(r.layers >= 54 && r.layers <= 57, `${r.layers}`);
  assert.ok(r.speed > r.was);
  assert.ok(Math.max(...tried) < 62, 'it stops when it gets slower');
  assert.ok(down > 3);
  assert.ok(new Set(tried).size <= 5, `it needs few tries: ${[...new Set(tried)]}`);
  assert.equal(await fit.layers('big', 16384, []), r.layers);
  assert.equal(await fit.layers('big', 32768, []), undefined, 'only for the size it was tried with');
  assert.equal(await fit.layers('other', 16384, []), undefined);
  await fit.layers('big', 16384, []);
  others += 700;
  const loaded = [{ name: 'big', context: 16384, bytes: 0 }];
  assert.equal(await fit.layers('big', 16384, loaded), r.layers, 'a loaded model is left alone');
  const less = await fit.layers('big', 16384, []);
  assert.ok(less < r.layers && less > 48, 'it gives layers back');
  others += 4000;
  {
    const few = await fit.layers('big', 16384, []);
    assert.ok(few > 30 && few < 48, `and goes below what Ollama picks, which does not see other programs: ${few}`);
    assert.equal(await fit.layers('big', 16384, loaded), few, 'and stays there while it is loaded');
  }
  {
    // Another program takes the card while a model is loaded: it is loaded again with less. A second model does not lose the number of the first.
    others = 1600;
    const n = await fit.layers('big', 16384, []),
      at = [
        { name: 'big', context: 16384, bytes: 14000 * MB },
        { name: 'tiny', context: 4096, bytes: 100 * MB }
      ];
    others = 1600 + 14100;
    await fit.layers('tiny', 4096, at.slice(0, 1));
    assert.equal(await fit.layers('big', 16384, at), n);
    others += 550;
    const now = await fit.layers('big', 16384, at);
    assert.ok(now < n, `${now}`);
    others = 6300;
  }
  {
    // Models that were never tried: left to Ollama when there is room, and counted out when there is not.
    const small = { bytes: 8e9, blocks: 49 },
      large = { bytes: 19 * 1024 ** 3, blocks: 53 };
    others = 900;
    assert.equal(await fit.layers('new', 16384, [], small), undefined);
    assert.equal(await fit.layers('new', 16384, [], large), undefined);
    others = 5000;
    assert.equal(await fit.layers('new', 16384, [], small), undefined);
    const n = await fit.layers('new', 16384, [], large);
    assert.ok(n > 15 && n < 30, `${n}`);
    await fit.layers('new', 16384, [{ name: 'new', context: 16384, bytes: n * 250 * MB }], large);
    others = 5000;
    assert.ok((await fit.layers('new', 16384, [], large)) > n, 'what a layer really took counts the next time');
    others = 16300;
    assert.equal(await fit.layers('new', 16384, [], large), 0);
    assert.deepEqual([await fit.bites(large, 16384), await fit.bites(small, 16384)], [{ num_batch: 1024, draft_num_predict: 2 }, {}]);
    fit.hogs = async () => [
      { name: 'Editor', mb: 5000 },
      { name: 'Chat', mb: 300 }
    ];
    others = 6000;
    assert.deepEqual(await fit.crowd({ running: async () => [] }), { names: ['Editor'], gb: 5.2 });
    others = 900;
    assert.equal(await fit.crowd({ running: async () => [] }), null);
  }
  {
    // A fitting starts the speed in the lists anew: the last ten answers since then count, in chats and in jobs.
    const { Store } = require('../lib/store'),
      store = new Store(path.join(dir, 'store')),
      from = fit.since('big'),
      say = (model, at, tokens, sec, job) => {
        const c = store.create('x');
        if (job) c.job = {};
        c.messages.push({ role: 'user', content: 'x', at }, { role: 'assistant', model, at, stats: { tokens, writeMs: sec * 1000 } });
      };
    assert.ok(from > 0);
    assert.equal(fit.since('other'), 0);
    say('big', from - 5, 100, 100);
    assert.equal(store.pace(m => fit.since(m)).big, null, 'what was before says nothing');
    say('big', from + 5, 100, 5);
    say('big', from + 6, 300, 5, true);
    say('other', 5, 50, 5);
    assert.deepEqual(
      store.pace(m => fit.since(m)),
      { big: 40, other: 10 }
    );
    for (let i = 0; i < 10; i++) say('other', 100 + i, 90, 3);
    assert.equal(store.pace().other, 30, 'only the last ten');
    const other = new Fit(path.join(dir, 'store'), { read: async () => null });
    other.put('new', 16384, { usual: 1 });
    assert.ok(other.since('new') > 0);
    other.forget('new');
    assert.ok(other.since('new') > 0);
  }
  others = 1600 + 9000;
  assert.equal(
    await fit.layers('big', 16384, [{ name: 'x', context: 1, bytes: 9000 * MB }]),
    r.layers,
    'a model that makes room does not count'
  );
  global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
  assert.deepEqual(
    await fit.measure({ ...ollama, running: async () => [{ name: 'small', bytes: 1, onCard: 1 }] }, 'small', 16384).then(r => r.fits),
    true
  );
  const stop = new AbortController();
  await assert.rejects(
    fit.measure(
      {
        ...ollama,
        time: async (...a) => {
          if (a[2].num_gpu) {
            stop.abort();
            throw new Error('aborted');
          }
          return ollama.time(...a);
        },
        running: async () => [{ name: 'cut', bytes: 1000, onCard: 0.7 }]
      },
      'cut',
      16384,
      { signal: stop.signal }
    )
  );
  assert.equal(fit.of('cut'), null);
  global.setTimeout = real;
  {
    // On a card that others hold, it starts from what fits and not from what Ollama picks.
    others = 6000;
    tried = [];
    global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
    const f = await fit.measure(
      {
        ...ollama,
        blocks: async () => 53,
        size: async () => ({ bytes: 19 * 1024 ** 3, blocks: 53 }),
        time: async (_m, _t, o) => {
          tried.push(o.num_gpu);
          last = o.num_gpu;
          assert.equal(o.num_batch, 1024);
          return speed(48 + (o.num_gpu > 22 ? 12 : 0));
        },
        running: async () => [{ name: 'crowded', bytes: 1000, onCard: 0.4 }]
      },
      'crowded',
      16384
    );
    global.setTimeout = real;
    assert.ok(tried[0] > 10 && tried[0] < 25, `${tried}`);
    assert.equal(f.layers, tried[0]);
    others = 1600;
  }
  {
    // What was found on a crowded card stands beside the result of a free one, and each is used at its time.
    const mix = { bytes: 36 * 1024 ** 3, blocks: 42, experts: true },
      free = { usual: 15, total: 42, was: 57, others: 800, each: 828 },
      busy = { crowded: true, usual: 12, layers: 18, total: 42, others: 3400, each: 540 };
    fit.put('mix', 16384, busy);
    others = 800;
    assert.equal(await fit.layers('mix', 16384, [], mix), undefined, 'Ollama places it better when the card is free');
    others = 3400;
    assert.equal(await fit.layers('mix', 16384, [], mix), 18);
    fit.put('mix', 16384, free);
    fit.put('mix', 16384, { ...busy, layers: 19 });
    assert.deepEqual(fit.of('mix')[16384], { ...free, busy: { ...busy, layers: 19 } });
    assert.equal(await fit.layers('mix', 16384, [], mix), 19);
    others = 800;
    assert.equal(await fit.layers('mix', 16384, [], mix), undefined);
    // Ollama knows only a part of the size. The card itself says how much came onto it.
    let on = false;
    fit.read = async () => ({ used: 800 + (on ? 12000 : 0), all: 16376 });
    global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
    const f = await fit.measure(
      {
        ...ollama,
        blocks: async () => 53,
        size: async () => ({ bytes: 18000 * MB, blocks: 53 }),
        unload: async () => {
          on = false;
        },
        time: async (...a) => {
          on = true;
          return ollama.time(...a);
        },
        running: async () => (on ? [{ name: 'part', bytes: 2700 * MB, onCard: null, odd: true }] : [])
      },
      'part',
      16384
    );
    global.setTimeout = real;
    assert.ok(!f.fits && f.usual === 35, JSON.stringify(f));
    others = 800;
    fit.read = async () => ({ used: others, all: 16376 });
    const about = { bytes: 18000 * MB, blocks: 53 },
      n = await fit.layers('part', 16384, [], about),
      at = [{ name: 'part', context: 16384, bytes: 2700 * MB, odd: true }];
    others = 800 + 15000;
    assert.equal(await fit.layers('part', 16384, at, about), n);
    others += 300;
    assert.equal(await fit.layers('part', 16384, at, about), n, 'a full card alone is no reason to load it again');
    others += 250;
    assert.ok((await fit.layers('part', 16384, at, about)) < n, 'another program that takes more is');
  }
  {
    const was = fit.of('big');
    global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
    await assert.rejects(
      fit.measure(
        {
          ...ollama,
          time: async () => {
            throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
          }
        },
        'big',
        16384
      ),
      /answered so slowly[^]*stays/
    );
    global.setTimeout = real;
    assert.deepEqual(fit.of('big'), was, 'a try that fails takes nothing away');
  }
  {
    // Beside a game a fitted model goes off the card. Its split is kept, the game is still seen, and afterwards it gets its layers again.
    fit.put('tight', 16384, { usual: 40, total: 66, layers: 55, was: 8, others: 1600, free: 900, each: 250, at: Date.now() });
    fit.save({ now: { tight: { context: 16384, layers: 55, others: 1600, mine: 13750 } } });
    const at = [{ name: 'tight', context: 16384, bytes: 0, odd: true }],
      c = { used: 9000, all: 16376 };
    assert.ok(fit.others(c, at) < 0, 'what it took before hides the game');
    fit.off();
    assert.equal(fit.others(c, at), 9000);
    assert.equal(fit.of('tight')[16384].layers, 55);
    fit.read = async () => ({ used: 1600, all: 16376 });
    assert.equal(await fit.layers('tight', 16384, at), 55);
    fit.forget('tight');
  }
  {
    // One fitting measures the other speeds too: half of the card for Balanced, corrected once by what the layers really took, and the two without it.
    let n = 0;
    const steps = [],
      seen = [];
    others = 1000;
    fit.read = async () => ({ used: 1000 + n * 300, all: 16376 });
    global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
    const model = {
      blocks: async () => 60,
      size: async () => ({ bytes: 60 * 200 * MB, blocks: 60 }),
      unload: async () => {
        n = 0;
      },
      time: async (_m, _t, o) => {
        n = o.num_gpu;
        seen.push(o);
        return { write: 5 + n / 10, read: 200 };
      },
      running: async () => (n ? [{ name: 'every', context: 16384, bytes: n * 300 * MB, onCard: n / 60 }] : []),
      slowly: async (_m, step) => {
        steps.push(step);
        return step === 'quiet' ? { write: 3.21 } : null;
      }
    };
    await fit.rest(model, 'every', 16384, { half: { num_thread: 3, use_mmap: true }, full: 30 });
    global.setTimeout = real;
    const half = fit.of('every')[16384].half;
    assert.ok(half.layers * 300 <= 8188 && half.layers * 300 > 6500, JSON.stringify(half));
    assert.ok(seen.length <= 4 && seen[0].use_mmap && seen[0].num_thread === 3);
    assert.deepEqual(steps, ['quiet', 'whisper']);
    assert.deepEqual(fit.pace('every'), { full: 30, shared: half.speed, quiet: 3.2 });
    n = 0;
    assert.equal(await fit.layers('every', 16384, [], await model.size(), true), half.layers);
    fit.read = async () => ({ used: 9000, all: 16376 });
    fit.off();
    assert.ok((await fit.layers('every', 16384, [], await model.size(), true)) < half.layers, 'and gives way there too');
  }
  fit.forget('big');
  assert.equal(fit.of('big'), null);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('ok - finds the best split, and gives way');
  console.log('all passed');
  process.exit(0);
})().catch(e => {
  console.error('FAILED', e);
  process.exit(1);
});
