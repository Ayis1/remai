// Connectors are MCP servers, the same kind Claude uses: a program on this PC
// or an https address. The list holds secrets, so it is saved encrypted for
// this Windows account.
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Client, StreamableHTTPClientTransport, UnauthorizedError } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');

const { keyOf } = require('./files');
const network = require('./network');
const made = require('./made');

const TIMEOUT = 60000;

class Connectors {
  // vault: { seal(text) -> text, open(text) -> text }, openUrl(url), changed()
  // files: where connectors that are programs save what they make, each in a folder of its own
  constructor(root, { vault, openUrl, changed, files = path.join(root, 'files') }) {
    this.file = path.join(root, 'connectors.dat');
    this.madeDir = path.join(root, 'made'); // connectors put together in RemAI
    Object.assign(this, { vault, openUrl, changed, files });
    this.live = new Map(); // name -> { client, tools, state, problem }
    try {
      this.saved = JSON.parse(vault.open(fs.readFileSync(this.file, 'utf8')));
    } catch {
      this.saved = {};
    }
  }
  save() {
    fs.writeFileSync(this.file, this.vault.seal(JSON.stringify(this.saved)));
    this.changed();
  }

  // The folder a program works in. Without one of its own it would save into the folder of RemAI, which every update replaces.
  folder(name) {
    const c = this.saved[name];
    return c?.command && !c.own && !c.made ? path.join(this.files, clean(name)) : '';
  }

  // What the interface may know. Secrets stay here.
  list() {
    return Object.entries(this.saved).map(([name, c]) => {
      const l = this.live.get(name);
      return {
        name,
        on: c.on !== false,
        where: c.own
          ? 'Comes with RemAI'
          : c.made
            ? `Made in RemAI, talks to ${new URL(c.made).host}`
            : c.url || [c.command, ...(c.args || [])].join(' '),
        local: !c.url,
        own: !!c.own,
        state: c.on === false ? 'off' : l?.state || 'idle',
        problem: l?.problem || '',
        tools: (l?.tools || []).map(t => ({
          name: t.name,
          title: t.title || t.annotations?.title || t.name,
          readOnly: !!t.annotations?.readOnlyHint,
          key: keyOf(name, t)
        }))
      };
    });
  }

  // Reads an address, a command line, or a config block copied from Claude.
  static parse(name, text) {
    text = text.trim();
    if (/^"[^"]+"\s*:\s*\{/.test(text)) text = `{${text.replace(/,$/, '')}}`; // a part of a list, without the braces around it
    if (text.startsWith('{')) {
      const data = JSON.parse(text);
      const servers = data.mcpServers || data.servers || data;
      return Object.fromEntries(
        Object.entries(servers).map(([n, c]) => [
          clean(n),
          check({ command: c.command, args: c.args, env: c.env, url: c.url, headers: c.headers })
        ])
      );
    }
    if (/^https?:\/\//i.test(text))
      return { [clean(name || new URL(text).hostname.replace(/^(mcp|www)\./, '').split('.')[0])]: check({ url: text }) };
    const [command, ...args] = (text.match(/"[^"]*"|\S+/g) || []).map(p => p.replace(/^"|"$/g, ''));
    return { [clean(name || path.parse(args.findLast(a => !a.startsWith('-')) || command || '').name)]: check({ command, args }) };
  }
  add(servers) {
    for (const [name, c] of Object.entries(servers)) {
      if (this.saved[name]) throw new Error(`There is already a connector called ${name}.`);
      this.saved[name] = c;
    }
    this.save();
    return Promise.all(Object.keys(servers).map(n => this.connect(n, true)));
  }
  // Whether one is here with exactly this setup.
  same(name, c) {
    const s = this.saved[name],
      bare = x => JSON.stringify([x.url || '', x.command || '', x.args || [], x.env || {}, x.headers || {}]);
    return !!s && bare(s) === bare(c);
  }
  // One that comes with RemAI.
  addOwn(name) {
    if (!['unreal'].includes(name)) throw new Error('There is no such connector.');
    return this.add({ [name]: { own: name } });
  }
  // One Claude already uses on this PC, with the same setup.
  addFromClaude(name, setup) {
    return this.add({ [clean(name)]: check(setup) });
  }
  // One put together in RemAI: the description goes in a file, the key with the other secrets.
  addMade(draft, key) {
    const m = made.check(draft);
    if (this.saved[m.name]) throw new Error(`There is already a connector called ${m.name}.`);
    fs.mkdirSync(this.madeDir, { recursive: true });
    fs.writeFileSync(path.join(this.madeDir, m.name + '.json'), JSON.stringify(m, null, 2));
    return this.add({ [m.name]: { made: m.base, env: key ? { CONNECTOR_KEY: String(key).trim() } : {} } });
  }
  async remove(name) {
    await this.disconnect(name);
    if (this.saved[name]?.made) fs.rmSync(path.join(this.madeDir, name + '.json'), { force: true });
    delete this.saved[name];
    this.save();
  }
  async toggle(name, on) {
    this.saved[name].on = on;
    if (!on) await this.disconnect(name);
    this.save();
    if (on) await this.connect(name);
  }

  // signIn: may open the browser. Otherwise a server that wants it just says so.
  async connect(name, signIn = false) {
    const c = this.saved[name];
    if (!c || c.on === false) return;
    const now = this.live.get(name);
    if (now?.state === 'ready') return;
    if (now?.state === 'connecting') return now.busy;
    const entry = { state: 'connecting', tools: [] };
    this.live.set(name, entry);
    this.changed();
    entry.busy = this.open(name, c, entry, signIn)
      .catch(e => {
        entry.state = e instanceof UnauthorizedError ? 'sign-in' : 'failed';
        entry.problem = entry.state === 'failed' ? short(e.message) : '';
        entry.client?.close().catch(() => {});
      })
      .then(() => {
        entry.busy = null;
        this.changed();
      });
    return entry.busy;
  }

  async open(name, c, entry, signIn) {
    const fresh = () => {
      entry.client = new Client({ name: 'RemAI', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
      entry.client.onclose = () => {
        if (this.live.get(name) === entry && entry.state === 'ready') {
          entry.state = 'idle';
          entry.tools = [];
          this.changed();
        }
      };
      return entry.client;
    };
    if (c.url) {
      const door = signIn ? await doorbell() : null;
      const auth = new SignIn(this, c, door, this.openUrl);
      const transport = () =>
        new StreamableHTTPClientTransport(new URL(c.url), {
          authProvider: auth,
          requestInit: { headers: c.headers || {} },
          fetch: network.as(`Connector ${name}`)
        });
      try {
        const first = transport();
        try {
          await fresh().connect(first, { timeout: TIMEOUT });
        } catch (e) {
          if (!(e instanceof UnauthorizedError) || !door || !auth.asked) throw e;
          entry.state = 'connecting';
          await first.finishAuth(await door.answer(auth.secret));
          await fresh().connect(transport(), { timeout: TIMEOUT });
        }
      } finally {
        door?.close();
      }
    } else {
      const place = this.folder(name);
      if (place) fs.mkdirSync(place, { recursive: true });
      // The SDK passes on only basic variables such as PATH, plus those listed here.
      const inside = (file, arg) => ({
        command: process.execPath,
        args: [path.join(__dirname, '..', 'bridge', file), arg],
        env: {
          ...c.env,
          ELECTRON_RUN_AS_NODE: '1',
          ...(process.env.REMAI_UNREAL_PORT ? { REMAI_UNREAL_PORT: process.env.REMAI_UNREAL_PORT } : {})
        },
        stderr: 'ignore'
      });
      const t = new StdioClientTransport(
        c.own
          ? inside(c.own + '.js', path.dirname(this.file))
          : c.made
            ? inside('made.js', path.join(this.madeDir, name + '.json'))
            : { command: c.command, args: c.args || [], env: c.env, stderr: 'ignore', cwd: place }
      );
      await fresh().connect(t, { timeout: TIMEOUT });
    }
    entry.tools = (await entry.client.listTools(undefined, { timeout: TIMEOUT })).tools;
    entry.state = 'ready';
    entry.problem = '';
  }

  async disconnect(name) {
    const l = this.live.get(name);
    this.live.delete(name);
    await l?.client?.close().catch(() => {});
  }
  close() {
    return Promise.all([...this.live.keys()].map(n => this.disconnect(n)));
  }

  // Everything that is switched on, connected and ready to offer.
  async tools() {
    const names = Object.keys(this.saved).filter(n => this.saved[n].on !== false);
    await Promise.all(
      names.map(n => (this.live.get(n)?.state === 'failed' || this.live.get(n)?.state === 'sign-in' ? null : this.connect(n)))
    );
    return names.flatMap(n => (this.live.get(n)?.tools || []).map(tool => ({ server: n, tool, own: !!this.saved[n].own })));
  }
  // got: collects what is more than text, { pictures: [base64], files: [name] }
  async call(server, tool, args, signal, got = {}) {
    const l = this.live.get(server);
    if (l?.state !== 'ready') throw new Error(`${server} is not connected.`);
    const place = this.folder(server),
      before = place ? stamps(place) : null;
    const r = await l.client.callTool(
      { name: tool, arguments: args },
      { signal, timeout: 120000, resetTimeoutOnProgress: true, maxTotalTimeout: 3600000, onprogress: () => {} }
    );
    got.pictures = (r.content || []).filter(p => p.type === 'image' && p.data).map(p => p.data);
    got.files = place ? [...stamps(place)].filter(([f, at]) => before.get(f) !== at).map(([f]) => f) : [];
    return asText(r);
  }
}

const clean = n => {
  const s = String(n)
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  if (!s) throw new Error('Give the connector a name.');
  return s;
};
const short = m => String(m).split('\n')[0].slice(0, 240);

// The files in a folder and one below it, with when they were changed. Never more than a few hundred.
function stamps(dir) {
  const out = new Map(),
    look = (at, deep) => {
      let all = [];
      try {
        all = fs.readdirSync(at, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of all) {
        if (out.size >= 400) return;
        const f = path.join(at, e.name);
        if (e.isDirectory()) {
          if (deep && !/^(\.|node_modules$)/.test(e.name)) look(f, deep - 1);
        } else if (e.isFile())
          try {
            const s = fs.statSync(f);
            out.set(path.relative(dir, f), `${s.mtimeMs} ${s.size}`);
          } catch {
            /* gone again */
          }
      }
    };
  look(dir, 1);
  return out;
}

function check(c) {
  if (c.url) {
    const u = new URL(c.url);
    const here = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && here))
      throw new Error('A connector on the internet needs an https address.');
    return { url: u.href, headers: c.headers };
  }
  if (!c.command) throw new Error('Type an https address or a command.');
  return { command: c.command, args: c.args || [], env: c.env };
}

function asText(r) {
  const text = (r.content || [])
    .map(p => (p.type === 'text' ? p.text : p.type === 'resource' ? p.resource?.text || '' : `[${p.type}]`))
    .join('\n');
  const out = text || (r.structuredContent ? JSON.stringify(r.structuredContent) : '(nothing came back)');
  if (r.isError) throw new Error(out);
  return out;
}

/* ---------- Signing in (OAuth), in the normal browser ---------- */

// A one-time address on this PC that the browser returns to after signing in.
async function doorbell() {
  let ring, fail;
  const rung = new Promise((ok, no) => {
    ring = ok;
    fail = no;
  });
  rung.catch(() => {});
  let secret;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const ok = url.pathname === '/callback' && secret && url.searchParams.get('state') === secret;
    res.writeHead(ok ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(ok ? '<title>RemAI</title><p style="font:18px sans-serif;margin:3em">You can close this tab and go back to RemAI.</p>' : '');
    if (ok) ring(url.searchParams);
  });
  await new Promise((ok, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', ok);
  });
  const timer = setTimeout(() => fail(new Error('Signing in took too long.')), 5 * 60000);
  return {
    url: `http://127.0.0.1:${server.address().port}/callback`,
    expect(s) {
      secret = s;
    },
    answer: () => rung,
    close() {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    }
  };
}

class SignIn {
  constructor(connectors, saved, door, openUrl) {
    Object.assign(this, { connectors, saved, door, openUrl });
    this.auth = saved.auth ||= {};
  }
  keep(part) {
    Object.assign(this.auth, part);
    this.connectors.save();
  }
  get redirectUrl() {
    return this.door?.url || 'http://127.0.0.1/callback';
  }
  get clientMetadata() {
    return {
      client_name: 'RemAI',
      redirect_uris: [this.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    };
  }
  state() {
    this.secret = crypto.randomBytes(24).toString('base64url');
    this.door?.expect(this.secret);
    return this.secret;
  }
  // The return address changes each time, so a new sign-in registers again.
  clientInformation() {
    return this.door && this.auth.at !== this.door.url ? undefined : this.auth.client;
  }
  saveClientInformation(client) {
    this.keep({ client, at: this.door?.url });
  }
  tokens() {
    return this.auth.tokens;
  }
  saveTokens(tokens) {
    this.keep({ tokens });
  }
  saveCodeVerifier(v) {
    this.verifier = v;
  }
  codeVerifier() {
    return this.verifier;
  }
  saveDiscoveryState(discovery) {
    this.discovery = discovery;
  }
  discoveryState() {
    return this.discovery;
  }
  redirectToAuthorization(url) {
    if (!this.door) throw new UnauthorizedError('Sign in first.');
    if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1' && url.hostname !== 'localhost')
      throw new Error('The sign-in page is not secure.');
    this.asked = true;
    this.openUrl(url.href);
  }
  invalidateCredentials(what) {
    if (what === 'all' || what === 'tokens') delete this.auth.tokens;
    if (what === 'all' || what === 'client') delete this.auth.client;
    this.connectors.save();
  }
}

module.exports = { Connectors };
