// Starts the hidden browser (reader.js) when a page is needed, talks to it, and
// lets it go when nothing was asked for a while. It works the same from the app
// and from the jobs of Claude, which have no window of their own.
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const IDLE = 45000,
  LONG = 40000,
  root = path.join(__dirname, '..');
// RemAI.exe itself, also when it runs as plain Node for Claude. From source, also for Claude, it is the electron of the project.
function program() {
  if (process.versions.electron)
    return fs.existsSync(path.join(root, 'node_modules', 'electron')) && !/RemAI\.exe$/i.test(process.execPath)
      ? [process.execPath, root]
      : [process.execPath];
  return [require('electron'), root];
}

class Browser {
  constructor() {
    this.waiting = new Map();
    this.n = 0;
  }
  async start() {
    const name = '\\\\.\\pipe\\remai-reader-' + crypto.randomBytes(16).toString('hex'),
      [file, ...args] = program(),
      { ELECTRON_RUN_AS_NODE, ...env } = process.env;
    const server = net.createServer();
    await new Promise((ok, no) => {
      server.once('error', no);
      server.listen(name, ok);
    });
    const child = spawn(file, [...args, '--reader=' + name], { env, windowsHide: true, stdio: 'ignore' });
    child.unref();
    const s = await new Promise((ok, no) => {
      const late = setTimeout(() => no(new Error('The hidden browser did not start.')), 20000);
      late.unref?.();
      server.once('connection', c => {
        clearTimeout(late);
        ok(c);
      });
      child.once('error', no);
      child.once('exit', () => no(new Error('The hidden browser did not start.')));
    })
      .catch(e => {
        child.kill();
        throw e;
      })
      .finally(() => server.close());
    let rest = '';
    s.setEncoding('utf8');
    s.unref();
    s.on('data', t => {
      rest += t;
      const lines = rest.split('\n');
      rest = lines.pop();
      for (const l of lines) {
        const m = JSON.parse(l),
          w = this.waiting.get(m.id);
        this.waiting.delete(m.id);
        if (w) m.no ? w.no(new Error(m.no)) : w.ok(m.r);
      }
    });
    const gone = () => {
      this.ready = null;
      for (const w of this.waiting.values()) w.no(new Error('The hidden browser closed.'));
      this.waiting.clear();
    };
    s.on('close', gone);
    s.on('error', gone);
    return s;
  }
  async ask(wish, signal) {
    clearTimeout(this.idle);
    this.ready ||= this.start().catch(e => {
      this.ready = null;
      throw e;
    });
    const s = await this.ready,
      id = ++this.n;
    if (signal?.aborted) throw new Error('stopped');
    try {
      return await new Promise((ok, no) => {
        const late = setTimeout(() => {
          no(new Error('The page took too long.'));
          this.close();
        }, LONG); // a page that hangs takes the browser with it
        const end = f => v => {
            clearTimeout(late);
            signal?.removeEventListener('abort', stop);
            f(v);
          },
          stop = () => {
            this.waiting.delete(id);
            end(no)(new Error('stopped'));
          };
        signal?.addEventListener('abort', stop, { once: true });
        this.waiting.set(id, { ok: end(ok), no: end(no) });
        s.write(JSON.stringify({ ...wish, id }) + '\n');
      });
    } finally {
      if (!this.waiting.size) {
        this.idle = setTimeout(() => this.close(), IDLE);
        this.idle.unref?.();
      }
    }
  }
  read(url, signal) {
    return this.ask({ url, kind: 'page' }, signal);
  }
  search(url, signal) {
    return this.ask({ url, kind: 'search' }, signal);
  }
  close() {
    clearTimeout(this.idle);
    this.ready?.then(
      s => s.destroy(),
      () => {}
    );
    this.ready = null;
  }
}
module.exports = { Browser };
