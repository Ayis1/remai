// The only file that knows about Ollama. Another runner can replace it by
// offering the same methods.
const os = require('os');
const { Room, MODES, THREADS, URL: SLOW } = require('./room');
const MB = 1048576;
const { hidden } = require('./start');
const fs = require('fs');
const path = require('path');

const BASE = process.env.REMAI_OLLAMA || 'http://127.0.0.1:11434';
// Ollama's own default is 4096 on this card, which forgets a chat quickly.
const CONTEXT = +process.env.REMAI_CONTEXT || 16384; // a build loop asks for more, which is about 15% slower

const HALF = { num_thread: THREADS, use_mmap: true }; // beside half of a card

const EXE = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');

const net = require('./network').as('The model');

async function post(route, body, signal, at = BASE) {
  const res = await net(at + route, {
    ...(body.options?.num_gpu === 0 || body.options?.use_mmap ? { patiently: true } : {}),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try {
      message = JSON.parse(text).error || text;
    } catch {
      /* plain text */
    }
    throw new Error(clear(message) || `Ollama answered ${res.status}`);
  }
  return res;
}

const letGo = (model, at) => post('/api/generate', { model, keep_alive: 0 }, undefined, at).catch(() => {});

async function* lines(res) {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of res.body) {
    rest += decoder.decode(chunk, { stream: true });
    const parts = rest.split('\n');
    rest = parts.pop();
    for (const p of parts) if (p.trim()) yield parse(p);
  }
  if (rest.trim()) yield parse(rest);
}
// What Ollama says when the card is full is for programmers. The user can only do something about the reason.
const FULL =
  /CUDA error|ROCm error|HIP error|Vulkan error|ErrorOutOfDeviceMemory|out of memory|unable to allocate|llama-server process has terminated|stack-based buffer/i;
const clear = text =>
  FULL.test(text)
    ? `The model could not run on the graphics card. Most often its memory is in use by another program, such as a game, Unreal or a program that makes pictures. Close that or pick a smaller model, and try again. (Ollama said: ${String(text).replace(/\s+/g, ' ').slice(0, 160)})`
    : /prompt is longer than the context|exceeds? the (available )?context/i.test(text)
      ? 'The text is too long for the memory this model has now. Give it fewer lines or files, or more memory.'
      : text;
function parse(line) {
  const data = JSON.parse(line);
  if (data.error) throw new Error(clear(data.error));
  return data;
}

// For a model that comes in several files Ollama only counts the last one, a tenth of it, and says that all of it is on the card.
const odd = (m, file) => !!(m?.size && file && m.size_vram >= m.size * 0.995 && m.size_vram < file * 0.9);
// How much of a loaded model is on the card, 0 to 1, or null when Ollama does not know.
const share = (m, file) => (!m?.size || odd(m, file) ? null : Math.min(1, (m.size_vram || 0) / m.size));

class Ollama {
  constructor() {
    this.context = CONTEXT;
    this.caps = new Map();
    this.used = new Set();
    this.writing = [];
    this.mapped = new Set();
  }

  async alive() {
    try {
      return (await fetch(BASE + '/api/version', { signal: AbortSignal.timeout(1500) })).ok;
    } catch {
      return false;
    }
  }

  // Returns 'ready', 'missing' (not installed) or 'failed' (would not start).
  async ensureRunning() {
    if (await this.alive()) return 'ready';
    if (!fs.existsSync(EXE)) return 'missing';
    await hidden(EXE, ['serve']);
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 500));
      if (await this.alive()) return 'ready';
    }
    return 'failed';
  }

  // What Ollama knows about a model, remembered per version of it.
  async show(model, digest = '') {
    const key = model + digest;
    if (!this.caps.has(key)) this.caps.set(key, await (await post('/api/show', { model })).json());
    return this.caps.get(key);
  }
  // How this model can think: the values Ollama takes for it. Some cannot switch it off, some only know on and off.
  async thinking(model, want) {
    const d = await this.show(model),
      values = d.thinking?.values;
    if (!(d.capabilities || []).includes('thinking')) return undefined;
    if (!values?.length) return !!want;
    const levels = values.filter(v => typeof v === 'string' && v !== 'off');
    if (!want) return values.includes(false) ? false : (levels[0] ?? values[0]);
    if (levels.includes(want)) return want;
    if (want === 'low') return levels[0] ?? true;
    if (want === 'high') return levels.at(-1) ?? true;
    return values.includes(true) ? true : d.thinking.default || levels.at(-1);
  }
  // For choosing one: how much it can think, how much it does by itself, and whether it can answer without.
  async levels(model, digest) {
    const { values = [], default: usual } = (await this.show(model, digest)).thinking || {},
      levels = values.filter(v => typeof v === 'string' && v !== 'off');
    return { levels, usual: levels.includes(usual) ? usual : levels.at(-1), always: levels.length > 0 && !values.includes(false) };
  }
  async capabilities(model, digest) {
    return (await this.show(model, digest)).capabilities || [];
  }

  async details(model) {
    const d = await this.show(model);
    const info = d.model_info || {};
    const field = end => {
      const k = Object.keys(info).find(k => k.endsWith(end));
      return k ? info[k] : null;
    };
    return {
      parameters: info['general.parameter_count'] || null,
      size: d.details?.parameter_size,
      quant: d.details?.quantization_level,
      family: d.details?.family,
      layers: field('.block_count'),
      width: field('.embedding_length'),
      maxContext: field('.context_length'),
      context: CONTEXT,
      sampling: d.parameters || '',
      capabilities: d.capabilities || []
    };
  }

  async models() {
    const get = async r => (await (await fetch(BASE + r)).json()).models || [];
    const [all, ...held] = await Promise.all([get('/api/tags'), get('/api/ps'), this.room?.held() || []]),
      loaded = held.flat();
    const inMemory = new Map(loaded.map(m => [m.name, m]));
    const out = [];
    for (const m of all) {
      const caps = await this.capabilities(m.name, m.digest).catch(() => []);
      if (m.remote_host || (caps.length && !caps.includes('completion'))) continue; // local chat models only
      out.push({
        name: m.name,
        size: m.size,
        params: m.details?.parameter_size || '',
        thinking: caps.includes('thinking'),
        ...(caps.includes('thinking') ? await this.levels(m.name, m.digest) : {}),
        tools: caps.includes('tools'),
        sees: caps.includes('vision'),
        loaded: inMemory.has(m.name),
        expires: inMemory.get(m.name)?.expires_at || null,
        onCard: share(inMemory.get(m.name), m.size)
      });
    }
    return out.sort((a, b) => a.size - b.size);
  }

  // The exact body sent to the model. Kept so the interface can show it.
  // odds: also give each token's five likeliest alternatives, which costs about a sixth of the speed. 'few': only how sure it was of the token itself. keep: how long the model stays loaded afterwards.
  async request({ model, messages, think, tools, options, form, odds = true, context, keep }) {
    await this.change();
    const body = {
      model,
      messages,
      stream: true,
      ...(odds ? { logprobs: true, ...(odds === 'few' ? {} : { top_logprobs: 5 }) } : {}),
      options: { ...options, ...(await this.split(model, context)), num_ctx: context || CONTEXT },
      ...(this.room?.low ? { keep_alive: '60m' } : keep ? { keep_alive: keep } : {})
    }; // off the card it only holds memory that Windows can take back, and reading everything again would take minutes
    const how = await this.thinking(model, think);
    if (how !== undefined) body.think = how;
    if (tools) body.tools = tools;
    if (form) body.format = form; // the model can write nothing else
    return body;
  }

  // How many layers go on the card, when RemAI found a better number than Ollama picks. See lib/fit.js.
  async split(model, context, again) {
    if (this.room?.low) {
      this.fit?.off();
      return this.room.options();
    } // what was fitted stays, and holds again at Max
    if (!this.fit) return {};
    try {
      const size = context || CONTEXT,
        about = await this.size(model),
        half = !!this.room?.half;
      let here = await this.running(true);
      // Loaded for the other share of the card, so it starts anew.
      if (here.some(m => m.name === model) && this.fit.changed(model, half) && !this.writing.includes(model))
        here = await this.clear([model]);
      let n = await this.fit.layers(model, size, here, about, half);
      // Another model has to make room, because this one fills the card. It goes first, so that what is free can be read. But not while it writes an answer.
      if (n != null && here.length && !here.some(m => (m.name === model && m.context === size) || this.writing.includes(m.name)))
        n = await this.fit.layers(model, size, await this.clear(here.map(m => m.name)), about, half);
      return {
        ...(await this.fit.bites(about, size)),
        ...(n == null ? {} : { num_gpu: n }),
        ...(half ? HALF : this.mapped.has(model) ? { use_mmap: true } : {})
      };
    } catch {
      return again ? {} : this.split(model, context, true);
    } // Ollama does not always answer in time while it lets go of a big model
  }
  // Takes models off the card and waits until they are gone. What is left there comes back.
  async clear(names) {
    await this.unload(names);
    let left = [];
    for (let i = 0; i < 20; i++) {
      left = await this.running(true).catch(() => null);
      if (left && !left.some(m => names.includes(m.name))) break;
      await new Promise(r => setTimeout(r, 250));
    }
    await this.fit.settled();
    return left || [];
  }
  // settings(): how much of the PC models may use, see lib/room.js.
  shares(settings) {
    this.room = new Room({ settings });
  }
  // Where a model would sit at each speed, in bytes: { places: { shared: { card, memory, disk }, ... }, pace }. null for a model that is not here.
  async spread(model, context = CONTEXT) {
    const about = await this.size(model);
    if (!about) return null;
    const size = about.bytes / MB,
      c = await this.fit.read(),
      others = c ? this.fit.others(c, await this.running(true)) : 0,
      free = os.freemem() / MB + (await this.room.holds());
    return {
      pace: this.fit.pace(model),
      places: Object.fromEntries(
        [...MODES, 'full'].map(mode => {
          const card =
              /shared|full/.test(mode) && c ? Math.min(size, this.fit.takes(model, context, others, c, about, mode === 'shared')) : 0,
            memory = this.room.memory(size - card, free, mode);
          return [mode, { card: card * MB, memory: memory * MB, disk: (size - card - memory) * MB }];
        })
      )
    };
  }
  // After the switch was turned, what rests on the other side goes: off the card, or out of memory.
  async change() {
    if (!this.room || this.room.still) return;
    const rests = m => !this.writing.includes(m.name);
    if (!this.room.low) {
      const old = (await this.room.held()).filter(rests);
      if (old.length) await Promise.all(old.map(m => letGo(m.name, SLOW)));
      return;
    }
    const old = (await this.running(true).catch(() => [])).filter(m => rests(m) && this.used.has(m.name));
    if (old.length) await Promise.all(old.map(m => letGo(m.name)));
  }
  // How big a model is, and in how many layers.
  async size(model) {
    const m = ((await (await fetch(BASE + '/api/tags', { signal: AbortSignal.timeout(3000) })).json()).models || []).find(
      m => m.name === model
    );
    if (!m?.size) return null;
    (this.files ||= {})[model] = m.size;
    return { bytes: m.size, blocks: await this.blocks(model).catch(() => 0), experts: await this.experts(model).catch(() => false) };
  }
  // Whether only a part of the model works on each token. Ollama places the parts of such a model better than a number of layers can.
  async experts(model) {
    return Object.entries((await this.show(model)).model_info || {}).some(([k, v]) => /\.expert_count$/.test(k) && v > 1);
  }
  async blocks(model) {
    const d = await this.show(model),
      n = Object.entries(d.model_info || {}).find(([k]) => /\.block_count$/.test(k))?.[1];
    if (!n) throw new Error('This model does not say how many layers it has.');
    return n + 1;
  }
  // Tokens a second for one answer: written, and read before it.
  // at: another Ollama than the usual one.
  async time(model, text, options, signal, at) {
    const r = await (
      await post(
        '/api/chat',
        {
          model,
          messages: [{ role: 'user', content: text }],
          stream: false,
          think: await this.thinking(model, false),
          keep_alive: '2m',
          options: { temperature: 0, num_predict: 200, ...options }
        },
        signal,
        at
      )
    ).json();
    return { write: (r.eval_count / r.eval_duration) * 1e9, read: (r.prompt_eval_count / r.prompt_eval_duration) * 1e9 };
  }

  // The same at a speed off the card, with a short text, because it is slow there. null when it takes longer than `limit` ms.
  async slowly(model, step, context, limit, signal) {
    const { room } = this;
    if (!room || room.still) return null;
    room.pinned = step;
    try {
      const at = await room.up(EXE, model);
      if (!at) return null;
      room.quiet(true).catch(() => {});
      return await this.time(
        model,
        'Count from one to thirty in words.',
        { ...room.options(), num_ctx: context, num_predict: 24 },
        AbortSignal.any([signal, AbortSignal.timeout(limit)].filter(Boolean)),
        at
      );
    } catch (e) {
      if (signal?.aborted) throw e;
      return null;
    } finally {
      room.pinned = null;
      await letGo(model, SLOW);
    }
  }

  async *chat(body, signal) {
    let said = false;
    try {
      for await (const l of this.answer(body, signal)) {
        said = true;
        yield l;
      }
    } catch (e) {
      // The part beside the card found no memory to load into. Read from the file it needs far less.
      if (said || signal?.aborted || body.options?.use_mmap || !/cpu_buffer_type_alloc_buffer/i.test(e.message)) throw e;
      this.mapped.add(body.model);
      body.options = { ...body.options, use_mmap: true };
      yield* this.answer(body, signal);
    }
  }
  async *answer(body, signal) {
    const step = this.room?.now;
    if (this.room) this.room.doing = step;
    this.used.add(body.model);
    this.writing.push(body.model);
    try {
      const at = body.options?.num_gpu === 0 && this.room?.low ? await this.room.up(EXE, body.model) : null;
      if (at) this.room.quiet(!(await this.room.held()).some(m => m.name === body.model) || this.room.as !== this.room.now).catch(() => {});
      let first = !!at;
      for await (const l of lines(await post('/api/chat', body, signal, at || BASE))) {
        if (first) {
          first = false;
          this.room.quiet().catch(() => {});
        }
        if (l.done && step && l.eval_count >= 20) this.fit?.pace?.(body.model, step, (l.eval_count / l.eval_duration) * 1e9);
        yield l;
      }
    } finally {
      this.writing.splice(this.writing.indexOf(body.model), 1);
      if (this.room && !this.writing.length) this.room.doing = null;
    }
  }

  // What Ollama holds in memory now: how many tokens it remembers, and how much of it is on the graphics card.
  // card: only of the Ollama that uses it.
  async running(card) {
    return [
      ...((await (await fetch(BASE + '/api/ps', { signal: AbortSignal.timeout(3000) })).json()).models || []),
      ...(card ? [] : (await this.room?.held()) || [])
    ].map(m => ({
      name: m.name,
      context: m.context_length || null,
      bytes: m.size_vram || 0,
      onCard: share(m, this.files?.[m.name]),
      ...(odd(m, this.files?.[m.name]) ? { odd: true } : {})
    }));
  }
  async loaded() {
    return (await this.running()).map(m => m.name);
  }
  async unload(names) {
    const slow = names.length ? (await this.room?.held()) || [] : [];
    await Promise.all(names.flatMap(model => [letGo(model), ...(slow.some(m => m.name === model) ? [letGo(model, SLOW)] : [])]));
  }
  async unloadUsed() {
    await this.unload([...this.used]);
  }
  async unloadAll() {
    await this.unload(await this.loaded());
  }

  // Resolves to '' on success, or a message to show.
  async pull(model, progress) {
    if (this.pulling) return 'Another download is already running.';
    this.pulling = new AbortController();
    try {
      for await (const p of lines(await post('/api/pull', { model }, this.pulling.signal))) {
        progress({ status: p.status, total: p.total || 0, completed: p.completed || 0 });
      }
      return '';
    } catch (e) {
      return e.name === 'AbortError' ? 'Download stopped.' : e.message;
    } finally {
      this.pulling = null;
    }
  }
  async remove(model) {
    await this.unload([model]);
    const res = await fetch(BASE + '/api/delete', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model })
    });
    if (!res.ok) throw new Error('The model could not be deleted.');
  }
  cancelPull() {
    this.pulling?.abort();
  }
}

module.exports = { Ollama, CONTEXT, HALF };
