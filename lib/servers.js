// Programs of a project that keep running, such as npm run dev, so that their
// page can be seen in the split screen. One for each project. They end when the
// user stops them and when RemAI closes.
const net = require('net');
const { shell } = require('./run');

const WAIT = +process.env.REMAI_SERVER || 60000;
const plain = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd();
const ADDRESS = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})(\/[^\s"'<>)]*)?/i;
const PORT = /\b(?:port|listening (?:on|at)|localhost:)\D{0,12}(\d{4,5})\b/i;
const answers = port =>
  Promise.any(
    ['127.0.0.1', '::1'].map(
      host =>
        new Promise((ok, no) => {
          const s = net.connect({ port, host });
          s.setTimeout(700, () => {
            s.destroy();
            no();
          });
          s.on('connect', () => {
            s.destroy();
            ok(true);
          });
          s.on('error', no);
        })
    )
  ).catch(() => false);
// Only pages on this PC open in the split screen.
function local(text) {
  text = String(text || '').trim();
  if (/^\d{2,5}$/.test(text)) text = 'localhost:' + text;
  if (!/^https?:\/\//i.test(text)) text = 'http://' + text;
  let u;
  try {
    u = new URL(text);
  } catch {
    return '';
  }
  if (u.hostname === '0.0.0.0' || u.hostname === '[::1]' || u.hostname === '[::]') u.hostname = 'localhost';
  return /^(localhost|127\.0\.0\.1)$/.test(u.hostname) && !u.username && !u.password ? u.href : '';
}

class Servers {
  constructor(changed = () => {}) {
    this.all = new Map();
    this.changed = changed;
  } // project id -> { command, url, lines, stop, over }
  list() {
    return [...this.all].map(([project, s]) => ({ project, command: s.command, url: s.url, over: !!s.over }));
  }
  said(project, most = 3000) {
    const s = this.all.get(project);
    return s ? s.lines.join('\n').slice(-most) : '';
  }

  // Starts it and waits until its page answers. Returns { url, text }.
  async start(project, folder, command, signal) {
    await this.stop(project);
    const ctrl = new AbortController(),
      s = { command, url: '', lines: [], over: false, stop: () => ctrl.abort() };
    let port = 0,
      path = '',
      guess = 0,
      code = null;
    s.done = shell(command, {
      cwd: folder,
      bare: true,
      signal: ctrl.signal,
      line: l => {
        l = plain(l);
        s.lines.push(l);
        if (s.lines.length > 400) s.lines.shift();
        const a = ADDRESS.exec(l);
        if (a && !port) {
          port = +a[1];
          path = a[2] || '/';
        } else if (!guess) guess = +(PORT.exec(l)?.[1] || 0);
      }
    })
      .then(
        r => {
          code = r.code;
        },
        () => {}
      )
      .then(() => {
        s.over = true;
        this.changed();
      });
    this.all.set(project, s);
    for (const until = Date.now() + WAIT; Date.now() < until && !s.over;) {
      if (signal?.aborted) {
        await this.stop(project);
        throw new Error('stopped');
      }
      if (port || guess)
        if (await answers(port || guess)) {
          s.url = local(`localhost:${port || guess}${path}`);
          break;
        }
      await new Promise(r => setTimeout(r, 200));
    }
    this.changed();
    const tail = s.lines.join('\n').trim().slice(-2500) || 'It said nothing.';
    if (s.over) {
      this.all.delete(project);
      throw new Error(
        `It ended by itself${code == null ? '' : ` with ${code === 0 ? 'no error' : `error ${code}`}`}, so there is nothing to show.\n${tail}`
      );
    }
    if (!s.url)
      return { url: '', text: `It is running, but no page answered within ${Math.round(WAIT / 1000)} seconds. It said:\n${tail}` };
    return {
      url: s.url,
      text: `It runs at ${s.url}, and the user sees the page next to the chat. It goes on until the user stops it or RemAI closes. It said:\n${tail}`
    };
  }
  async stop(project) {
    const s = this.all.get(project);
    if (!s) return false;
    this.all.delete(project);
    s.stop();
    await Promise.race([s.done, new Promise(r => setTimeout(r, 4000))]);
    this.changed();
    return true;
  }
  stopAll() {
    return Promise.all([...this.all.keys()].map(p => this.stop(p)));
  }
}
module.exports = { Servers, local };
