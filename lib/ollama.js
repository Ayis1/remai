// The only file that knows about Ollama. Another runner can replace it by
// offering the same methods.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE = 'http://127.0.0.1:11434';
// Ollama's own default is 4096 on this card, which forgets a chat quickly.
const CONTEXT = 16384;

async function post(route, body, signal) {
  const res = await fetch(BASE + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try { message = JSON.parse(text).error || text; } catch { /* plain text */ }
    throw new Error(message || `Ollama answered ${res.status}`);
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
function parse(line) {
  const data = JSON.parse(line);
  if (data.error) throw new Error(data.error);
  return data;
}

class Ollama {
  constructor() { this.caps = new Map(); this.used = new Set(); }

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

  async capabilities(model, digest = '') {
    const key = model + digest;
    if (!this.caps.has(key)) {
      const info = await (await post('/api/show', { model })).json();
      this.caps.set(key, info.capabilities || []);
    }
    return this.caps.get(key);
  }

  async models() {
    const get = async r => (await (await fetch(BASE + r)).json()).models || [];
    const [all, loaded] = await Promise.all([get('/api/tags'), get('/api/ps')]);
    const inMemory = new Map(loaded.map(m => [m.name, m.size_vram]));
    const out = [];
    for (const m of all) {
      const caps = await this.capabilities(m.name, m.digest).catch(() => []);
      if (m.remote_host || (caps.length && !caps.includes('completion'))) continue; // local chat models only
      out.push({
        name: m.name, size: m.size, params: m.details?.parameter_size || '',
        thinking: caps.includes('thinking'), loaded: inMemory.has(m.name), vram: inMemory.get(m.name) || 0
      });
    }
    return out.sort((a, b) => a.size - b.size);
  }

  async *chat({ model, messages, think, signal }) {
    this.used.add(model);
    const body = { model, messages, stream: true, options: { num_ctx: CONTEXT } };
    if ((await this.capabilities(model)).includes('thinking')) body.think = !!think;
    yield* lines(await post('/api/chat', body, signal));
  }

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
  cancelPull() { this.pulling?.abort(); }
}

module.exports = { Ollama };
