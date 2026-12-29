// How much of a model goes on the graphics card. Ollama leaves a wide margin, so
// a model that is a little too big runs slower than it has to. This tries more
// layers until the model gets slower again, and remembers the best for each size
// of memory. When something else holds more of the card later, it gives layers back.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { writeJson } = require('./files');

const STEP = 3, SAFE = 1, ROOM = 150; // layers a try, layers kept back, and MiB that may differ without a change
const GAIN = 1.08; // less than this is not worth a setting of its own
const TEXT = `${Array.from({ length: 90 }, (_, i) => `Line ${i + 1}: the shop counts the stock, sends ${i % 7} orders and repairs the shelf in week ${i % 52}.`).join('\n')}\n\nWrite a function in JavaScript that reads such lines and adds up the orders for each week. Explain it afterwards in detail.`;

// MiB of the card in use now, and all there is. null without an NVIDIA card.
const card = () => new Promise(ok => execFile('nvidia-smi', ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (e, out) => { const [used, all] = e ? [] : out.split('\n')[0].split(',').map(Number); ok(all > 0 ? { used, all } : null); }));

class Fit {
  constructor(root, { read = card } = {}) { this.file = path.join(root, 'fit.json'); this.read = read; }
  all() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return { best: {}, now: null }; } }
  save(patch) { const all = { ...this.all(), ...patch }; writeJson(this.file, all); return all; }
  of(model) { return this.all().best[model] || null; }
  // Results from before the number of all layers was kept get it later.
  async complete(ollama) {
    for (const [model, sizes] of Object.entries(this.all().best)) {
      if (Object.values(sizes).every(r => r.total)) continue; const total = await ollama.blocks(model).catch(() => 0); if (!total) continue;
      const { best } = this.all(); if (best[model]) { for (const r of Object.values(best[model])) r.total ||= total; this.save({ best }); }
    }
  }
  forget(model) { const { best } = this.all(); delete best[model]; this.save({ best, now: null }); }

  // The number of layers for a request, or undefined to leave it to Ollama.
  // loaded: what Ollama holds now, as { name, context, bytes }.
  async layers(model, context, loaded) {
    const { best, now } = this.all(), b = best[model]?.[context]; if (!b?.layers) return undefined;
    // A model that is loaded keeps its number, because another one would load it again.
    if (now?.model === model && now.context === context && loaded.some(m => m.name === model && m.context === context)) return now.layers ?? undefined;
    const c = await this.read(); let layers = b.layers;
    if (c) { const others = c.used - loaded.reduce((n, m) => n + (m.bytes || 0), 0) / 1048576, more = others - b.others; if (more > ROOM) layers -= Math.ceil((more - ROOM) / b.each); }
    if (layers <= b.usual) layers = undefined; // Ollama looks at what is free by itself
    this.save({ now: { model, context, layers: layers ?? null } }); return layers;
  }

  // Tries it out. It takes a few minutes, and nothing else may use the models meanwhile.
  // Returns { layers, usual, speed, was } or { fits: true } when all of it is on the card already.
  // say(what it does, how far it is from 0 to 1). How many tries it takes is only known at the end, so the share is a guess that gets better and never goes back.
  async measure(ollama, model, context, { signal, say = () => {} } = {}) {
    const total = await ollama.blocks(model); let tries = 0, expect = 8, share = 0, doing = '', last = false;
    const far = part => { share = Math.max(share, Math.min(0.98, (tries - 1 + part) / Math.max(expect, last ? tries : tries + 1))); say(doing, share); };
    // limit: seconds after which a try is given up, because past the edge of the card everything takes many times longer
    const once = async (layers, limit) => {
      tries++; doing = layers == null ? 'Measuring how fast it is with the setting Ollama picks' : `Testing ${layers} of ${total} layers on the graphics card`; far(0);
      await ollama.unload([model]); await new Promise(ok => setTimeout(ok, 1500)); const before = await this.read();
      await ollama.time(model, 'Say yes.', { num_ctx: context, num_predict: 5, ...(layers == null ? {} : { num_gpu: layers }) }, signal); far(0.35); // loads it
      let write = 0, read = 0; for (let i = 0; i < 2; i++) { const r = await ollama.time(model, `${i}${layers ?? ''} ${Date.now()}\n${TEXT}`, { num_ctx: context, ...(layers == null ? {} : { num_gpu: layers }) }, AbortSignal.any([signal, limit && AbortSignal.timeout(limit)].filter(Boolean))); write = Math.max(write, r.write); read = Math.max(read, r.read); far(0.65 + i * 0.35); }
      const full = await this.read();
      const m = (await ollama.running()).find(x => x.name === model); if (!m) throw new Error("Ollama let go of the model while it was tried.");
      // Typical work reads much more than it writes, so both count: the seconds for 4,000 tokens read and 500 written.
      return { layers, write, read, seconds: 4000 / read + 500 / write, onCard: m.onCard ?? 1, bytes: m.bytes || 0, others: before?.used ?? 0, free: full ? Math.max(0, full.all - full.used) : null };
    };
    try {
      let from = Date.now(); const usual = await once(null), limit = Math.max(20000, Date.now() - from); if (usual.onCard >= 0.995) { this.put(model, context, { fits: true, total, at: Date.now() }); return { fits: true, speed: usual.write }; }
      const guess = Math.max(1, Math.round(total * usual.onCard)), each = Math.max(60, usual.bytes / 1048576 / guess); let best = null, worse = 0;
      // Until the card is full, two that are slower, and one more to make sure
      expect = 2 + Math.min(Math.ceil((total - guess) / STEP), usual.free == null ? Infinity : Math.ceil(usual.free / each / STEP) + 2);
      for (let n = guess + 1; n <= total && worse < 2; n += STEP) { let r; try { r = await once(n, limit); } catch (e) { if (signal?.aborted) throw e; break; } if (!best || r.seconds < best.seconds) { best = r; worse = 0; } else worse += r.seconds > best.seconds * 1.3 ? 2 : 1; }
      const found = { usual: guess, total, was: Math.round(usual.write * 10) / 10, others: usual.others, each: Math.round(each), at: Date.now() };
      if (!best || usual.seconds / best.seconds < GAIN) { this.put(model, context, found); return found; }
      last = true; expect = tries + 1;
      const kept = best.layers === guess + 1 ? best : await once(best.layers - SAFE, limit).catch(e => { if (signal?.aborted) throw e; return best; }).then(r => (usual.seconds / r.seconds < GAIN ? best : r));
      Object.assign(found, { layers: kept.layers, speed: Math.round(kept.write * 10) / 10 }); this.put(model, context, found); return found;
    } finally { await ollama.unload([model]).catch(() => {}); }
  }
  put(model, context, value) { const { best } = this.all(); (best[model] ||= {})[context] = value; this.save({ best, now: null }); }
}
module.exports = { Fit, card };
