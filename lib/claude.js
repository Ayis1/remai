// Lets the user's own Claude Code do a round of work that was started in RemAI.
// RemAI only starts the program the user installed and signed in to. It never
// sees the sign-in. Claude gets the tools of the job and nothing else, so it has
// the same limits as a local model, and everything it changes can be undone.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { writeJson } = require('./files');

const LIMIT = 90,
  HOUR = 3600000,
  WINDOWS = { five_hour: '5-hour', seven_day: 'weekly' };
const MODELS = ['', 'opus', 'sonnet', 'haiku']; // names Claude Code knows for the newest of each
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']; // how much it thinks. Nothing means what is usual for the model
// Right after it was installed, a program that is already open does not know the way to it yet.
const HOME = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const onPath = () =>
  (process.env.PATH || '')
    .split(path.delimiter)
    .some(d => d && ['claude.exe', 'claude.cmd', 'claude'].some(f => fs.existsSync(path.join(d, f))));
const program = () => process.env.REMAI_CLAUDE || (!onPath() && fs.existsSync(HOME) ? `"${HOME}"` : 'claude');
// Only the plan the user is signed in with. A key from somewhere would be billed, and settings of another session do not belong here.
function plain(env = process.env) {
  return {
    ...Object.fromEntries(
      Object.entries(env).filter(
        ([k]) => !/^(ANTHROPIC_|CLAUDE|AWS_BEARER|ENABLE_TOOL_SEARCH|MCP_|MAX_MCP)/i.test(k) || /^CLAUDE_CONFIG_DIR$/i.test(k)
      )
    ),
    ENABLE_TOOL_SEARCH: 'false',
    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1'
  };
}
const wants = p => ({ on: !!p?.claude?.on, limit: p?.claude?.limit || LIMIT, model: p?.claude?.model || '' });

class Claude {
  constructor(root) {
    this.root = root;
    this.file = path.join(root, 'claude.json');
  }
  known() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return {};
    }
  }
  note(more) {
    writeJson(this.file, { ...this.known(), ...more });
  }
  // How much of the plan is used, as far as the last answer of Claude said. A window that began anew counts as empty.
  state(now = Date.now()) {
    const k = this.known(),
      windows = Object.entries(k.windows || {})
        .filter(([n]) => WINDOWS[n])
        .map(([name, w]) => ({ name: WINDOWS[name], used: now >= w.resets ? 0 : Math.round(w.used * 100), resets: w.resets }));
    return { windows, at: k.at || 0, bad: k.bad && now < k.bad.until ? k.bad : null };
  }
  // May it be asked now? { ok } or { why, until }
  free(limit = LIMIT, now = Date.now()) {
    const s = this.state(now);
    if (s.bad) return { why: s.bad.why, until: s.bad.until };
    const full = s.windows.filter(w => w.used >= limit).sort((a, b) => b.resets - a.resets)[0];
    return full ? { why: `${full.used}% of the ${full.name} limit of Claude is used`, until: full.resets } : { ok: true };
  }
  fails(why, ms = HOUR) {
    this.note({ bad: { why, until: Date.now() + ms } });
  }
  heard(info) {
    const windows = { ...this.known().windows },
      all = info.unifiedWindows || {};
    let any = false;
    for (const name of Object.keys(WINDOWS)) {
      const w = all[name];
      if (Number.isFinite(w?.utilization) && w.resetsAt) {
        windows[name] = { used: w.utilization, resets: w.resetsAt * 1000 };
        any = true;
      }
    }
    // Refused without a number: that window is full.
    if (info.status === 'rejected' && WINDOWS[info.rateLimitType] && info.resetsAt) {
      windows[info.rateLimitType] = { used: 1, resets: info.resetsAt * 1000 };
      any = true;
    }
    if (any) this.note({ windows, at: Date.now() });
    return any;
  }

  // How far it is set up: 'missing', 'out' (not signed in), 'key' (billed by use) or 'ready', and the name of the plan.
  async look() {
    const said = await listen([program(), 'auth', 'status'], 20000);
    let s;
    try {
      s = JSON.parse(said.slice(said.indexOf('{')));
    } catch {
      return { state: 'missing' };
    }
    return s.loggedIn
      ? { state: s.authMethod === 'claude.ai' ? 'ready' : 'key', plan: String(s.subscriptionType || '') }
      : { state: 'out' };
  }
  // Throws what the user has to do before it can work.
  async check() {
    const why = {
      missing: 'Claude Code was not found on this PC. Install it under Models, and try again.',
      out: 'Claude Code is not signed in. Sign in under Models, and try again.',
      key: 'Claude Code is signed in with a key that is billed by use. This needs a Claude plan.'
    }[(await this.look()).state];
    if (why) throw new Error(why);
    this.note({ bad: null });
  }
  // Both open a window of their own, so the user sees what runs there. RemAI never sees the sign-in.
  install() {
    shown(
      'Installing Claude Code',
      process.env.REMAI_CLAUDE_INSTALL || 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex"'
    );
  }
  signIn() {
    shown('Signing in to Claude', `${program()} auth login`);
  }
  // A chat goes on in Claude Desktop, as the same conversation. Only the program itself can hand it over, and only from a window.
  desktop(session, folder) {
    if (!/^[\w-]+$/.test(session)) return;
    shown('Opening in Claude', `${program()} --desktop --resume ${session}`, folder);
  }
  // How much of the plan is used now. Claude says that only with an answer, so it gets the smallest question there is.
  ask() {
    return (this.asking ||= (async () => {
      const said = await listen(
        [
          program(),
          '-p',
          '--output-format',
          'stream-json',
          '--verbose',
          '--no-session-persistence',
          '--disable-slash-commands',
          '--setting-sources',
          '""',
          '--strict-mcp-config',
          '--tools',
          '""',
          '--system-prompt',
          '"Answer with one word."',
          '--model',
          'haiku'
        ],
        30000,
        'Say ok'
      );
      let ok = false;
      for (const l of said.split('\n')) {
        try {
          const m = JSON.parse(l);
          if (m.type === 'rate_limit_event') ok = this.heard(m.rate_limit_info || {}) || ok;
        } catch {
          /* no line of ours */
        }
      }
      if (!ok) throw new Error('Claude did not say how much is used. Try again in a moment.');
      return this.state();
    })().finally(() => {
      this.asking = null;
    }));
  }

  // One round. tools: what it may use. use(name, args): does it, and gives the text. on: { text, thought, sign }.
  // session: { id, goesOn, folder, name } keeps the conversation as one of Claude Code, in that folder, so it can go on there.
  // Returns { text, cut, limit, error, gone }. limit: it was stopped because enough of the plan is used. gone: there is no such session any more.
  async run({ task, system, tools, use, limit = LIMIT, model = '', effort = '', session, turns = 40, signal, on = {} }) {
    const key = crypto.randomBytes(24).toString('hex'),
      desk = await serve(tools, use, key, on.sign),
      dir = path.join(this.root, 'claude', crypto.randomUUID());
    fs.mkdirSync(dir, { recursive: true });
    try {
      writeJson(path.join(dir, 'tools.json'), {
        mcpServers: { remai: { type: 'http', url: `http://127.0.0.1:${desk.port}/mcp`, headers: { Authorization: `Bearer ${key}` } } }
      });
      fs.writeFileSync(path.join(dir, 'system.txt'), system);
      const quote = s => `"${s}"`,
        args = [
          '-p',
          '--output-format',
          'stream-json',
          '--verbose',
          '--include-partial-messages',
          ...(session
            ? [
                session.goesOn ? '--resume' : '--session-id',
                session.id,
                ...(session.goesOn || !session.name
                  ? []
                  : [
                      '--name',
                      quote(
                        session.name
                          .replace(/[^\p{L}\p{N} .,-]/gu, ' ')
                          .slice(0, 60)
                          .trim() || 'RemAI'
                      )
                    ])
              ]
            : ['--no-session-persistence']),
          '--disable-slash-commands',
          '--setting-sources',
          '""',
          '--strict-mcp-config',
          '--mcp-config',
          quote(path.join(dir, 'tools.json')),
          '--system-prompt-file',
          quote(path.join(dir, 'system.txt')),
          '--tools',
          '""',
          '--allowedTools',
          quote(tools.map(t => 'mcp__remai__' + t.name).join(',')),
          '--permission-mode',
          'dontAsk',
          '--max-turns',
          String(turns),
          ...(MODELS.includes(model) && model ? ['--model', model] : []),
          ...(EFFORTS.includes(effort) ? ['--effort', effort] : [])
        ];
      return await new Promise(ok => {
        const p = spawn([program(), ...args].join(' '), { cwd: session?.folder || dir, shell: true, windowsHide: true, env: plain() });
        let rest = '',
          errors = '',
          last = null,
          full = '',
          seen = false,
          text = '';
        const stop = () => end(p);
        signal?.addEventListener('abort', stop, { once: true });
        const enough = why => {
          if (full) return;
          full = why;
          stop();
        };
        const line = l => {
          let m;
          try {
            m = JSON.parse(l);
          } catch {
            return;
          }
          on.sign?.();
          if (m.type === 'rate_limit_event') {
            seen = this.heard(m.rate_limit_info || {}) || seen;
            if (m.rate_limit_info?.isUsingOverage) {
              this.fails('Claude would use paid extra usage now');
              return enough('Claude would use paid extra usage now');
            }
            const f = this.free(limit);
            if (!f.ok) enough(f.why);
          } else if (m.type === 'stream_event' && m.event?.type === 'content_block_delta') {
            const d = m.event.delta;
            if (d.type === 'text_delta') on.text?.(d.text);
            else if (d.type === 'thinking_delta') on.thought?.(d.thinking);
          } else if (m.type === 'assistant')
            text =
              (m.message?.content || [])
                .filter(b => b.type === 'text')
                .map(b => b.text)
                .join('') || text;
          else if (m.type === 'result') last = m;
        };
        p.stdout.setEncoding('utf8');
        p.stderr.setEncoding('utf8');
        p.stdout.on('data', d => {
          rest += d;
          const all = rest.split('\n');
          rest = all.pop();
          all.forEach(line);
        });
        p.stderr.on('data', d => {
          errors = (errors + d).slice(-2000);
        });
        p.stdin.on('error', () => {});
        p.stdin.end(task);
        const done = code => {
          if (rest) line(rest);
          signal?.removeEventListener('abort', stop);
          if (signal?.aborted) return ok({ text: '', stopped: true });
          if (full) return ok({ text: '', limit: full });
          const said = last?.subtype === 'success' && !last.is_error ? last.result : '';
          if (said || last?.subtype === 'error_max_turns') {
            if (!seen && !this.state().windows.length) this.fails('Claude does not say how much of the plan is used', 24 * HOUR);
            return ok({ text: said || text, cut: !said });
          }
          const f = this.free(limit);
          if (!f.ok) return ok({ text: '', limit: f.why });
          const why = String(last?.result || last?.errors?.[0] || errors || `It ended with code ${code}`)
            .trim()
            .split('\n')
            .at(-1)
            .slice(0, 200);
          if (session?.goesOn && /No conversation found/i.test(`${why} ${errors} ${last?.errors || ''}`))
            return ok({ text: '', gone: true });
          this.fails(`Claude did not work: ${why}`);
          ok({ text: '', error: `Claude did not work: ${why}` });
        };
        p.on('error', e => {
          errors = e.message;
          done(1);
        });
        p.on('close', done);
      });
    } finally {
      desk.close();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
}
// Runs it without a window and gives what it said.
function listen(parts, most, input) {
  return new Promise(ok => {
    const p = spawn(parts.join(' '), { shell: true, windowsHide: true, env: plain() });
    let out = '';
    p.stdout.on('data', d => {
      out += d;
    });
    p.stdin.on('error', () => {});
    p.stdin.end(input);
    const t = setTimeout(() => end(p), most);
    p.on('error', () => ok(''));
    p.on('close', () => {
      clearTimeout(t);
      ok(out);
    });
  });
}
// Runs it in a window of its own, which stays open when something went wrong.
function shown(title, line, folder) {
  if (process.env.REMAI_UNSEEN) return spawn(line, { cwd: folder, shell: true, windowsHide: true, env: plain(), stdio: 'ignore' });
  spawn(`start "${title}" cmd /c "${line} || pause"`, { cwd: folder, shell: true, windowsHide: true, env: plain(), stdio: 'ignore' });
}
// It runs in a shell, so everything below that has to end too.
function end(p) {
  if (p.exitCode != null || !p.pid) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else p.kill('SIGKILL');
}

// The tools of the job as a small MCP server, for this one round and only with its key. One call after the other.
async function serve(tools, use, key, sign) {
  let line = Promise.resolve();
  const answer = async m => {
    if (m.method === 'initialize')
      return {
        protocolVersion: m.params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'remai', version: '1' }
      };
    if (m.method === 'tools/list') return { tools };
    if (m.method === 'tools/call') {
      const { name, arguments: args = {} } = m.params || {},
        mine = line.then(() => use(String(name), args));
      line = mine.catch(() => {});
      return { content: [{ type: 'text', text: String(await mine) }] };
    }
    return m.method === 'ping' ? {} : null;
  };
  const server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${key}`) {
      res.writeHead(403);
      return res.end();
    }
    if (req.method !== 'POST') {
      res.writeHead(405);
      return res.end();
    }
    let body = '';
    for await (const c of req) body += c;
    let m;
    try {
      m = JSON.parse(body);
    } catch {
      res.writeHead(400);
      return res.end();
    }
    if (m.id === undefined) {
      res.writeHead(202);
      return res.end();
    }
    // Sent as a stream with a sign of life now and then, because a build can take long.
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const beat = setInterval(() => {
      res.write(': \n\n');
      sign?.();
    }, 10000);
    let out;
    try {
      const result = await answer(m);
      out = result ? { result } : { error: { code: -32601, message: 'There is no such method.' } };
    } catch (e) {
      out = { result: { content: [{ type: 'text', text: e.message }], isError: true } };
    } finally {
      clearInterval(beat);
    }
    res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, ...out })}\n\n`);
  });
  server.requestTimeout = 0;
  await new Promise((ok, no) => {
    server.on('error', no);
    server.listen(0, '127.0.0.1', ok);
  });
  return {
    port: server.address().port,
    close() {
      server.close();
      server.closeAllConnections();
    }
  };
}
module.exports = { Claude, wants, plain, program, MODELS, LIMIT };
