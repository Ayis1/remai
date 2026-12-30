// @ts-check
// One line for the graphics card. The app and every job of every Claude session
// are separate programs, and the card holds one model at a time, so whoever
// wants to use it takes a ticket: a file whose name says when it was asked for.
// The first ticket takes the turn. The turn is a named pipe, because Windows
// gives a pipe to one program only and takes it back when that program ends,
// however it ends.
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { change, patient } = require('./files');

const FRESH = 8000; // a ticket that was not touched for this long belongs to a program that is gone
const nap = ms => new Promise(r => setTimeout(r, ms));
const address = name => `\\\\.\\pipe\\remai-${crypto.createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 24)}`;

// Takes a name nobody else on this PC can have at the same time. Returns a way to give it back, or null.
const hold = name =>
  new Promise((ok, no) => {
    const server = net.createServer(s => s.destroy());
    server.once('error', (/** @type {NodeJS.ErrnoException} */ e) => (e.code === 'EADDRINUSE' || e.code === 'EACCES' ? ok(null) : no(e)));
    server.listen(address(name), () => {
      server.unref();
      ok(() => new Promise(done => server.close(done)));
    });
  });
const held = name =>
  new Promise(ok => {
    const s = net.connect(address(name));
    s.once('connect', () => {
      s.destroy();
      ok(true);
    });
    s.once('error', (/** @type {NodeJS.ErrnoException} */ e) => ok(e.code !== 'ENOENT'));
  });

const HEAD = /^(\d)-(\d+)-(.+)$/;
class Line {
  constructor(root) {
    this.file = path.join(root, 'queue.json');
    this.slept = 0;
    this.dir = path.join(root, 'line');
    this.name = 'turn ' + path.resolve(root);
    fs.mkdirSync(this.dir, { recursive: true });
  }

  // What the user said about the line in the app: { paused, order: { id: place } }.
  plan() {
    try {
      return { order: {}, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch {
      return { order: {} };
    }
  }
  get paused() {
    return !!this.plan().paused;
  }
  pause(on) {
    change(this.file, plan => ({ order: {}, ...plan, paused: on ? Date.now() : undefined }));
  }
  // Puts a waiting job before another one, or at the end. The jobs that wait get new places, one after another, and a new job still comes after them.
  move(id, before) {
    change(this.file, kept => {
      const plan = { order: {}, ...kept },
        all = this.waiting(plan).filter(t => t.rank === 1),
        rest = all.filter(t => t.id !== id);
      if (rest.length === all.length) return;
      const at = before ? rest.findIndex(t => t.id === before) : rest.length;
      if (at < 0) return;
      const from = Math.min(...all.map(t => t.at)),
        now = [...rest.slice(0, at), all.find(t => t.id === id), ...rest.slice(at)];
      return {
        ...plan,
        order: {
          ...Object.fromEntries(Object.entries(plan.order).filter(([, t]) => Date.now() - t < 7 * 864e5)),
          ...Object.fromEntries(now.map((t, i) => [t.id, from + i]))
        }
      };
    });
  }
  // Everyone in the line, who goes first in front.
  waiting(plan = this.plan()) {
    const now = Date.now(),
      out = [];
    for (const f of fs.readdirSync(this.dir)) {
      const m = HEAD.exec(f);
      if (!m) continue;
      let at;
      try {
        at = fs.statSync(path.join(this.dir, f)).mtimeMs;
      } catch {
        continue;
      }
      if (now - at < FRESH) out.push({ file: f, rank: +m[1], id: m[3], at: plan.order[m[3]] ?? +m[2] });
      else if (now - at > 10 * FRESH) fs.rmSync(path.join(this.dir, f), { force: true });
    }
    return out.sort((a, b) => a.rank - b.rank || a.at - b.at || (a.file < b.file ? -1 : 1));
  }
  // What the user asks for in the app goes before jobs (rank 0 before 1), and then who asked first. Paused, only the user's own chats go on.
  first() {
    const plan = this.plan(),
      t = this.waiting(plan).find(t => !plan.paused || t.rank === 0);
    return t ? t.file : null;
  }
  /** @param {{ at?: number, id?: string, rank?: number }} how */
  ticket({ rank = 1, at = Date.now(), id = crypto.randomUUID() }) {
    return path.join(this.dir, `${rank}-${String(at).padStart(14, '0')}-${id}`);
  }
  // Keeps a place for a program that is still starting, so that it does not lose it to a faster one.
  reserve(o) {
    fs.writeFileSync(this.ticket(o), '');
  }
  drop(o) {
    fs.rmSync(this.ticket(o), { force: true });
  }
  // Resolves when it is this one's turn, with a way to end the turn. Throws when `signal` stops the waiting.
  /** @param {{ signal?: AbortSignal, rank?: number, at?: number, id?: string }} [how] */
  async take({ signal, ...o } = {}) {
    const file = this.ticket(o),
      ticket = path.basename(file);
    const touch = () => patient(() => fs.writeFileSync(file, ''));
    touch();
    const beat = setInterval(() => {
      try {
        touch();
      } catch {
        /* the next one tries again */
      }
    }, FRESH / 4);
    try {
      for (;;) {
        if (signal?.aborted) throw new Error('stopped');
        if (this.first() === ticket) {
          const end = await hold(this.name);
          if (end) return end;
        }
        const from = Date.now(),
          still = o.rank !== 0 && this.paused;
        await nap(150);
        if (still) this.slept += Date.now() - from;
      }
    } finally {
      clearInterval(beat);
      fs.rmSync(file, { force: true });
    }
  }
  // For the app: chats that answer at the same time share one turn.
  /** @param {{ signal?: AbortSignal }} [how] */
  async together({ signal } = {}) {
    const g = (this.group ||= { n: 0, ctrl: new AbortController() });
    g.turn ||= this.take({ rank: 0, signal: g.ctrl.signal });
    g.n++;
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      if (--g.n === 0) {
        if (this.group === g) this.group = null;
        g.ctrl.abort();
        g.turn.then(
          end => end(),
          () => {}
        );
      }
    };
    try {
      await Promise.race([
        g.turn,
        new Promise((_, no) => {
          const stop = () => no(new Error('stopped'));
          if (signal?.aborted) stop();
          signal?.addEventListener('abort', stop, { once: true });
        })
      ]);
      return leave;
    } catch (e) {
      leave();
      throw e;
    }
  }
  // Whether a job has to let go between two steps: a chat of the user waits, which goes before any job, or the user paused the line.
  chatWaits() {
    return this.paused || !!this.first()?.startsWith('0-');
  }
  // Whether another program uses the card now.
  async busy() {
    return !this.group && (await held(this.name));
  }
}
module.exports = { Line, hold, held };
