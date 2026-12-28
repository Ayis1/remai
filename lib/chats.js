// Runs replies. Several conversations can be answering at once, and a reply
// keeps going while another conversation is on screen. Every reply also gets a
// trace: the exact request, each token with its odds, and the runner's timings.
const crypto = require('crypto');
const { measure } = require('../app/measure');

const round = n => Math.round(n * 1e4) / 1e4;

class Chats {
  constructor(store, ollama, emit) {
    this.store = store;
    this.ollama = ollama;
    this.emit = emit;
    this.running = new Map(); // conversation id -> { ctrl, model, trace }
    this.wanted = null;
  }

  send({ id, text, model, think }) {
    text = String(text).trim();
    if (!text || !model || this.running.has(id)) return null;
    const c = this.store.get(id) || this.store.create(titleFrom(text));
    c.messages.push({ role: 'user', content: text, at: Date.now() });
    this.run(c, model, think);
    return c;
  }

  // Answer the last question again, replacing the previous reply.
  retry({ id, model, think }) {
    const c = this.store.get(id);
    if (!c || !model || this.running.has(id)) return null;
    while (c.messages.length && c.messages.at(-1).role === 'assistant') this.store.removeTrace(c.messages.pop().id);
    if (!c.messages.length) return null;
    this.run(c, model, think);
    return c;
  }

  stop(id) { this.running.get(id)?.ctrl.abort(); }
  stopAll() {
    for (const [id, r] of this.running) { r.ctrl.abort(); const c = this.store.get(id); if (c) this.store.save(c); }
  }

  trace(replyId) {
    for (const r of this.running.values()) if (r.trace.id === replyId) return r.trace;
    return this.store.trace(replyId);
  }

  // Load a model before it is needed and make room by dropping idle ones.
  async prepare(model) {
    this.wanted = model;
    const busy = new Set([...this.running.values()].map(r => r.model));
    this.emit({ type: 'loading', model, on: true });
    let problem = '';
    try {
      await this.ollama.unload([...this.ollama.used].filter(m => m !== model && !busy.has(m)));
      if (this.wanted === model) await this.ollama.load(model);
    } catch (e) { problem = e.message; }
    const inUse = [...this.running.values()].some(r => r.model === model);
    if (this.wanted !== model && !inUse) await this.ollama.unload([model]); // another one was picked meanwhile
    this.emit({ type: 'loading', model, on: false, problem });
  }

  async run(c, model, think) {
    const ctrl = new AbortController();
    const history = c.messages.filter(m => m.content).map(({ role, content }) => ({ role, content }));
    const reply = { id: crypto.randomUUID(), role: 'assistant', content: '', thinking: '', model, at: Date.now() };
    const trace = { id: reply.id, model, startedAt: Date.now(), request: null, tokens: [], final: null };
    this.running.set(c.id, { ctrl, model, trace });
    c.messages.push(reply);
    c.updatedAt = Date.now();
    this.store.save(c);
    const t0 = performance.now();
    let phase = think ? 't' : 'a';
    const since = () => Math.round(performance.now() - t0);
    try {
      trace.request = await this.ollama.request({ model, messages: history, think });
      this.emit({ type: 'request', id: c.id, reply: reply.id, request: trace.request });
      for await (const part of this.ollama.chat(trace.request, ctrl.signal)) {
        const text = part.message?.content || '';
        const thinking = part.message?.thinking || '';
        reply.content += text;
        reply.thinking += thinking;
        // Ollama holds back spaces and line breaks until the next word, so a
        // token can arrive before its text. Only real markers count as control.
        if (thinking) phase = 't'; else if (text) phase = 'a';
        const kind = t => (!text && !thinking && (!t || /^<.+>$/.test(t.trim())) ? 'c' : phase);
        const tokens = part.logprobs
          ? part.logprobs.map(p => [p.token, kind(p.token), since(), round(Math.exp(p.logprob)),
            (p.top_logprobs || []).map(a => [a.token, round(Math.exp(a.logprob))])])
          : text || thinking ? [[text || thinking, phase, since(), null, []]] : [];
        trace.tokens.push(...tokens);
        if (part.done) {
          const { message, logprobs, ...final } = part;
          trace.final = final;
          if (part.done_reason === 'length') reply.cut = true;
        }
        if (tokens.length || text || thinking) this.emit({ type: 'delta', id: c.id, reply: reply.id, text, thinking, tokens });
      }
    } catch (e) {
      if (ctrl.signal.aborted) reply.stopped = true;
      else reply.error = e.cause?.code === 'ECONNREFUSED' ? 'Ollama is not running.' : e.message;
    }
    trace.endedMs = since();
    const { speeds, ...stats } = measure(trace);
    reply.stats = stats;
    this.running.delete(c.id);
    c.updatedAt = Date.now();
    if (this.store.has(c.id)) {
      this.store.save(c);
      this.store.saveTrace(trace);
      this.store.count(model, stats);
    }
    this.emit({ type: 'done', id: c.id, reply, final: trace.final, endedMs: trace.endedMs });
  }
}

function titleFrom(text) {
  const line = text.split('\n').find(l => l.trim()).trim().replace(/\s+/g, ' ');
  if (line.length <= 48) return line;
  return line.slice(0, 48).replace(/\s+\S*$/, '') + '…';
}

module.exports = { Chats, titleFrom };
