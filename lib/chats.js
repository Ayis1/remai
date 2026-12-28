// Runs replies. Several conversations can be answering at once, and a reply
// keeps going while another conversation is on screen.
class Chats {
  constructor(store, ollama, emit) {
    this.store = store;
    this.ollama = ollama;
    this.emit = emit;
    this.running = new Map();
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
    while (c.messages.length && c.messages.at(-1).role === 'assistant') c.messages.pop();
    if (!c.messages.length) return null;
    this.run(c, model, think);
    return c;
  }

  stop(id) { this.running.get(id)?.abort(); }
  stopAll() { for (const [id, ctrl] of this.running) { ctrl.abort(); const c = this.store.get(id); if (c) this.store.save(c); } }

  async run(c, model, think) {
    const ctrl = new AbortController();
    this.running.set(c.id, ctrl);
    const history = c.messages
      .filter(m => m.content)
      .map(({ role, content }) => ({ role, content }));
    const reply = { role: 'assistant', content: '', thinking: '', model, at: Date.now() };
    c.messages.push(reply);
    c.updatedAt = Date.now();
    this.store.save(c);
    try {
      for await (const part of this.ollama.chat({ model, messages: history, think, signal: ctrl.signal })) {
        const text = part.message?.content || '';
        const thinking = part.message?.thinking || '';
        reply.content += text;
        reply.thinking += thinking;
        if (text || thinking) this.emit({ type: 'delta', id: c.id, text, thinking });
        if (part.done) {
          reply.tokens = part.eval_count;
          reply.seconds = part.eval_duration / 1e9;
          if (part.done_reason === 'length') reply.cut = true;
        }
      }
    } catch (e) {
      if (ctrl.signal.aborted) reply.stopped = true;
      else reply.error = e.cause?.code === 'ECONNREFUSED' ? 'Ollama is not running.' : e.message;
    }
    this.running.delete(c.id);
    c.updatedAt = Date.now();
    this.store.save(c);
    this.emit({ type: 'done', id: c.id, reply });
  }
}

function titleFrom(text) {
  const line = text.split('\n').find(l => l.trim()).trim().replace(/\s+/g, ' ');
  if (line.length <= 48) return line;
  return line.slice(0, 48).replace(/\s+\S*$/, '') + '…';
}

module.exports = { Chats, titleFrom };
