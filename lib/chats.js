// Runs replies. Several conversations can be answering at once, and a reply
// keeps going while another conversation is on screen. A reply is a list of
// parts in the order they happened: thinking, tool steps and text. It also gets
// a trace: the exact request, each token with its odds, and the timings.
const crypto = require('crypto');
const { measure, writePart } = require('./measure');

const network = require('./network');
const { bothEnds, weight } = require('./files');
const pictures = require('./pictures');
const { tuning } = require('./tuning');
const memory = require('./memory');
const { spoken, meant, fit } = require('./repair');
const { Circles } = require('./circles');
const { review } = require('./partly');
const path = require('path');
const fs = require('fs');
const { answers } = require('./feed');

const ROUNDS = 25; // times a model may use tools before it has to answer. A job says its own number
const ENOUGH = 1024; // tokens a model may always think, however full its memory is
const round = n => Math.round(n * 1e4) / 1e4;

class Chats {
  // line: gives turns on the graphics card, see lib/line.js
  // stall: after how long without a word the model counts as stuck. Jobs look after that themselves.
  constructor(store, ollama, toolbox, emit, line, stall = 0) {
    Object.assign(this, { store, ollama, toolbox, emit, line, stall });
    this.running = new Map(); // conversation id -> { ctrl, model, trace }
    this.asking = new Map(); // step id -> resolve('once' | 'always' | 'no')
    Object.assign(this, { odds: 'few', context: null, stays: undefined }); // jobs choose these for themselves
  }
  // How many tokens this model keeps in mind here.
  memory(model) {
    return this.context || tuning(this.store.settings(), model).context || this.ollama.context;
  }

  send({ id, text, model, think, web, project, plan, files, images, alone, limit, form, title }) {
    text = String(text).trim();
    if (!text || !model || this.running.has(id)) return null;
    if (!alone && files?.length) {
      // a file is sent whole or not at all, because a model does not say that half of it is missing
      const all = this.memory(model),
        size = (weight(text) + files.reduce((n, f) => n + weight(f.text), 0) + (images?.length || 0) * pictures.WORTH) / 3.2;
      if (all && !/^claude/i.test(model) && size > all * 0.6)
        throw new Error(
          `That is about ${Math.round(size).toLocaleString('en-US')} tokens, and ${model} keeps ${all.toLocaleString('en-US')} in mind, its answer included. Attach less, or pick the project and let it look things up.`
        );
    }
    // A new chat about a project is kept under it, and Claude may read it. See lib/feed.js.
    const c =
      this.store.get(id) ||
      Object.assign(this.store.create(titleFrom(title || text)), typeof project === 'string' && project ? { project, shared: true } : {});
    // What was taken back from here stays as an earlier version of this message.
    const versions = c.left && later(c.left.messages, null);
    delete c.left;
    c.messages.push({
      role: 'user',
      content: text,
      at: Date.now(),
      ...(files?.length ? { files } : {}),
      ...(images?.length ? { pictures: pictures.keep(this.store.root, c.id, images) } : {}),
      ...(alone ? { alone } : {}),
      ...(versions ? { versions, version: versions.length - 1 } : {})
    });
    this.run(c, model, think, { web, project, form, plan }, limit);
    return c;
  }

  // Send a changed message. What followed the old one is kept as a version of it.
  // files: what the replies after it changed in files is put back first.
  edit({ id, index, text, model, think, web, project, plan, files, limit }) {
    const c = this.store.get(id);
    if (c && !this.running.has(id)) this.rejoin(c);
    const old = c?.messages[index];
    text = String(text).trim();
    if (!text || !model || old?.role !== 'user' || this.running.has(id)) return null;
    const tail = c.messages.splice(index),
      { versions: _, version: __, ...first } = old,
      versions = later(tail, null),
      { stay } = files ? this.putBack(tail) : { stay: [] };
    c.messages.push({ ...first, content: text, at: Date.now(), versions, version: versions.length - 1 });
    this.run(c, model, think, { web, project, plan }, limit);
    return stay.length ? { ...c, stay } : c;
  }
  // Back to before a message. What came after it, and the files as they were
  // then, are remembered until the next message, so that it can be taken back.
  back({ id, index, files }) {
    const c = this.store.get(id);
    if (c?.messages[index]?.role !== 'user' || this.running.has(id)) return null;
    const tail = c.messages.splice(index),
      r = files ? this.putBack(tail) : { back: [], stay: [] };
    c.left = {
      messages: [...tail, ...(c.left?.messages || [])],
      files: [...(c.left?.files || []), ...r.back],
      stay: [...(c.left?.stay || []), ...r.stay]
    };
    this.store.save(c);
    return c;
  }
  forward({ id }) {
    const c = this.store.get(id);
    if (!c?.left || this.running.has(id)) return null;
    const { files } = c.left,
      stay = [],
      parts = c.left.messages.flatMap(m => m.parts || []);
    for (const f of files.reverse()) {
      const p = parts.find(p => p.id === f.step),
        show = p?.changes.find(x => x.path === f.path);
      if (!show) continue;
      try {
        review(this.undoFile(f.step), p.changes, f.path, null, 'back');
        for (const k of f.blocks) review(this.undoFile(f.step), p.changes, f.path, k, 'undone');
      } catch {
        stay.push(f.path);
      }
    }
    this.rejoin(c);
    this.store.save(c);
    return stay.length ? { ...c, stay: [...new Set(stay)] } : c;
  }
  rejoin(c) {
    if (c.left) {
      c.messages.push(...c.left.messages);
      delete c.left;
    }
  }
  undoFile(step) {
    return path.join(this.store.root, 'undo', step + '.json');
  }
  // Undoes what these messages changed in files, the newest first. stay: files somebody changed since, which are left alone.
  putBack(messages) {
    const back = [],
      stay = new Set();
    for (const p of messages.flatMap(m => m.parts || []).reverse())
      if (p.changes && !p.undone)
        for (const f of p.changes) {
          if (f.undone) continue;
          if (stay.has(f.path)) continue;
          const blocks = f.blocks.flatMap((b, k) => (b.undone ? [k] : []));
          try {
            review(this.undoFile(p.id), p.changes, f.path, null, 'undone');
            back.push({ step: p.id, path: f.path, blocks });
          } catch {
            stay.add(f.path);
          }
        }
    return { back, stay: [...stay] };
  }
  // Go back to another version of a message, with everything that came after it.
  version({ id, index, to }) {
    const c = this.store.get(id);
    if (c && !this.running.has(id)) this.rejoin(c);
    const now = c?.messages[index];
    if (!now?.versions?.[to] || this.running.has(id)) return null;
    const tail = c.messages.splice(index),
      { versions, version, ...first } = now;
    versions[version] = [first, ...tail.slice(1)];
    const [head, ...rest] = versions[to];
    versions[to] = null;
    c.messages.push({ ...head, versions, version: to }, ...rest);
    this.store.save(c);
    return c;
  }

  // Answer the last question again, replacing the previous reply.
  retry({ id, model, think, web, project, plan, limit }) {
    const c = this.store.get(id);
    if (!c || !model || this.running.has(id)) return null;
    while (c.messages.length && c.messages.at(-1).role === 'assistant') this.store.removeTrace(c.messages.pop().id);
    if (!c.messages.length) return null;
    this.run(c, model, think, { web, project, plan }, limit);
    return c;
  }

  decide(step, answer) {
    this.asking.get(step)?.(answer);
  }
  stop(id) {
    this.running.get(id)?.ctrl.abort();
  }
  stopAll() {
    for (const [id, r] of this.running) {
      r.ctrl.abort();
      const c = this.store.get(id);
      if (c) this.store.save(c);
    }
  }

  trace(replyId) {
    for (const r of this.running.values()) if (r.trace.id === replyId) return r.trace;
    return this.store.trace(replyId);
  }

  // A model is loaded by the first message to it, and never because it was picked. The one before it makes room then.
  async makeRoom(c, model) {
    if (c.from === 'claude' || this.held?.()) return;
    const busy = new Set([...this.running.values()].map(r => r.model)),
      others = [...this.ollama.used].filter(m => m !== model && !busy.has(m));
    if (others.length) await this.ollama.unload(others).catch(() => {});
  }

  run(c, model, think, web, limit) {
    if (c.from !== 'claude' && web && web.project !== undefined) {
      if (typeof web.project === 'string' && web.project) c.project = web.project;
      else delete c.project;
      if (web.project === true) c.all = true;
      else delete c.all;
    }
    if (/^claude:/.test(model)) return this.toTalk(c, model.slice(7));
    if (model === 'Claude') return this.byClaude(c, web, think);
    const list = [];
    let reply;
    return network.during(
      list,
      (entry, index) => this.emit({ type: 'net', id: c.id, reply, index, entry }),
      () =>
        this.answer(c, model, think, web, limit, list, id => {
          reply = id;
        })
    );
  }

  async answer(c, model, think, web, limit, net, named) {
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    const messages = history(c),
      task = messages.at(-1);
    const reply = { id: crypto.randomUUID(), role: 'assistant', content: '', thinking: '', parts: [], model, at: Date.now() };
    const trace = {
      id: reply.id,
      model,
      startedAt: Date.now(),
      request: null,
      tokens: [],
      rounds: [],
      toolMs: 0,
      final: null,
      network: net
    };
    named(reply.id);
    const run = { ctrl, model, trace, waiting: false };
    this.running.set(c.id, run);
    c.messages.push(reply);
    c.updatedAt = Date.now();
    this.store.save(c);
    let t0 = performance.now(),
      turn = null;
    const since = () => Math.round(performance.now() - t0);
    const send = e => this.emit({ id: c.id, reply: reply.id, ...e });
    // Waits for the card. The clock starts when it is this reply's turn.
    const queue = async () => {
      if (!this.line) return;
      const shown = setTimeout(() => {
        run.waiting = reply.waiting = true;
        send({ type: 'line', waiting: true });
      }, 300);
      try {
        turn = await this.line.take({ signal });
      } finally {
        clearTimeout(shown);
        run.waiting = false;
        if (reply.waiting) {
          delete reply.waiting;
          send({ type: 'line', waiting: false });
        }
      }
    };
    run.pause = async work => {
      const at = performance.now();
      await turn?.();
      turn = null;
      try {
        return await work();
      } finally {
        if (!signal.aborted) {
          await queue();
          t0 += performance.now() - at;
        }
      }
    };
    try {
      await queue();
      t0 = performance.now();
      trace.startedAt = Date.now();
      await this.makeRoom(c, model);
      await this.look(messages, model);
      const canUse = !this.toolbox.judge || (await this.ollama.capabilities(model)).includes('tools');
      const box = await this.toolbox.prepare({
        ...web,
        can: canUse,
        said: c.messages
          .filter(m => m.role === 'user')
          .flatMap(m => [m.content, ...(m.files || []).filter(f => /\.json$/i.test(f.label || f.path || '')).map(f => f.text)])
      });
      if (box?.left) reply.left = box.left;
      if (box?.plan) reply.plan = true;
      const system = [box?.system, tuning(this.store.settings(), model).extra].filter(Boolean).join('\n\n');
      if (system) messages.unshift({ role: 'system', content: system });
      const circles = new Circles(box?.state),
        most = box?.rounds || ROUNDS;
      let over = '';
      if (box) Object.assign(box, { pause: run.pause, chat: c });
      for (let n = 1; ; n++) {
        // Between two steps is the time to let a chat of the user go first, and to hear what was said meanwhile.
        if (n > 1 && (await this.line?.yields?.())) await run.pause(async () => {});
        for (const text of box?.news?.() || []) {
          messages.push({ role: 'user', content: text });
          send({
            type: 'step',
            index:
              reply.parts.push({
                kind: 'tool',
                id: crypto.randomUUID(),
                tool: 'note',
                type: 'memory',
                args: {},
                status: 'done',
                result: text
              }) - 1,
            part: reply.parts.at(-1)
          });
        }
        if (box?.specs?.length && !over && n > most) {
          over = `You used tools ${most} times, and that is all for now. Say what you found out or did, and what is still missing.`;
          messages.push({ role: 'user', content: over });
          reply.tired = true;
        }
        const tools = !over && box?.specs?.length ? box.specs : undefined;
        await this.fit(c, { model, messages, tools, task }, reply, trace, send, signal);
        const calls = await this.round(
          { model, messages, think, tools, limit, kind: c.job?.kind, form: web?.form },
          reply,
          trace,
          since,
          send,
          signal
        );
        if (!calls.length || !tools) break;
        for (const call of calls) {
          const from = since();
          const result = await this.step(c, reply, box, call, send, signal);
          trace.toolMs += since() - from;
          const seen = circles.see(
            call.function.name,
            call.function.arguments,
            result,
            /failed|refused/.test(reply.parts.findLast(p => p.id)?.status)
          );
          const back = { role: 'tool', tool_name: call.function.name, content: result + (seen.hint ? '\n' + seen.hint : '') },
            shown = reply.parts.findLast(p => p.id)?.pictures;
          if (shown) {
            back.pictures = shown;
            await this.look([back], model);
          }
          messages.push(back);
          if (seen.end) over ||= seen.end;
        }
        if (over && !reply.tired) {
          messages.push({ role: 'user', content: over });
          reply.circles = true;
        }
      }
    } catch (e) {
      if (signal.aborted) reply.stopped = true;
      else reply.error = e.cause?.code === 'ECONNREFUSED' ? 'Ollama is not running.' : e.message;
    }
    await turn?.();
    for (const p of reply.parts) if (p.kind === 'tool' && /asking|running/.test(p.status)) p.status = 'stopped';
    trace.endedMs = since();
    const { speeds, ...stats } = measure(trace);
    if (trace.request?.options?.num_thread) stats.easy = true; // slow on purpose, so it says nothing about the model
    reply.stats = stats;
    this.running.delete(c.id);
    c.updatedAt = Date.now();
    if (this.store.has(c.id)) {
      this.store.save(c);
      this.store.saveTrace(trace);
      this.store.count(model, stats);
    }
    this.emit({ type: 'done', id: c.id, reply, final: trace.final, endedMs: trace.endedMs, toolMs: trace.toolMs });
  }

  // Puts the pictures of the messages where the model finds them. One that cannot see is told that something was there.
  async look(messages, model) {
    if (!messages.some(m => m.pictures)) return;
    const sees = (await this.ollama.capabilities(model)).includes('vision');
    for (const m of messages)
      if (m.pictures) {
        const all = sees ? m.pictures.map(p => pictures.load(this.store.root, p.file)).filter(Boolean) : [];
        if (all.length) m.images = all;
        if (all.length < m.pictures.length)
          m.content += '\n\n[A picture belongs to this message, and you cannot see it. Say so if it matters]';
        delete m.pictures;
      }
  }

  // Makes room before the memory of the model is full: old results first, and then a summary.
  async fit(c, { model, messages, tools, task }, reply, trace, send, signal) {
    const all = this.memory(model);
    if (!all || memory.size(messages, tools) <= all * memory.FULL) return;
    if (memory.shorten(messages, tools, all * memory.AIM)) return;
    const { head, task: kept, middle, tail } = memory.split(messages, task, all);
    if (middle.length < 2) return;
    const part = { kind: 'tool', id: crypto.randomUUID(), tool: 'summary', type: 'memory', args: {}, status: 'running' },
      index = reply.parts.push(part) - 1,
      from = performance.now(),
      run = this.running.get(c.id);
    send({ type: 'step', index, part });
    let text = '';
    try {
      const { options } = tuning(this.store.settings(), model, { think: false });
      const request = await this.ollama.request({
        model,
        think: false,
        odds: false,
        context: all,
        keep: this.stays,
        options: { ...options, num_predict: 1200 },
        messages: [
          { role: 'system', content: memory.ASK },
          { role: 'user', content: memory.transcript(middle, Math.floor(all * 0.6 * 3)) }
        ]
      });
      for await (const p of this.ollama.chat(request, signal)) {
        text += p.message?.content || '';
        run.extra = (run.extra || 0) + 1;
        if (p.done) {
          const { message, logprobs, ...final } = p;
          trace.final = addUp(trace.final, final);
        }
      }
    } catch (e) {
      if (signal.aborted) throw e;
    }
    text = text.trim() || memory.transcript(middle, 3000); // better the ends of it than nothing
    messages.splice(0, Infinity, ...head, ...(kept ? [kept] : []), { role: 'user', content: memory.asNote(text) }, ...tail);
    // The next message of this chat does not have to do it again.
    const last = middle.findLast(m => m[memory.AT])?.[memory.AT];
    if (last && !c.messages.at(-2)?.alone) c.summary = { at: last, text };
    Object.assign(part, { status: 'done', result: text, ms: Math.round(performance.now() - from) });
    send({ type: 'step', index, part });
  }

  // One turn of the model. Returns the tool calls it asked for.
  async round(wish, reply, trace, since, send, signal) {
    // Ollama gives up on a call it cannot read. The model is told, and tries again.
    for (let n = 0; ; n++) {
      try {
        return await this.turn(wish, reply, trace, since, send, signal);
      } catch (e) {
        if (signal.aborted || n === 2 || !wish.tools || !/tool call|invalid character|XML syntax|unexpected end of JSON/i.test(e.message))
          throw e;
        wish.messages.push({
          role: 'user',
          content: `Your last use of a tool could not be read: ${e.message.slice(0, 200)}. Try it once more, with correct JSON.`
        });
      }
    }
  }
  async turn(wish, reply, trace, since, send, signal) {
    const thought = await this.pass(wish, reply, trace, since, send, signal);
    if (Array.isArray(thought)) return thought;
    // It thought for as long as it may. What it has so far goes into the answer, instead of being lost.
    const messages = [
      ...wish.messages,
      {
        role: 'user',
        content: `You have thought about this long enough. These are your last thoughts:\n<thoughts>\n${thought.slice(-8000)}\n</thoughts>\nGive the complete final answer to the task now, in the form that was asked for. Do not think any further.`
      }
    ];
    reply.enough = true;
    const calls = await this.pass({ ...wish, messages, think: false, limit: Infinity }, reply, trace, since, send, signal);
    if (calls.length) wish.messages.splice(0, Infinity, ...messages);
    return calls;
  }
  // One request. Returns the tool calls, or its thoughts when they reached the limit.
  async pass(wish, reply, trace, since, send, signal) {
    const { think, options } = tuning(this.store.settings(), wish.model, wish);
    const all = this.memory(wish.model),
      request = await this.ollama.request({
        ...wish,
        think,
        options,
        odds: this.odds === 'few' ? !!this.watched?.([...this.running].find(([, r]) => r.trace === trace)?.[0]) || 'few' : this.odds,
        context: all,
        keep: this.stays
      });
    const most = Math.min(wish.limit || Infinity, room(request, all)),
      enough = new AbortController();
    trace.request = { ...request, messages: pictures.plain(request.messages) };
    trace.rounds.push(trace.tokens.length);
    send({ type: 'request', request: trace.request, start: trace.tokens.length, toolMs: trace.toolMs });
    const calls = [];
    let phase = wish.think ? 't' : 'a',
      content = '',
      thought = '',
      done = false,
      spent = 0;
    const from = since(),
      stuck = new AbortController();
    let quiet;
    // The first word takes long. When another program holds the card, the user hears that, and which one it is.
    const slow = reply.parts.length
      ? 0
      : setTimeout(
          async () => {
            const w = this.ollama.room?.low
              ? { easy: true, at: this.ollama.room.now }
              : await this.ollama.fit?.crowd(this.ollama).catch(() => null);
            if (w && !content && !thought && !calls.length && !signal.aborted) {
              const tell = more => {
                reply.crowd = { ...w, ...more };
                send({ type: 'crowd', crowd: reply.crowd });
              };
              tell();
              while (w.easy && !done && !content && !thought && !calls.length && !signal.aborted && reply.crowd) {
                const read = await this.ollama.room.reading?.(signal);
                if (read && !content && !thought && !calls.length && reply.crowd) tell({ read });
                await new Promise(ok => setTimeout(ok, 4000));
              }
            }
          },
          this.stall ? this.stall / 6 : 20000
        );
    let silent = 0;
    const heard = () => {
      clearTimeout(quiet);
      if (this.stall)
        quiet = setTimeout(
          () => stuck.abort(),
          (silent = this.ollama.room?.patience(this.stall, !content && !thought && !calls.length) ?? this.stall)
        );
    };
    heard();
    try {
      for await (const part of until(this.ollama.chat(request, AbortSignal.any([signal, enough.signal, stuck.signal])), enough.signal)) {
        heard();
        const text = part.message?.content || '';
        const thinking = part.message?.thinking || '';
        content += text;
        thought += thinking;
        calls.push(...(part.message?.tool_calls || []));
        if (thinking) phase = 't';
        else if (text) phase = 'a';
        // Ollama holds back spaces and line breaks until the next word, so a token
        // can arrive before its text. Only real markers count as control, and
        // everything after a tool marker is the model writing its request.
        const kind = t => {
          if (text || thinking) return phase;
          if (/tool_call/.test(t)) phase = 'u';
          return !t || /^<.+>$/.test(t.trim()) ? 'c' : phase;
        };
        const tokens = part.logprobs
          ? part.logprobs.map(p => [
              p.token,
              kind(p.token),
              since(),
              round(Math.exp(p.logprob)),
              (p.top_logprobs || []).map(a => [a.token, round(Math.exp(a.logprob))])
            ])
          : text || thinking
            ? [[text || thinking, phase, since(), null, []]]
            : [];
        trace.tokens.push(...tokens);
        if (thinking) writePart(reply, 'thinking', thinking, tokens.length, since());
        if (text) writePart(reply, 'text', text, tokens.length, since());
        // The request for a tool, word by word, for the screen only. The finished one comes from Ollama.
        const call =
          phase === 'u' && !text && !thinking
            ? tokens
                .map(t => t[0])
                .filter(t => !/tool_call/.test(t))
                .join('')
            : '';
        if (call) reply.writing = (reply.writing || '') + call;
        if (tokens.length || text || thinking)
          send({
            type: 'delta',
            ...(call ? { call } : {}),
            text,
            thinking,
            tokens,
            count: tokens.length,
            total: trace.tokens.length,
            size: reply.content.length + reply.thinking.length,
            at: since()
          });
        if (
          thinking &&
          wish.limit !== Infinity &&
          (spent += Math.max(tokens.length, this.odds ? 0 : Math.round(thinking.length / 4))) >= most &&
          !content &&
          !calls.length
        ) {
          // Ollama reports numbers only for a request that ends by itself, so these are counted here.
          trace.final = addUp(trace.final, {
            eval_count: trace.tokens.length - trace.rounds.at(-1),
            eval_duration: Math.round((since() - from) * 1e6)
          });
          enough.abort();
          return thought;
        }
        if (part.done) {
          done = true;
          const { message, logprobs, ...final } = part;
          trace.final = addUp(trace.final, final);
          if (part.done_reason === 'length') reply.cut = true;
        }
      }
    } catch (e) {
      if (!stuck.signal.aborted || signal.aborted) throw e;
      this.ollama.unload([wish.model]).catch(() => {});
      reply.stuck = true;
      throw new Error(
        `${wish.model} got stuck: it said nothing for ${silent < 180000 ? `${Math.round(silent / 1000)} seconds` : `${Math.round(silent / 60000)} minutes`}. The graphics memory is probably full, for example because a game is open. Pick a smaller model or free the memory, then answer again.`
      );
    } finally {
      clearTimeout(quiet);
      clearTimeout(slow);
      delete reply.writing;
      delete reply.crowd;
    }
    if (!done) throw new Error('The model stopped in the middle of its reply.');
    if (!calls.length && wish.tools) {
      // some models write a call as text
      const said = spoken(
          content,
          wish.tools.map(t => t.function.name)
        ),
        cut = content.length - said.rest.length,
        index = reply.parts.findLastIndex(p => p.kind === 'text'),
        part = reply.parts[index];
      if (said.calls.length && part?.text.length >= cut) {
        calls.push(...said.calls);
        content = said.rest;
        part.text = part.text.slice(0, -cut);
        reply.content = reply.content.slice(0, -cut);
        send({ type: 'step', index, part, content: reply.content });
      }
    }
    if (calls.length) wish.messages.push({ role: 'assistant', content, thinking: thought || undefined, tool_calls: calls });
    return calls;
  }

  // An answer that somebody else gives, such as Claude, with the tools of this toolbox and on the page of this chat.
  // run({ task, system, tools, use, signal, on }) does it and returns { text, limit, error }.
  async lend(c, text, toolbox, ready, run) {
    c.messages.push({ role: 'user', content: text, at: Date.now(), alone: true });
    const was = this.toolbox;
    this.toolbox = toolbox;
    try {
      return await this.guest(c, text, () => toolbox.prepare({ can: true }), ready, run);
    } finally {
      this.toolbox = was;
    }
  }
  async guest(c, task, make, ready, run) {
    const ctrl = new AbortController(),
      { signal } = ctrl,
      reply = { id: crypto.randomUUID(), role: 'assistant', content: '', thinking: '', parts: [], model: 'Claude', at: Date.now() },
      trace = {
        id: reply.id,
        model: 'Claude',
        startedAt: Date.now(),
        request: null,
        tokens: [],
        rounds: [],
        toolMs: 0,
        final: null,
        network: []
      };
    c.messages.push(reply);
    const live = {
      ctrl,
      model: 'Claude',
      trace,
      waiting: false,
      extra: 0,
      pause: async work => {
        live.waiting = true;
        try {
          return await work();
        } finally {
          live.waiting = false;
        }
      }
    };
    this.running.set(c.id, live);
    c.updatedAt = Date.now();
    this.store.save(c);
    const send = e => this.emit({ id: c.id, reply: reply.id, ...e }),
      add = kind => t => {
        live.extra++;
        if (!t) return;
        /* thoughts of Claude can come without words */ writePart(reply, kind, t, 0, Date.now() - reply.at);
        send({
          type: 'delta',
          text: kind === 'text' ? t : '',
          thinking: kind === 'thinking' ? t : '',
          tokens: [],
          count: 0,
          total: 0,
          size: reply.content.length + reply.thinking.length,
          at: Date.now() - reply.at
        });
      };
    let r = {};
    try {
      const box = await make();
      if (box.plan) reply.plan = true;
      Object.assign(box, { pause: live.pause, chat: c });
      ready?.(box);
      r = await run({
        task,
        system: box.system,
        turns: box.rounds,
        signal,
        tools: box.specs.map(s => ({ name: s.function.name, description: s.function.description, inputSchema: s.function.parameters })),
        on: {
          text: add('text'),
          thought: add('thinking'),
          sign: () => {
            live.extra++;
          }
        },
        use: async (name, args) => {
          if (signal.aborted) throw new Error('It was stopped.');
          const said = await this.step(c, reply, box, { function: { name, arguments: args } }, send, signal);
          return [said, ...(box.news?.() || [])].join('\n\n');
        }
      });
    } catch (e) {
      r = { error: e.message };
    }
    if (signal.aborted) reply.stopped = true;
    if (r.text) reply.content = r.text;
    else if (r.limit || r.error) reply.content = '';
    for (const p of reply.parts) if (p.kind === 'tool' && /asking|running/.test(p.status)) p.status = 'stopped';
    reply.stats = { totalMs: Date.now() - reply.at };
    this.running.delete(c.id);
    c.updatedAt = Date.now();
    return (this.store.save(c), { ...r, reply });
  }
  // The user picked Claude for this answer. claude: { run }, their own Claude Code, see lib/claude.js.
  async byClaude(c, web, effort) {
    const project = this.toolbox.projects?.list().find(p => p.id === c.project),
      own = project?.claude || {},
      said = c.messages.filter(m => m.role === 'user').map(m => m.content),
      old = c.claude;
    // One conversation of Claude Code in the folder of the project, so Claude knows it and the user can go on with it there. After a change further up it begins anew.
    const at = old ? c.messages.findIndex(m => m.id === old.last) : -1,
      begin = {
        id: crypto.randomUUID(),
        folder: project && fs.existsSync(project.folder) ? project.folder : path.join(this.store.root, 'claude-chats'),
        name: c.title
      };
    fs.mkdirSync(begin.folder, { recursive: true });
    let session = at >= 0 && old.folder === begin.folder ? { ...begin, id: old.session, goesOn: true } : begin;
    const r = await this.guest(
        c,
        passed(c, session.goesOn ? at : -1),
        () => this.toolbox.prepare({ ...web, can: true, said, claude: true }),
        null,
        async w => {
          const go = more => this.claude.run({ ...w, limit: own.limit, model: own.model, effort, session, ...more }),
            r = await go();
          if (!r.gone) return r;
          session = begin;
          return go({ task: passed({ messages: c.messages.slice(0, -1) }) });
        }
      ),
      { reply } = r;
    if (reply.content && !reply.stopped && !r.limit && !r.error) c.claude = { session: session.id, folder: session.folder, last: reply.id };
    if (r.limit) reply.error = `${r.limit}, so it was not asked. Choose a model on this PC next to the send button to go on now.`;
    else if (r.error && !reply.stopped) reply.error = r.error;
    else if (r.cut) reply.cut = true;
    if (this.store.has(c.id)) this.store.save(c);
    this.emit({ type: 'done', id: c.id, reply, claude: c.claude, final: null, endedMs: reply.stats.totalMs, toolMs: 0 });
  }
  // To a conversation the user has in Claude Code. No model answers: the message waits there, and the answer comes back by itself. See lib/feed.js
  toTalk(c, session) {
    const last = c.messages.at(-1);
    last.to = session;
    last.at = Date.now();
    Object.assign(c, { shared: true, updatedAt: last.at });
    this.store.save(c);
    this.emit({ type: 'heard', ids: [] });
  }
  // What Claude Code answered from its own window, left by the connector. Returns the chats it went into.
  receive() {
    const out = [];
    for (const a of answers(this.store.root)) {
      const c = this.store.get(a.chat);
      if (c && this.running.has(c.id)) continue;
      if (c) {
        this.rejoin(c);
        const at = Math.max(a.at, (c.messages.at(-1)?.at || 0) + 1);
        c.messages.push({
          id: crypto.randomUUID(),
          role: 'assistant',
          content: a.text,
          thinking: '',
          parts: [{ kind: 'text', text: a.text }],
          model: 'Claude',
          at,
          sent: true
        });
        c.updatedAt = at;
        this.store.save(c);
        out.push(c);
      }
      fs.rmSync(a.file, { force: true });
    }
    return out;
  }

  // One tool call, from the model's wish to the text it gets back.
  async step(c, reply, box, call, send, signal) {
    const name = box?.offered.has(call.function.name) ? call.function.name : meant(call.function.name, [...(box?.offered.keys() || [])]),
      tool = box?.offered.get(name);
    const right = tool ? fit(call.function.arguments, tool.spec?.function.parameters) : { args: call.function.arguments || {} },
      args = right.args;
    if (tool) Object.assign(call.function, { name, arguments: args }); // so the model sees the right form when it looks back
    const part = {
      kind: 'tool',
      id: crypto.randomUUID(),
      tool: tool?.tool?.title || tool?.tool?.annotations?.title || tool?.tool?.name || call.function.name,
      server: tool?.server,
      type: tool?.kind,
      args,
      status: 'running'
    };
    const index = reply.parts.push(part) - 1;
    const show = change => {
      Object.assign(part, change);
      send({ type: 'step', index, part });
    };
    if (!tool) {
      show({ status: 'failed', result: `There is no such tool. There are: ${[...(box?.offered.keys() || [])].join(', ') || 'none'}.` });
      return part.result;
    }
    if (right.problem) {
      show({ status: 'failed', result: right.problem });
      return part.result;
    }
    const chat = {
      private: !!c.private,
      web: !!c.web,
      seen: url =>
        c.messages.some(m =>
          mentions(
            m.role === 'user'
              ? m.content
              : (m.parts || [])
                  .filter(p => p.kind === 'tool' && p.type === 'web' && p.status === 'done')
                  .map(p => p.result)
                  .join('\n'),
            url
          )
        )
    };
    const verdict = this.toolbox.judge(tool, args, chat);
    if (verdict.no) {
      show({ status: 'refused', result: verdict.no });
      return `Refused: ${verdict.no}`;
    }
    if (verdict.ask) {
      show({ status: 'asking', why: verdict.ask, always: !!verdict.always });
      // Nobody else has to wait while the user makes up their mind.
      const answer = await this.running.get(c.id).pause(() =>
        new Promise((ok, stop) => {
          this.asking.set(part.id, ok);
          signal.addEventListener('abort', () => stop(new Error('stopped')), { once: true });
        }).finally(() => this.asking.delete(part.id))
      );
      if (answer !== 'once' && !(answer === 'always' && verdict.always)) {
        show({ status: 'denied', result: '' });
        return 'The user said no to this. Do not try it again. Continue without it.';
      }
      if (answer === 'always') this.toolbox.allowAlways(tool, args);
      part.approved = true;
    }
    // Set before the call, so even a failed one counts.
    if (/^(connector|files|edit|command|server|serving|claude)$/.test(tool.kind)) c.private = true;
    if (/^(web|find)$/.test(tool.kind)) c.web = true;
    show({ status: 'running' });
    const from = performance.now();
    try {
      Object.assign(box, { step: part.id, changes: null, app: null, link: null, pictures: null, files: null });
      const result = await this.toolbox.perform(tool, args, box, signal);
      show({
        status: 'done',
        result: box.brief ? bothEnds(result, box.brief) : result,
        ...(box.changes ? { changes: box.changes } : {}),
        ...(box.app ? { app: box.app } : {}),
        ...(box.link ? { job: box.link } : {}),
        ...(box.pictures ? { pictures: box.pictures } : {}),
        ...(box.files ? { files: box.files } : {}),
        ms: Math.round(performance.now() - from)
      });
      return result;
    } catch (e) {
      if (signal.aborted) throw e;
      show({ status: 'failed', result: String(e.message).slice(0, 500), ms: Math.round(performance.now() - from) });
      return `It did not work: ${part.result}`;
    }
  }
}

// The versions of a message with one more: what it was until now, and everything after it.
function later(messages, next) {
  const { versions = [null], version = 0, ...first } = messages[0];
  versions[version] = [first, ...messages.slice(1)];
  return [...versions, next];
}

// How many tokens may go to thinking, so that a quarter of the memory is left for the answer.
// Text is about three characters to a token, a little less for code.
function room(request, context) {
  if (!context) return Infinity;
  return Math.max(
    ENOUGH,
    Math.floor(
      context * 0.75 - (request.messages.reduce((n, m) => n + weight(m.content || ''), 0) + JSON.stringify(request.tools || '').length) / 3
    )
  );
}
async function* until(stream, signal) {
  try {
    yield* stream;
  } catch (e) {
    if (!signal.aborted) throw e;
  }
}

// Earlier messages for the model. Thinking is left out, and only the latest
// reply keeps what its tools returned, shortened, so follow-up questions work.
// A chat as Claude gets it: it starts anew each time, so what was said before comes along, the latest in full.
// after: the place of Claude's last answer, when it still knows everything up to there.
function passed(c, after = -1) {
  const list = c.messages.slice(after + 1).filter(m => m.content),
    last = list.pop(),
    lines = [];
  let room = 40000;
  if (!last) return '';
  for (const m of list.toReversed()) {
    const t = `${m.role === 'user' ? 'User' : m.model === 'Claude' ? 'You' : m.model}: ${bothEnds(withFiles(m), 6000)}`;
    if (t.length > room) break;
    room -= t.length;
    lines.unshift(t);
  }
  return [
    lines.length && `${after < 0 ? 'This chat so far' : 'Since your last answer'}:\n\n${lines.join('\n\n')}\n\nThe user now writes:`,
    withFiles(last),
    last.pictures?.length && '[A picture belongs to this message, and you cannot see it from here. Say so if it matters]'
  ]
    .filter(Boolean)
    .join('\n\n');
}
function history(c) {
  let list = c.messages;
  if (list.at(-1)?.alone) list = list.slice(-1); // a job for Claude does not need the parts before it
  // What was summarised before is not read again.
  const known = c.summary && !list[0]?.alone ? list.findIndex(m => m.at === c.summary.at) : -1;
  if (known >= 0 && known < list.length - 1)
    return [{ role: 'user', content: memory.asNote(c.summary.text), [memory.AT]: c.summary.at }, ...plain(list.slice(known + 1))];
  return plain(list);
}
function plain(list) {
  const latest = list.findLast(m => m.role === 'assistant');
  return list.flatMap(m => {
    if (m !== latest || !m.parts?.some(p => p.kind === 'tool' && p.status === 'done'))
      return m.content ? [{ role: m.role, content: withFiles(m), ...(m.pictures ? { pictures: m.pictures } : {}), [memory.AT]: m.at }] : [];
    const out = [];
    for (const p of m.parts)
      if (p.kind === 'tool' && p.status === 'done' && p.type !== 'memory')
        out.push(
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              { function: { name: p.type === 'connector' ? `${p.server}__${p.tool}`.replace(/[^\w-]/g, '_') : p.tool, arguments: p.args } }
            ]
          },
          { role: 'tool', tool_name: p.tool, content: bothEnds(p.result, 2500), ...(p.pictures ? { pictures: p.pictures } : {}) }
        );
    if (m.content) out.push({ role: 'assistant', content: m.content, [memory.AT]: m.at });
    return out;
  });
}

const withFiles = m =>
  m.files ? m.files.map(f => `<file path="${f.label || f.path}">\n${f.text}\n</file>\n\n`).join('') + m.content : m.content;

// Whether the address stands in the text exactly as written, not as the start of a longer one.
function mentions(text, url) {
  const forms = [url, url.replace(/\/$/, '')];
  return forms.some(u => {
    for (let i = text.indexOf(u); i >= 0; i = text.indexOf(u, i + 1))
      if (!/[\w\-/?=&%#~+]/.test(text[i + u.length] || '') || text.slice(i + u.length).match(/^\/(?![\w\-?=&%#~+])/)) return true;
    return false;
  });
}

// The numbers of all rounds together. The context is what the last round used.
function addUp(a, b) {
  const sum = { ...b, context: (b.prompt_eval_count || 0) + (b.eval_count || 0), rounds: (a?.rounds || 0) + 1 };
  if (a)
    for (const k of [
      'total_duration',
      'load_duration',
      'prompt_eval_count',
      'prompt_eval_cached_count',
      'prompt_eval_duration',
      'eval_count',
      'eval_duration'
    ])
      if (a[k] != null || b[k] != null) sum[k] = (a[k] || 0) + (b[k] || 0);
  return sum;
}

function titleFrom(text) {
  const line = text
    .split('\n')
    .find(l => l.trim())
    .trim()
    .replace(/\s+/g, ' ');
  if (line.length <= 48) return line;
  return line.slice(0, 48).replace(/\s+\S*$/, '') + '…';
}

module.exports = { Chats, titleFrom, mentions };
