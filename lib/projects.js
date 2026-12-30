// @ts-check
// Projects: folders whose work is kept together. Jobs from Claude file
// themselves here by the folder and the thread Claude was working in.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { writeJson, change } = require('./files');
const { program } = require('./claude');

const { HOME, setupFile, transcriptsRoot, transcriptsOf, ownSettings } = require('./claudefiles');
const inside = (file, folder) => {
  const a = plain(file),
    b = plain(folder);
  return a === b || a.startsWith(b + '/');
};
const plain = p => path.resolve(p).replaceAll('\\', '/').toLowerCase();
// Claude Code keeps what it knows of a git worktree under the repository the worktree belongs to.
const home = folder => {
  try {
    const m = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m.exec(fs.readFileSync(path.join(folder, '.git'), 'utf8'));
    return m ? m[1] : folder;
  } catch {
    return folder;
  }
};
// Claude started without a project. Claude Desktop starts its connectors in the folder of Windows.
const temporary = p =>
  /scratch-workspaces/i.test(p) ||
  plain(p) === plain(HOME) ||
  path.parse(path.resolve(p)).root === path.resolve(p) ||
  inside(p, process.env.SystemRoot || 'C:\\Windows') ||
  /[\\/]AppData[\\/](Local|Roaming)[\\/](AnthropicClaude|Claude|Claude-Data|Programs)([\\/]|$)/i.test(p);

// The kinds of work, and the setting that holds the default model for each.
const KINDS = { general: 'jobModel', code: 'codeModel', audit: 'auditModel' };
// What the project says comes first, then the defaults. A model chosen here and deleted since is passed over.
function modelFor(kind, project, settings, names) {
  const own = k => {
    const m = project?.models?.[k];
    return m && (!names || names.includes(m)) ? m : '';
  };
  return own(kind) || settings[KINDS[kind]] || own('general') || settings.jobModel || settings.model;
}

// When Claude looks whether the user wrote in RemAI: at the start, with every message, and at the end of a turn. After that something stays behind that can wake it.
/** @type {[when: string, hooks: [args: string[], more: object][]][]} */
const HEARS = [
  ['SessionStart', [[[], { timeout: 20 }]]],
  ['UserPromptSubmit', [[[], { timeout: 20 }]]],
  [
    'Stop',
    [
      [[], { timeout: 20 }],
      [['wait'], { asyncRewake: true, timeout: 21600 }]
    ]
  ]
];
const own = ownSettings,
  ours = h => (h.hooks || []).some(x => (x.args || []).some(a => /[\\/]hear\.js$/.test(a)));

class Projects {
  constructor(root) {
    this.file = path.join(root, 'projects.json');
  }
  // Read fresh each time: the app and Claude's sessions are separate programs.
  list() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return [];
    }
  }
  // Every change reads the list anew under a lock, so that the app and a session of Claude do not undo each other.
  change(fn) {
    return change(this.file, fn, []);
  }

  at(folder) {
    return this.list()
      .filter(p => inside(folder, p.folder))
      .sort((a, b) => b.folder.length - a.folder.length)[0];
  }
  // The project of a folder. A folder inside a known project belongs to that one.
  add(folder, exact = false) {
    const list = this.list(),
      have = exact ? list.find(p => plain(p.folder) === plain(folder)) : this.at(folder);
    if (have) return have;
    if (temporary(folder)) return null;
    for (let up = path.resolve(folder); !exact; up = path.dirname(up)) {
      // work inside a repository belongs to the repository
      if (fs.existsSync(path.join(up, '.git')) && !temporary(up)) {
        folder = up;
        break;
      }
      if (up === path.dirname(up)) break;
    }
    const p = {
      id: crypto.createHash('sha256').update(plain(folder)).digest('hex').slice(0, 16),
      name: path.basename(folder),
      folder: path.resolve(folder),
      addedAt: Date.now()
    };
    this.change(now => [...now.filter(x => x.id !== p.id), p]);
    return p;
  }
  rename(id, name) {
    name = String(name).trim().slice(0, 60);
    if (name) this.change(list => list.map(p => (p.id === id ? { ...p, name } : p)));
  }
  // Whether jobs from Claude may change files here. They may until it is switched off.
  allowEdits(id, on) {
    this.change(list => list.map(p => (p.id === id ? { ...p, edit: !!on } : p)));
  }
  // Commands that check the work here, such as npm test. Claude can ask for one, and only the user allows it.
  // state: 'asked', 'yes', 'no', or nothing to forget it.
  setCheck(id, command, state, by) {
    command = String(command).trim();
    if (state && (!command || command.length > 300 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(command)))
      throw new Error('A check is one line of at most 300 ordinary characters.');
    this.change(list =>
      list.map(p => {
        if (p.id !== id) return p;
        const rest = (p.checks || []).filter(c => c.command !== command);
        return { ...p, checks: state ? [...rest, { command, state, by, at: Date.now() }] : rest };
      })
    );
  }
  // The project's own formatter, for the files a model changed. See lib/tidy.js. Nothing switches it off.
  setFormat(id, format) {
    const command = String(format?.command || '').trim(),
      files = (format?.files || []).map(f => String(f).trim()).filter(Boolean);
    if (command && (command.length > 300 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(command)))
      throw new Error('A command is one line of at most 300 ordinary characters.');
    if (command && !files.length) throw new Error('Say which files it is for, such as *.js.');
    this.change(list =>
      list.map(p => {
        if (p.id !== id) return p;
        const { format: _, ...rest } = p;
        return command ? { ...rest, format: { command, files } } : rest;
      })
    );
  }
  // How much a model may run by itself: only what is allowed, ask first, or nearly everything. See lib/commands.js.
  // Whether work that is started in RemAI goes to the user's own Claude first. See lib/claude.js
  setClaude(id, o) {
    this.change(list =>
      list.map(p =>
        p.id === id
          ? {
              ...p,
              claude: {
                ...p.claude,
                ...('on' in o ? { on: o.on === true } : {}),
                ...(o.limit >= 10 && o.limit <= 100 ? { limit: Math.round(o.limit) } : {}),
                ...(typeof o.model === 'string' && /^[a-z]*$/.test(o.model) ? { model: o.model } : {})
              }
            }
          : p
      )
    );
  }
  // The conversation of Claude that gets what the user writes to Claude in this project. Empty: whichever is open. See lib/talks.js
  chosen() {
    return Object.fromEntries(
      this.list()
        .filter(p => p.talk)
        .map(p => [p.id, p.talk])
    );
  }
  setTalk(id, session) {
    session = String(session || '');
    if (!/^[\w-]{0,80}$/.test(session)) return;
    this.change(list =>
      list.map(p => {
        if (p.id !== id) return p;
        const { talk, ...rest } = p;
        return session ? { ...rest, talk: session } : rest;
      })
    );
  }
  setCommands(id, level) {
    if (!['listed', 'ask', 'wide'].includes(level)) throw new Error('There is no such choice.');
    this.change(list => list.map(p => (p.id === id ? { ...p, commands: level } : p)));
  }
  // Commands this project probably has.
  likely(folder) {
    const has = f => fs.existsSync(path.join(folder, f)),
      out = [];
    try {
      const s = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).scripts || {};
      for (const n of ['test', 'typecheck', 'lint', 'build']) if (s[n]) out.push(n === 'test' ? 'npm test' : `npm run ${n}`);
    } catch {
      /* not a Node project */
    }
    if (has('Cargo.toml')) out.push('cargo test');
    if (has('go.mod')) out.push('go test ./...');
    if (has('pytest.ini') || has('conftest.py') || has('tests/conftest.py')) out.push('python -m pytest -q');
    if (has('tsconfig.json') && !out.includes('npm run typecheck')) out.push('npx tsc --noEmit');
    return out;
  }
  // The model for one kind of work from Claude in this project. Empty goes back to the default.
  setModel(id, kind, name) {
    if (!Object.hasOwn(KINDS, kind)) return;
    this.change(list =>
      list.map(p => {
        if (p.id !== id) return p;
        const models = { ...p.models, [kind]: String(name || '') };
        if (!name) delete models[kind];
        return { ...p, models };
      })
    );
  }
  remove(id) {
    const p = this.list().find(p => p.id === id);
    if (p && this.hears(p.folder)) this.hear(p.folder, false);
    this.change(list => list.filter(p => p.id !== id));
  } // its jobs stay

  // Folders Claude has worked in on this PC, newest first. Only names, places and dates are read.
  fromClaude() {
    const dir = transcriptsRoot(),
      out = new Map();
    const put = (folder, at, threads) => {
      if (!folder || temporary(folder) || !fs.existsSync(folder)) return;
      const old = out.get(plain(folder));
      out.set(plain(folder), {
        folder: path.resolve(folder),
        name: path.basename(folder),
        at: Math.max(at, old?.at || 0),
        threads: threads + (old?.threads || 0)
      });
    };
    for (const folder of Object.keys(this.claudeSetup().projects || {})) put(folder, 0, 0);
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      /* Claude Code is not used here */
    }
    for (const n of names) {
      let files;
      try {
        files = fs
          .readdirSync(path.join(dir, n))
          .filter(f => f.endsWith('.jsonl'))
          .map(f => ({ f: path.join(dir, n, f), at: fs.statSync(path.join(dir, n, f)).mtimeMs }))
          .sort((a, b) => b.at - a.at);
      } catch {
        continue;
      }
      if (files.length) put(unquote(/"cwd":"((?:[^"\\]|\\.)*)"/.exec(ends(files[0].f))?.[1]), files[0].at, files.length);
    }
    return [...out.values()].sort((a, b) => b.at - a.at);
  }
  // The title Claude gave one of its threads.
  threadTitle(session, folder) {
    if (!/^[\w-]+$/.test(session || '')) return '';
    let text = '';
    for (let up = path.resolve(folder); !text; up = path.dirname(up)) {
      try {
        text = ends(path.join(transcriptsOf(up), session + '.jsonl'));
      } catch {
        if (up === path.dirname(up)) return '';
      }
    }
    const last = re => unquote([...text.matchAll(re)].at(-1)?.[1]);
    return last(/"customTitle":"((?:[^"\\]|\\.)*)"/g) || last(/"aiTitle":"((?:[^"\\]|\\.)*)"/g) || '';
  }

  claudeSetup() {
    try {
      return JSON.parse(fs.readFileSync(setupFile(), 'utf8'));
    } catch {
      return {};
    }
  }
  // The connectors Claude is set up with here. Only names and places are for the interface.
  claudeServers(setup = this.claudeSetup()) {
    const all = { ...setup.mcpServers };
    for (const p of this.list())
      for (const [f, s] of Object.entries(setup.projects || {})) if (plain(f) === plain(p.folder)) Object.assign(all, s.mcpServers);
    return Object.fromEntries(Object.entries(all).filter(([n, c]) => n !== 'remai' && c && (c.command || /^https?:/.test(c.url || ''))));
  }
  // Whether Claude can send work from this folder.
  linked(folder, setup = this.claudeSetup()) {
    return (
      !!setup.mcpServers?.remai ||
      Object.entries(setup.projects || {}).some(([f, p]) => p.mcpServers?.remai && [plain(folder), plain(home(folder))].includes(plain(f)))
    );
  }
  // Whether Claude is told what the user writes in RemAI while it works in this folder. See bridge/hear.js.
  hears(folder) {
    try {
      return HEARS.every(([when]) => (JSON.parse(fs.readFileSync(own(folder), 'utf8')).hooks?.[when] || []).some(ours));
    } catch {
      return false;
    }
  }
  // It stands in the settings of this folder that are the user's alone, next to whatever is there, and git does not see that file.
  hear(folder, on = true) {
    const file = own(folder);
    let all = {};
    try {
      all = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`${file} could not be read, so it was left as it is.`);
    }
    const hooks = { ...all.hooks };
    for (const [when, list] of HEARS) {
      const rest = (hooks[when] || []).filter(h => !ours(h));
      if (on)
        rest.push({
          hooks: list.map(([args, more]) => ({ type: 'command', command: 'node', args: [bridge('hear.js'), ...args], ...more }))
        });
      if (rest.length) hooks[when] = rest;
      else delete hooks[when];
    }
    if (Object.keys(hooks).length) all.hooks = hooks;
    else delete all.hooks;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeJson(file, all);
    const git = path.join(folder, '.git', 'info'),
      hidden = path.join(git, 'exclude'),
      line = '.claude/settings.local.json';
    try {
      if (fs.existsSync(path.join(folder, '.git', 'HEAD'))) {
        fs.mkdirSync(git, { recursive: true });
        const was = fs.existsSync(hidden) ? fs.readFileSync(hidden, 'utf8') : '';
        if (!was.split(/\r?\n/).includes(line)) fs.writeFileSync(hidden, was + (was && !was.endsWith('\n') ? '\n' : '') + line + '\n');
      }
    } catch {
      /* git then shows one file more */
    }
  }
  // Adds RemAI to Claude for one folder, with Claude's own command, so Claude's settings file stays its own.
  async link(folder) {
    if (!this.linked(folder)) await this.connect(folder);
    this.hear(folder);
  }
  connect(folder) {
    const server = bridge();
    return /** @type {Promise<void>} */ (
      new Promise((ok, no) => {
        const quote = s => `"${s}"`;
        const p = spawn([program(), 'mcp', 'add', '--scope', 'local', 'remai', '--', 'node', quote(server)].join(' '), {
          cwd: folder,
          shell: true,
          windowsHide: true
        });
        let said = '';
        p.stdout.on('data', d => {
          said += d;
        });
        p.stderr.on('data', d => {
          said += d;
        });
        const timer = setTimeout(() => p.kill(), 30000);
        p.on('error', no);
        p.on('close', code => {
          clearTimeout(timer);
          if (code === 0 || /already exists/i.test(said)) ok();
          else no(new Error(`Claude could not be set up for this folder. ${said.trim().split('\n').at(-1).slice(0, 200)}`));
        });
      })
    );
  }
}

// The source folder when there is one, so an update of the app does not move the connector.
function bridge(name = 'server.js') {
  const here = path.join(__dirname, '..'),
    up = /^(.*?)[\\/]dist[^\\/]*[\\/].*resources[\\/]app(?:\.asar)?[\\/]?$/i.exec(path.resolve(here));
  const own = up && path.join(up[1], 'bridge', name);
  return own && fs.existsSync(own) ? own : path.join(path.resolve(here), 'bridge', name);
}
const unquote = s => {
  try {
    return s ? JSON.parse(`"${s}"`) : '';
  } catch {
    return '';
  }
};
// The beginning and end of a file. Claude's records can be hundreds of megabytes.
function ends(file, size = 262144) {
  const f = fs.openSync(file, 'r');
  try {
    const all = fs.fstatSync(f).size,
      a = Buffer.alloc(Math.min(size, all));
    fs.readSync(f, a, 0, a.length, 0);
    if (all <= size) return a.toString('utf8');
    const b = Buffer.alloc(Math.min(size, all - size));
    fs.readSync(f, b, 0, b.length, all - b.length);
    return a.toString('utf8') + '\n' + b.toString('utf8');
  } finally {
    fs.closeSync(f);
  }
}

// What a job from Claude looks like in a list. Jobs from before projects existed are read from their messages.
function jobOf(c, projects, working) {
  if (c.from !== 'claude') return null;
  const replies = c.messages.filter(m => m.role === 'assistant'),
    last = replies.at(-1);
  const files = [...new Set(c.messages.flatMap(m => (m.alone ? (m.files || []).map(f => f.path) : [])))];
  const j = c.job || {
    state: working ? 'running' : last?.error ? 'failed' : last?.stopped ? 'stopped' : last ? 'done' : 'failed',
    kind: 'general',
    parts: replies.length,
    finished: replies.length,
    read: sum(replies, m => m.stats?.promptTokens),
    wrote: sum(replies, m => m.stats?.tokens),
    ms: sum(replies, m => m.stats?.totalMs),
    model: last?.model,
    startedAt: c.createdAt
  };
  const home = c.project || (files[0] && projects.filter(p => inside(files[0], p.folder))[0]?.id) || null;
  const open = j.state === 'waiting' || j.state === 'running';
  return {
    ...j,
    state: open && !working ? 'lost' : j.state,
    files: j.files ?? files.length,
    thread: j.thread || EARLIER,
    project: projects.some(p => p.id === home) ? home : null
  };
}
const sum = (list, f) => list.reduce((n, x) => n + (f(x) || 0), 0);

// Threads where nothing happened for three days are shown together. The chats
// keep their own thread, so one that Claude picks up again comes back whole.
const EARLIER = 'Earlier work',
  QUIET = 3 * 864e5;
function gather(list, now = Date.now()) {
  const last = new Map(),
    key = c => JSON.stringify([c.job.project, c.job.thread]);
  for (const c of list)
    if (c.job) last.set(key(c), Math.max(last.get(key(c)) || 0, /^(waiting|running)$/.test(c.job.state) ? now : c.updatedAt));
  for (const c of list)
    if (c.job && c.job.thread !== EARLIER && now - last.get(key(c)) > QUIET) c.job = { ...c.job, thread: EARLIER, was: c.job.thread };
  return list;
}

module.exports = { Projects, temporary, bridge, jobOf, gather, modelFor, KINDS, inside };
