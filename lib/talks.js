// The conversations of Claude Code in a project: which are open now, what they
// are called, and whether they hear what the user writes in RemAI. All of it is
// read from what Claude Code keeps on this PC. Nothing is written there.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = process.env.REMAI_CLAUDE_HOME || os.homedir();
const read = (f, or) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return or;
  }
};
const plain = f => path.resolve(f).replaceAll('\\', '/').toLowerCase(),
  within = (f, folder) => plain(f) === plain(folder) || plain(f).startsWith(plain(folder) + '/');
const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

// The ones that are open. Claude Code keeps a small file for each while it runs.
function running() {
  const dir = path.join(HOME, '.claude', 'sessions');
  let names = [];
  try {
    names = fs.readdirSync(dir).filter(n => /^\d+\.json$/.test(n));
  } catch {
    return [];
  }
  return names
    .map(n => read(path.join(dir, n), {}))
    .filter(s => s.sessionId && s.cwd && !/^sdk/.test(s.entrypoint || '') && alive(+s.pid))
    .map(s => ({
      id: s.sessionId,
      folder: s.cwd,
      title: String(s.name || ''),
      from: s.startedAt || 0,
      at: s.updatedAt || s.startedAt || 0,
      busy: s.status === 'busy'
    }));
}
// met.json: when bridge/hear.js last ran in a conversation, which is the proof that it hears.
const met = root => read(path.join(root, 'met.json'), {});
const hears = (root, s, known = met(root)) =>
  known[s.id] >= s.from || fs.existsSync(path.join(root, 'waiting', s.id.replace(/[^\w-]/g, '') + '.txt'));

const connected = folder => {
  try {
    return fs.statSync(path.join(folder, '.claude', 'settings.local.json')).mtimeMs;
  } catch {
    return Infinity;
  }
};

// titleOf(session): what Claude called a conversation. chosen: the one the user picked for this project.
// Returns the open ones first and then the latest others: [{ id, title, at, open, busy, hears }].
function talks(root, folder, titleOf, chosen, most = 5) {
  const set = connected(folder); // one that was started after that has it
  const known = met(root),
    open = running()
      .filter(s => within(s.folder, folder))
      .map(s => ({
        id: s.id,
        title: titleOf(s.id) || s.title,
        at: s.at,
        open: true,
        busy: s.busy,
        hears: s.from > set || hears(root, s, known)
      }));
  const dir = home(folder);
  let files = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter(n => /^[\w-]+\.jsonl$/.test(n))
      .map(n => ({ id: n.slice(0, -6), at: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
  } catch {
    /* none yet */
  }
  const rest = [];
  for (const f of files) {
    if (open.some(o => o.id === f.id) || (rest.length >= most - open.length && f.id !== chosen)) continue;
    // What RemAI itself asked Claude, and scripts, are no conversations of the user.
    let head = '';
    try {
      const h = fs.openSync(path.join(dir, f.id + '.jsonl'), 'r'),
        b = Buffer.alloc(65536);
      try {
        head = b.toString('utf8', 0, fs.readSync(h, b, 0, b.length, 0));
      } finally {
        fs.closeSync(h);
      }
    } catch {
      continue;
    }
    const title = titleOf(f.id);
    if (!title || /"entrypoint":"sdk/.test(head)) continue;
    rest.push({ ...f, title, open: false, busy: false, hears: true });
  }
  return [...open.sort((a, b) => b.at - a.at), ...rest].map(t => ({ ...t, title: (t.title || 'A new conversation').slice(0, 80) }));
}

// A project in Claude Desktop has one chat that leads its threads. A thread that works on this PC is a conversation in a folder,
// and its first messages say which project it belongs to. That is the only place where the folder and the project come together.
const HEAD = 600000,
  known = new Map();
function belongs(file) {
  let size = 0;
  try {
    size = fs.statSync(file).size;
  } catch {
    return null;
  }
  const was = known.get(file);
  if (was && (was.done || was.size === size || was.size >= HEAD)) return was.of;
  let head = '';
  try {
    const f = fs.openSync(file, 'r'),
      b = Buffer.alloc(Math.min(size, HEAD));
    try {
      head = b.toString('utf8', 0, fs.readSync(f, b, 0, b.length, 0));
    } finally {
      fs.closeSync(f);
    }
  } catch {
    return null;
  }
  // Only an envelope at the start of a message counts, not one that somebody quotes.
  const id =
      /"content":(?:\[\{"type":"text","text":)?"(?:<system-reminder>[^"]{0,4000}?)?<wake[^>]{0,200}>(?:\\n|\s)*<project id=\\"(chan_\w{6,120})\\"/.exec(
        head
      )?.[1],
    name = id && new RegExp(`Project: \\\\"([^"\\\\]{1,80})\\\\" \\(id: .?${id}`).exec(head)?.[1];
  const of = id ? { id, name: name || 'your project' } : null;
  known.set(file, { size, of, done: !!name });
  return of;
}
const home = folder => path.join(HOME, '.claude', 'projects', path.resolve(folder).replace(/[^a-zA-Z0-9]/g, '-'));
// The project of the latest thread in this folder.
function leads(folder) {
  const dir = home(folder);
  let files = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter(n => /^[\w-]+\.jsonl$/.test(n))
      .map(n => ({ f: path.join(dir, n), at: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, 12);
  } catch {
    return null;
  }
  for (const { f } of files) {
    const of = belongs(f);
    if (of) return of;
  }
  return null;
}
const thread = (folder, session) => (/^[\w-]+$/.test(session || '') ? belongs(path.join(home(folder), session + '.jsonl')) : null);
// The main chat of the project `of`, as something to write to. It is reached through a thread of it that is open here, and only when that one hears.
const LEAD = 'lead-';
function lead(root, folder, id, of) {
  if (!of) return [];
  const set = connected(folder),
    all = running().filter(s => within(s.folder, folder) && thread(s.folder, s.id)?.id === of.id && (s.from > set || hears(root, s)));
  return [
    {
      id: LEAD + id,
      title: of.name,
      at: Math.max(0, ...all.map(s => s.at)),
      lead: true,
      open: all.length > 0,
      busy: all.length > 0 && all.every(s => s.busy),
      hears: true
    }
  ];
}
module.exports = { LEAD, lead, running, talks, met, leads, thread, belongs };
