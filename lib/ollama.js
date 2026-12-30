// The only file that knows about Ollama. Another runner can replace it by
// offering the same methods.
const { Room } = require('./room');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE = process.env.REMAI_OLLAMA || 'http://127.0.0.1:11434';
// Ollama's own default is 4096 on this card, which forgets a chat quickly.
const CONTEXT = +process.env.REMAI_CONTEXT || 16384; // a build loop asks for more, which is about 15% slower

const net = require('./network').as('The model');

async function post(route, body, signal) {
  const res = await net(BASE + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try { message = JSON.parse(text).error || text; } catch { /* plain text */ }
    throw new Error(clear(message) || `Ollama answered ${res.status}`);
  }
  return res;
}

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
const FULL = /CUDA error|out of memory|unable to allocate|llama-server process has terminated|stack-based buffer/i;
const clear = text => (FULL.test(text) ? `The model could not run on the graphics card. Most often its memory is in use by another program, such as a game, Unreal or a program that makes pictures. Close that or pick a smaller model, and try again. (Ollama said: ${String(text).replace(/\s+/g, ' ').slice(0, 160)})` : /prompt is longer than the context|exceeds? the (available )?context/i.test(text) ? 'The text is too long for the memory this model has now. Give it fewer lines or files, or more memory.' : text);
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
  constructor() { this.context = CONTEXT; this.caps = new Map(); this.used = new Set(); this.writing = []; }

  async alive() {
    try { return (await fetch(BASE + '/api/version', { signal: AbortSignal.timeout(1500) })).ok; }
    catch { return false; }
  }

  // Returns 'ready', 'missing' (not installed) or 'failed' (would not start).
  async ensureRunning() {
    if (await this.alive()) return 'ready';
    const exe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
    if (!fs.existsSync(exe)) return 'missing';
    const child = spawn(exe, ['serve'], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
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
    const d = await this.show(model), values = d.thinking?.values;
    if (!(d.capabilities || []).includes('thinking')) return undefined;
    if (!values?.length) return !!want;
    const levels = values.filter(v => typeof v === 'string' && v !== 'off');
    if (!want) return values.includes(false) ? false : levels[0] ?? values[0];
    if (levels.includes(want)) return want;
    if (want === 'low') return levels[0] ?? true;
    if (want === 'high') return levels.at(-1) ?? true;
    return values.includes(true) ? true : d.thinking.default || levels.at(-1);
  }
  // For choosing one: how much it can think, how much it does by itself, and whether it can answer without.
  async levels(model, digest) { const { values = [], default: usual } = (await this.show(model, digest)).thinking || {}, levels = values.filter(v => typeof v === 'string' && v !== 'off'); return { levels, usual: levels.includes(usual) ? usual : levels.at(-1), always: levels.length > 0 && !values.includes(false) }; }
  async capabilities(model, digest) { return (await this.show(model, digest)).capabilities || []; }

  async details(model) {
    const d = await this.show(model);
    const info = d.model_info || {};
    const field = end => { const k = Object.keys(info).find(k => k.endsWith(end)); return k ? info[k] : null; };
    return {
      parameters: info['general.parameter_count'] || null, size: d.details?.parameter_size, quant: d.details?.quantization_level,
      family: d.details?.family, layers: field('.block_count'), width: field('.embedding_length'),
      maxContext: field('.context_length'), context: CONTEXT, sampling: d.parameters || '', capabilities: d.capabilities || []
    };
  }

  async models() {
    const get = async r => (await (await fetch(BASE + r)).json()).models || [];
    const [all, loaded] = await Promise.all([get('/api/tags'), get('/api/ps')]);
    const inMemory = new Map(loaded.map(m => [m.name, m]));
    const out = [];
    for (const m of all) {
      const caps = await this.capabilities(m.name, m.digest).catch(() => []);
      if (m.remote_host || (caps.length && !caps.includes('completion'))) continue; // local chat models only
      out.push({
        name: m.name, size: m.size, params: m.details?.parameter_size || '',
        thinking: caps.includes('thinking'), ...(caps.includes('thinking') ? await this.levels(m.name, m.digest) : {}), tools: caps.includes('tools'), sees: caps.includes('vision'), loaded: inMemory.has(m.name), expires: inMemory.get(m.name)?.expires_at || null, onCard: share(inMemory.get(m.name), m.size)
      });
    }
    return out.sort((a, b) => a.size - b.size);
  }

  // The exact body sent to the model. Kept so the interface can show it.
  // odds: also give each token's five likeliest alternatives, which costs about a sixth of the speed. 'few': only how sure it was of the token itself. keep: how long the model stays loaded afterwards.
  async request({ model, messages, think, tools, options, form, odds = true, context, keep }) {
    await this.spare(model, context);
    const body = { model, messages, stream: true, ...(odds ? { logprobs: true, ...(odds === 'few' ? {} : { top_logprobs: 5 }) } : {}), options: { ...options, ...await this.split(model, context), num_ctx: context || CONTEXT }, ...(keep ? { keep_alive: keep } : {}) };
    const how = await this.thinking(model, think);
    if (how !== undefined) body.think = how;
    if (tools) body.tools = tools;
    if (form) body.format = form; // the model can write nothing else
    return body;
  }

  // How many layers go on the card, when RemAI found a better number than Ollama picks. See lib/fit.js.
  async split(model, context) {
    if (this.room?.low) { this.fit?.off(); return this.room.options(); } // what was fitted stays, and holds again when the game is over
    if (!this.fit) return {};
    try {
      const size = context || CONTEXT, about = await this.size(model), here = await this.running(); let n = await this.fit.layers(model, size, here, about);
      // Another model has to make room, because this one fills the card. It goes first, so that what is free can be read. But not while it writes an answer.
      if (n != null && here.length && !here.some(m => m.name === model && m.context === size || this.writing.includes(m.name))) { await this.unload(here.map(m => m.name)); for (let i = 0; i < 20 && (await this.running()).length; i++) await new Promise(r => setTimeout(r, 250)); await this.fit.settled(); n = await this.fit.layers(model, size, await this.running(), about); }
      return { ...await this.fit.bites(about, size), ...(n == null ? {} : { num_gpu: n }) };
    } catch { return {}; }
  }
  // Leaves room for games while Full speed is off, see lib/room.js. full(): whether it is on.
  shares(full) { this.room = new Room({ full, others: async c => this.fit.others(c, await this.running()) }); }
  // Whether a game runs now is looked at first. Beside one, a model has to fit into the memory that is free. One that is loaded already does.
  // plain: only the short reason, for work that asks again and again.
  async spare(model, context, plain) {
    if (!await this.room?.look()) return; const size = context || CONTEXT, m = await this.size(model).catch(() => null), here = await this.running().catch(() => []);
    if (m && !here.some(x => x.name === model && x.context === size && !x.bytes)) try { this.room.check(model, m.bytes, size); } catch (e) { if (!plain) e.message += await this.room.why((await (await fetch(BASE + '/api/tags')).json()).models || [], size).catch(() => ''); throw e; }
  }
  // The model itself, or else the biggest of the others that there is memory for now. list: { name, size }
  lighter(model, list, context) {
    const fits = m => m && this.room.fits(m.size, context || CONTEXT); if (!this.room?.low || fits(list.find(m => m.name === model))) return model;
    return [...list].sort((a, b) => b.size - a.size).find(fits)?.name || model;
  }
  // How big a model is, and in how many layers.
  async size(model) { const m = ((await (await fetch(BASE + '/api/tags', { signal: AbortSignal.timeout(3000) })).json()).models || []).find(m => m.name === model); if (!m?.size) return null; (this.files ||= {})[model] = m.size; return { bytes: m.size, blocks: await this.blocks(model).catch(() => 0), experts: await this.experts(model).catch(() => false) }; }
  // Whether only a part of the model works on each token. Ollama places the parts of such a model better than a number of layers can.
  async experts(model) { return Object.entries((await this.show(model)).model_info || {}).some(([k, v]) => /\.expert_count$/.test(k) && v > 1); }
  async blocks(model) { const d = await this.show(model), n = Object.entries(d.model_info || {}).find(([k]) => /\.block_count$/.test(k))?.[1]; if (!n) throw new Error('This model does not say how many layers it has.'); return n + 1; }
  // Tokens a second for one answer: written, and read before it.
  async time(model, text, options, signal) {
    const r = await (await post('/api/chat', { model, messages: [{ role: 'user', content: text }], stream: false, think: await this.thinking(model, false), keep_alive: '2m', options: { temperature: 0, num_predict: 200, ...options } }, signal)).json();
    return { write: r.eval_count / r.eval_duration * 1e9, read: r.prompt_eval_count / r.prompt_eval_duration * 1e9 };
  }

  async *chat(body, signal) {
    if (this.room?.low) this.room.quiet().catch(() => {});
    this.used.add(body.model); this.writing.push(body.model);
    try { yield* lines(await post('/api/chat', body, signal)); } finally { this.writing.splice(this.writing.indexOf(body.model), 1); }
  }

  async load(model, context) {
    await this.spare(model, context);
    this.used.add(model);
    await (await post('/api/generate', { model, options: { ...await this.split(model, context), num_ctx: context || CONTEXT } })).text();
  }
  // What Ollama holds in memory now: how many tokens it remembers, and how much of it is on the graphics card.
  async running() { return ((await (await fetch(BASE + '/api/ps', { signal: AbortSignal.timeout(3000) })).json()).models || []).map(m => ({ name: m.name, context: m.context_length || null, bytes: m.size_vram || 0, onCard: share(m, this.files?.[m.name]), ...(odd(m, this.files?.[m.name]) ? { odd: true } : {}) })); }
  async loaded() { return (await this.running()).map(m => m.name); }
  async unload(names) {
    await Promise.all(names.map(model => post('/api/generate', { model, keep_alive: 0 }).catch(() => {})));
  }
  async unloadUsed() { await this.unload([...this.used]); }
  async unloadAll() {
    const { models = [] } = await (await fetch(BASE + '/api/ps')).json();
    await this.unload(models.map(m => m.name));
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
    } finally { this.pulling = null; }
  }
  async remove(model) {
    await this.unload([model]);
    const res = await fetch(BASE + '/api/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) });
    if (!res.ok) throw new Error('The model could not be deleted.');
  }
  cancelPull() { this.pulling?.abort(); }
}

module.exports = { Ollama, CONTEXT };
