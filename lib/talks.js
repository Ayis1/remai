// The conversations of Claude Code in a project: which are open now, what they
// are called, and whether they hear what the user writes in RemAI. All of it is
// read from what Claude Code keeps on this PC. Nothing is written there.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = process.env.REMAI_CLAUDE_HOME || os.homedir();
const read = (f, or) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return or; } };
const plain = f => path.resolve(f).replaceAll('\\', '/').toLowerCase(), within = (f, folder) => plain(f) === plain(folder) || plain(f).startsWith(plain(folder) + '/');
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// The ones that are open. Claude Code keeps a small file for each while it runs.
function running() {
  const dir = path.join(HOME, '.claude', 'sessions'); let names = []; try { names = fs.readdirSync(dir).filter(n => /^\d+\.json$/.test(n)); } catch { return []; }
  return names.map(n => read(path.join(dir, n), {})).filter(s => s.sessionId && s.cwd && !/^sdk/.test(s.entrypoint || '') && alive(+s.pid)).map(s => ({ id: s.sessionId, folder: s.cwd, title: String(s.name || ''), from: s.startedAt || 0, at: s.updatedAt || s.startedAt || 0, busy: s.status === 'busy' }));
}
// met.json: when bridge/hear.js last ran in a conversation, which is the proof that it hears.
const met = root => read(path.join(root, 'met.json'), {});
const hears = (root, s, known = met(root)) => known[s.id] >= s.from || fs.existsSync(path.join(root, 'waiting', s.id.replace(/[^\w-]/g, '') + '.txt'));

// titleOf(session): what Claude called a conversation. chosen: the one the user picked for this project.
// Returns the open ones first and then the latest others: [{ id, title, at, open, busy, hears }].
function talks(root, folder, titleOf, chosen, most = 5) {
  let set = Infinity; try { set = fs.statSync(path.join(folder, '.claude', 'settings.local.json')).mtimeMs; } catch { /* not connected */ } // one that was started after that has it
  const known = met(root), open = running().filter(s => within(s.folder, folder)).map(s => ({ id: s.id, title: titleOf(s.id) || s.title, at: s.at, open: true, busy: s.busy, hears: s.from > set || hears(root, s, known) }));
  const dir = path.join(HOME, '.claude', 'projects', path.resolve(folder).replace(/[^a-zA-Z0-9]/g, '-')); let files = []; try { files = fs.readdirSync(dir).filter(n => /^[\w-]+\.jsonl$/.test(n)).map(n => ({ id: n.slice(0, -6), at: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.at - a.at); } catch { /* none yet */ }
  const rest = []; for (const f of files) {
    if (open.some(o => o.id === f.id) || rest.length >= most - open.length && f.id !== chosen) continue;
    // What RemAI itself asked Claude, and scripts, are no conversations of the user.
    let head = ''; try { const h = fs.openSync(path.join(dir, f.id + '.jsonl'), 'r'), b = Buffer.alloc(65536); try { head = b.toString('utf8', 0, fs.readSync(h, b, 0, b.length, 0)); } finally { fs.closeSync(h); } } catch { continue; }
    const title = titleOf(f.id); if (!title || /"entrypoint":"sdk/.test(head)) continue; rest.push({ ...f, title, open: false, busy: false, hears: true });
  }
  return [...open.sort((a, b) => b.at - a.at), ...rest].map(t => ({ ...t, title: (t.title || 'A new conversation').slice(0, 80) }));
}
module.exports = { running, talks, met };
