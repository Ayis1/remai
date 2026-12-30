// How much of a model goes on the graphics card. Ollama leaves a wide margin, so
// a model that is a little too big runs slower than it has to. This tries more
// layers until the model gets slower again, and remembers the best for each size
// of memory. When something else holds more of the card later, it gives layers back.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { writeJson } = require('./files');

const FIRST = 90000; // ms for the first answer. A healthy one takes a few seconds
const MOST = 8,
  SAFE = 1,
  TIGHT = 350,
  ROOM = 150; // tries at the most, layers kept back when less than so many MiB are free, and MiB that may differ without a change
const MB = 1048576,
  CROWDED = 400,
  TAKES = 0.86; // MiB free at which the card counts as full, and the part of it that Ollama fills with a big model
const GAIN = 1.08; // less than this is not worth a setting of its own
const tenth = n => Math.round(n * 10) / 10;
const TEXT = `${Array.from({ length: 90 }, (_, i) => `Line ${i + 1}: the shop counts the stock, sends ${i % 7} orders and repairs the shelf in week ${i % 52}.`).join('\n')}\n\nWrite a function in JavaScript that reads such lines and adds up the orders for each week. Explain it afterwards in detail.`;

// MiB of the card in use now, and all there is. null without an NVIDIA card. Tests say how full it is (REMAI_CARD).
const card = () =>
  process.env.REMAI_CARD
    ? Promise.resolve((([used, all]) => ({ used, all }))(process.env.REMAI_CARD.split(',').map(Number)))
    : new Promise(ok =>
        execFile(
          'nvidia-smi',
          ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
          { windowsHide: true, timeout: 5000 },
          (e, out) => {
            const [used, all] = e ? [] : out.split('\n')[0].split(',').map(Number);
            ok(all > 0 ? { used, all } : null);
          }
        )
      );

// Which programs hold memory of the card now, the biggest first: [{ name, mb }]. Without Windows itself, Ollama and RemAI.
const hogs = () =>
  new Promise(ok =>
    execFile(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        "$m = @{}; (Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | ForEach-Object { if ($_.Path -match 'pid_(\\d+)_') { $m[$Matches[1]] += $_.CookedValue } }; $m.GetEnumerator() | Where-Object { $_.Value -gt 200MB } | ForEach-Object { $p = Get-Process -Id $_.Key -ErrorAction SilentlyContinue; if ($p) { '{0}|{1}|{2}' -f [int]($_.Value / 1MB), $p.ProcessName, $p.Description } }"
      ],
      { windowsHide: true, timeout: 15000 },
      (_e, out) => {
        const all = new Map();
        for (const l of String(out || '').split(/\r?\n/)) {
          const [mb, exe, about] = l.split('|');
          if (!exe || /^(dwm|csrss|explorer|ollama.*|llama-server|RemAI|electron)$/i.test(exe)) continue;
          const name = (about || '').trim() || exe;
          all.set(name, (all.get(name) || 0) + +mb);
        }
        ok([...all].map(([name, mb]) => ({ name, mb })).sort((a, b) => b.mb - a.mb));
      }
    )
  );
// How many layers go on the card while other programs hold `others` of its `all` MiB, or undefined when Ollama's own number is good.
// each: MiB a layer took when it was loaded before. Counted from the size of the file it can be too much, because parts of some models never go on the card.
// A result that was found while other programs held the card (crowded) stands next to the one of a free card, as `busy`.
function plan(b, about, others, all, context, each) {
  if (b && about && (b.crowded || b.busy)) {
    const free = plan(null, about, others, all, context, each) === undefined;
    if (!free) b = b.busy || b;
    else if (b.crowded && about.experts) return undefined;
  }
  if (b?.layers || (b && !b.fits && !about)) {
    const over = others - b.others,
      top = b.layers ?? b.usual;
    let n = top;
    const room = b.layers ? ROOM : Math.max(ROOM, (b.free ?? all * (1 - TAKES) - b.others) - 100); // Ollama's own number leaves some of the card free
    if (over > room) n -= Math.ceil((over - room) / b.each);
    else if (b.layers && over < -ROOM) n = Math.min(b.total ?? top, n + Math.floor((-over - ROOM) / b.each));
    return !b.layers && n >= b.usual ? undefined : Math.max(0, n);
  }
  if (!about?.bytes || !about.blocks) return undefined;
  const size = about.bytes / MB,
    need = size * 1.06 + 900 + context * 0.06; // the model, what it works with, and its memory of the chat
  if (others + Math.min(need, all * TAKES) <= all - 100) return undefined;
  return Math.max(0, Math.min(about.blocks, Math.floor((all - others - 1800) / (each || (size + context * 0.06) / about.blocks))));
}

// A model that does not fit as a whole reads much faster in bigger bites: 1,830 tokens a second instead of 1,160 with Qwen 4 on an RTX 4080.
// Some models guess the next words and then check them all at once. A wrong guess costs more when a part of the model is in
// normal memory, so two words are guessed there and not Ollama's four: 61 tokens a second instead of 45 with Qwen 4, 24 instead of 22 with Qwen 3.8.
const bites = (about, all, context) =>
  about?.bytes && all && (about.bytes / MB) * 1.06 + 900 + context * 0.06 > all * TAKES ? { num_batch: 1024, draft_num_predict: 2 } : {};

class Fit {
  constructor(root, { read = card, hogs: who = hogs } = {}) {
    this.file = path.join(root, 'fit.json');
    this.read = read;
    this.hogs = who;
  }
  all() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return { best: {}, now: null };
    }
  }
  save(patch) {
    const all = { ...this.all(), ...patch };
    writeJson(this.file, all);
    return all;
  }
  of(model) {
    return this.all().best[model] || null;
  }
  // Results from before the number of all layers was kept get it later.
  async complete(ollama) {
    for (const [model, sizes] of Object.entries(this.all().best)) {
      if (Object.values(sizes).every(r => r.total)) continue;
      const total = await ollama.blocks(model).catch(() => 0);
      if (!total) continue;
      const { best } = this.all();
      if (best[model]) {
        for (const r of Object.values(best[model])) r.total ||= total;
        this.save({ best });
      }
    }
  }
  forget(model) {
    const { best, from } = this.all();
    delete best[model];
    this.save({ best, now: null, from: { ...from, [model]: Date.now() } });
  }
  // When the setting of a model changed last. Speeds from before that say nothing about it any more.
  since(model) {
    const { best, from } = this.all();
    return from?.[model] ?? Math.max(0, ...Object.values(best[model] || {}).flatMap(r => [r.at || 0, r.busy?.at || 0]));
  }

  // The number of layers for a request, or undefined to leave it to Ollama.
  // loaded: what Ollama holds now, as { name, context, bytes }. about: { bytes, blocks } of the model, for one that was never tried.
  // On Windows Ollama does not see what other programs hold of the card. It then puts too much on it, Windows moves
  // memory back and forth all the time, and a word takes a minute. So RemAI looks at the card itself.
  // half: it may take half of the card at the most, and leaves some of what is free.
  async layers(model, context, loaded, about, half = false) {
    const { best, now, took } = this.all(),
      b = best[model]?.[context],
      c = await this.read(),
      one = loaded.find(m => m.name === model && m.context === context),
      held = now?.[model]?.context === context ? now[model] : null,
      here = !!one && (one.bytes > 0 || !!held); // it can be off the card, after a game
    if (!c) return here && held ? (held.layers ?? undefined) : b?.layers;
    // Where Ollama does not know the size, it is what came onto the card since the model was loaded, as it was at the first look.
    const mine = m => this.mine(m, c, now),
      others = this.others(c, loaded, now),
      was = held?.others ?? others;
    if (one?.bytes && held?.layers >= 5) {
      const each = Math.round(mine(one) / held.layers);
      if (Math.abs(each - (took?.[model] || 0)) > 5) this.save({ took: { ...took, [model]: each } });
    }
    // A model that is loaded keeps its number, because another one would load it again. Unless something else took the card since.
    if (here && !(c.all - c.used < CROWDED && others > was + 500)) {
      if (one?.odd && held && held.mine == null) this.save({ now: { ...now, [model]: { ...held, mine: Math.round(mine(one)) } } });
      return held?.layers ?? undefined;
    }
    const layers = this.count(b, about, others, c.all, context, took?.[model], half);
    this.save({
      now: {
        ...Object.fromEntries(Object.entries(now || {}).filter(([k]) => loaded.some(m => m.name === k))),
        [model]: { context, layers: layers ?? null, others: Math.round(others), ...(half ? { half } : {}) }
      }
    });
    return layers;
  }
  count(b, about, others, all, context, each, half) {
    if (!half) return plan(b, about, others, all, context, each);
    if (b?.half)
      return Math.max(
        0,
        b.half.layers - Math.ceil(Math.max(0, others - Math.max(b.half.others, all / 2 - 1500) - ROOM) / Math.max(60, b.half.each))
      );
    const taken = Math.max(others + 1500, all / 2);
    return plan(b, about, taken, all, context, each) ?? plan(null, about, taken, all, context, each);
  }
  // Whether it was loaded for another share of the card than it may have now.
  changed(model, half) {
    return !!this.all().now?.[model]?.half !== half;
  }
  // MiB of a model that would be on the card.
  takes(model, context, others, c, about, half) {
    const { best, took } = this.all(),
      n = this.count(best[model]?.[context], about, others, c.all, context, took?.[model], half);
    return n == null
      ? half
        ? about.bytes / MB
        : Math.max(0, Math.min(about.bytes / MB, c.all * TAKES - others))
      : (about.bytes / MB) * Math.min(1, n / about.blocks);
  }
  // Tokens a second in the last answer of a model, for each step of the speed.
  pace(model, step, rate) {
    const { pace = {} } = this.all();
    if (rate) this.save({ pace: { ...pace, [model]: { ...pace[model], [step]: Math.round(rate * 10) / 10 } } });
    return this.all().pace?.[model] || {};
  }
  // No model is on the card now, so what the last one took of it says nothing any more. The best split of each stays.
  off() {
    if (this.all().now) this.save({ now: null });
  }
  // MiB of the card that a loaded model takes, and what is left for all other programs.
  mine(m, c, now = this.all().now) {
    return m.odd
      ? (now?.[m.name]?.mine ?? Math.max((m.bytes || 0) / MB, now?.[m.name] ? c.used - now[m.name].others : 0))
      : (m.bytes || 0) / MB;
  }
  others(c, loaded, now = this.all().now) {
    return c.used - loaded.reduce((n, m) => n + this.mine(m, c, now), 0);
  }
  // What is in use once a model that was let go is really gone, which takes a moment.
  async settled() {
    let c = await this.read();
    for (let i = 0, same = 0; i < 16 && c && same < 2; i++) {
      await new Promise(ok => setTimeout(ok, 300));
      const n = await this.read();
      same = n && Math.abs(n.used - c.used) < 60 ? same + 1 : 0;
      c = n;
    }
    return c;
  }
  async bites(about, context) {
    return bites(about, (await this.read())?.all, context);
  }
  // Whether other programs hold so much of the card that a model runs slower, and which ones: { gb, names }, or null.
  async crowd(ollama) {
    const c = await this.read();
    if (!c) return null;
    const held = (await ollama.running(true).catch(() => [])).reduce((n, m) => n + (m.bytes || 0), 0) / MB,
      others = Math.min(c.used, Math.max(0, c.used - held));
    const list = others > 2000 || c.all - c.used < CROWDED ? await this.hogs() : [];
    const names = list.filter(h => h.mb > 700).map(h => h.name);
    return names.length ? { names: names.slice(0, 3), gb: Math.round(list.reduce((n, h) => n + h.mb, 0) / 102.4) / 10 } : null;
  }

  // Tries it out. It takes a few minutes, and nothing else may use the models meanwhile.
  // Returns { layers, usual, speed, was } or { fits: true } when all of it is on the card already.
  // say(what it does, how far it is from 0 to 1). How many tries it takes is only known at the end, so the share is a guess that gets better and never goes back.
  // near: what was found for another size of the memory, { layers, each, context }. It starts close to that, which saves most of the tries.
  async measure(ollama, model, context, { signal, say = () => {}, near } = {}) {
    await ollama.unload([model, ...(await ollama.running(true)).map(m => m.name)]);
    const total = await ollama.blocks(model),
      about = await ollama.size?.(model),
      c = await this.settled(),
      bite = bites(about, c?.all, context);
    const start = c && about ? plan(null, about, c.used, c.all, context, this.all().took?.[model]) : undefined;
    let tries = 0,
      expect = near ? 4 : 5,
      share = 0,
      doing = '';
    const far = part => {
      share = Math.max(share, Math.min(0.98, (tries - 1 + part) / Math.max(expect, tries + 0.5)));
      say(doing, share);
    };
    const once = (layers, limit) => {
      tries++;
      doing = tries === 1 ? 'Measuring how fast it is with the usual setting' : `Testing ${layers} of ${total} layers on the graphics card`;
      far(0);
      return this.once(ollama, model, context, { layers, limit, signal, about, options: bite, far });
    };
    try {
      let from = Date.now();
      const usual = await once(start, FIRST).catch(async e => {
          if (signal?.aborted || !/abort|timeout/i.test(`${e.name} ${e.message}`)) throw e;
          const w = await this.crowd(ollama);
          throw new Error(
            `It answered so slowly that it could not be measured.${w ? ` ${w.names.join(' and ')} ${w.names.length > 1 ? 'hold' : 'holds'} ${w.gb} GB of the graphics card.` : ''} Close what uses the graphics card and fit it again. What was found before stays.`
          );
        }),
        limit = Math.max(20000, Date.now() - from);
      if (usual.onCard >= 0.995) {
        this.put(model, context, { fits: true, total, at: Date.now() });
        return { fits: true, speed: usual.write, usual: total, total, each: usual.bytes / MB / total };
      }
      const guess = start ?? Math.max(1, Math.round(total * usual.onCard)),
        each = Math.max(60, usual.bytes / MB / Math.max(1, guess)),
        one = about?.bytes && about.blocks ? about.bytes / MB / about.blocks : each;
      // Straight to where the card should be full. From there up while it gets faster, and halfway back when it was too much.
      usual.at = guess;
      let best = usual,
        edge = total + 1,
        n = near
          ? near.layers - Math.ceil((Math.max(0, context - near.context) * 0.06) / one)
          : guess + Math.floor(((usual.free ?? 1000) - TIGHT) / one),
        step = 2;
      for (n = Math.max(guess + 1, Math.min(total, n)); n > best.at && n < edge && tries < MOST;) {
        let r = null;
        try {
          r = await once(n, limit);
        } catch (e) {
          if (signal?.aborted) throw e;
        }
        const more = r?.free != null ? Math.floor((r.free - TIGHT) / one) : 0,
          up = n + Math.max(step, more); // what is still free on the card says how many more there may be
        if (r && r.seconds < best.seconds) {
          best = { ...r, at: n };
          step *= 2;
          n = up < edge ? Math.min(total, up) : Math.floor((n + edge) / 2);
        } else if (r && more > 2 && up < edge && n < total)
          n = Math.min(total, up); // slower, but not because the card is full
        else {
          edge = n;
          step = 2;
          n = Math.floor((best.at + edge) / 2);
        }
        if (edge - best.at <= 2 && best !== usual) break;
      }
      const found = {
        ...(start != null ? { crowded: true } : {}),
        usual: guess,
        total,
        was: tenth(usual.write),
        others: usual.others,
        free: usual.free,
        each: Math.round(each),
        at: Date.now()
      };
      if (best === usual || usual.seconds / best.seconds < GAIN) {
        if (start != null) Object.assign(found, { layers: start, speed: tenth(usual.write) });
      } else
        Object.assign(found, {
          layers: Math.max(guess + 1, best.free != null && best.free < TIGHT ? best.at - SAFE : best.at),
          speed: tenth(best.write)
        }); // a card that is full to the edge has no room for what Windows does
      this.put(model, context, found);
      return found;
    } finally {
      await ollama.unload([model]).catch(() => {});
    }
  }
  // Loads it with so many layers and measures one answer. limit: ms after which a try is given up, because past the edge of the card everything takes many times longer
  async once(ollama, model, context, { layers, limit, signal, about, options = {}, far = () => {} }) {
    const o = { num_ctx: context, ...options, ...(layers == null ? {} : { num_gpu: layers }) },
      until = ms => AbortSignal.any([signal, ms && AbortSignal.timeout(ms)].filter(Boolean));
    await ollama.unload([model]);
    await new Promise(ok => setTimeout(ok, 300));
    const before = await this.settled();
    await ollama.time(model, 'Say yes.', { ...o, num_predict: 2 }, until(limit && limit * 2));
    far(0.5);
    const { write, read } = await ollama.time(model, `${layers ?? ''} ${Date.now()}\n${TEXT}`, { ...o, num_predict: 120 }, until(limit));
    far(1);
    const full = await this.read(),
      m = (await ollama.running(true)).find(x => x.name === model);
    if (!m) throw new Error('Ollama let go of the model while it was tried.');
    if (m.odd && full && before) {
      m.bytes = Math.max(m.bytes || 0, (full.used - before.used) * MB);
      m.onCard = Math.min(1, m.bytes / about.bytes);
    }
    // Typical work reads much more than it writes, so both count: the seconds for 4,000 tokens read and 500 written.
    return {
      layers,
      write,
      read,
      seconds: 4000 / read + 500 / write,
      onCard: m.onCard ?? 1,
      bytes: m.bytes || 0,
      others: before?.used ?? 0,
      free: full ? Math.max(0, full.all - full.used) : null
    };
  }
  // The other speeds, for the usual size of the memory. At Balanced it finds how many layers fill half of the card.
  // Off the card there is nothing to place, so it only measures. half: the options of Balanced.
  async rest(ollama, model, context, { signal, say = () => {}, half = {}, full } = {}) {
    if (full) this.pace(model, 'full', full);
    const about = await ollama.size(model),
      c = await this.settled();
    let share = 0;
    const tell = (t, s) => say(t, (share = Math.max(share, s)));
    if (about && c && !(this.of(model)?.[context]?.fits && about.bytes / MB < c.all / 2 - 1500)) {
      const others = c.used,
        most = Math.max(0, Math.min(c.all / 2, c.all - others - 1500));
      let n = this.count(this.of(model)?.[context], about, others, c.all, context, this.all().took?.[model], true) ?? about.blocks,
        r,
        each;
      for (let i = 0; i < 2; i++) {
        tell(`Balanced: testing ${n} of ${about.blocks} layers`, i * 0.25);
        r = await this.once(ollama, model, context, {
          layers: n,
          limit: FIRST * 2,
          signal,
          about,
          options: { ...bites(about, c.all, context), ...half }
        }).catch(e => {
          if (signal?.aborted) throw e;
          return null;
        });
        if (!r || !n) break;
        each = Math.max(60, r.bytes / MB / n);
        const better = Math.max(0, Math.min(about.blocks, n + Math.floor((most - r.bytes / MB) / each)));
        if (i || Math.abs(better - n) < 2) break;
        n = better;
      }
      if (r) {
        this.halve(model, context, { layers: n, each: Math.round(each || 0), others: Math.round(others), speed: tenth(r.write) });
        this.pace(model, 'shared', r.write);
      }
    } else if (full) this.pace(model, 'shared', full); // it is small enough to stay on the card as it is
    await ollama.unload([model]);
    for (const [i, [step, name, limit]] of [
      ['quiet', 'Low', 90000],
      ['whisper', 'Minimal', 120000]
    ].entries()) {
      tell(`${name}: measuring how fast it is`, 0.5 + i * 0.25);
      const r = await ollama.slowly(model, step, context, limit, signal);
      if (r) this.pace(model, step, r.write);
    }
  }
  halve(model, context, half) {
    const { best } = this.all();
    ((best[model] ||= {})[context] ||= {}).half = half;
    this.save({ best, now: null });
  }
  put(model, context, value) {
    const { best, from } = this.all(),
      was = best[model]?.[context],
      { busy, ...old } = was || {};
    const kept = !was
      ? value
      : value.crowded
        ? old.crowded
          ? value
          : { ...old, busy: value }
        : { ...value, ...(old.crowded ? { busy: old } : busy ? { busy } : {}) };
    (best[model] ||= {})[context] = kept;
    this.save({ best, now: null, from: { ...from, [model]: Date.now() } });
  }
}
module.exports = { Fit, card, plan };
