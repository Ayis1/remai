// Claude Desktop, the Chat tab. It has no project folder, and it reads its
// connectors from a file of its own when it starts. RemAI adds itself there, next to
// what is there already, and only when the user presses the button for it.
const fs = require('fs');
const path = require('path');
const { writeJson } = require('./files');

const NAME = 'claude_desktop_config.json';
// Where Windows versions of Claude Desktop keep that file. REMAI_DESKTOP: one folder, for tests.
function homes(env = process.env) {
  if (env.REMAI_DESKTOP) return fs.existsSync(env.REMAI_DESKTOP) ? [env.REMAI_DESKTOP] : [];
  if (env.REMAI_CLAUDE_HOME) return []; // a test must never touch the real one
  const local = env.LOCALAPPDATA || '',
    all = [path.join(env.APPDATA || '', 'Claude')],
    sub = (dir, ...more) => {
      try {
        return fs
          .readdirSync(dir)
          .filter(n => /^claude_/i.test(n))
          .map(n => path.join(dir, n, ...more));
      } catch {
        return [];
      }
    };
  all.push(...sub(path.join(local, 'Claude-Data')), ...sub(path.join(local, 'Packages'), 'LocalCache', 'Roaming', 'Claude'));
  return all.filter(d => fs.existsSync(path.join(d, NAME)) || fs.existsSync(path.join(d, 'config.json')));
}
const read = dir => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, NAME), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new Error(`${path.join(dir, NAME)} could not be read, so it was left as it is.`);
  }
};
const has = dir => {
  try {
    return !!read(dir).mcpServers?.remai;
  } catch {
    return false;
  }
};
const state = () => {
  const all = homes();
  return { there: all.length > 0, on: all.length > 0 && all.every(has) };
};
function link(server, on = true) {
  const all = homes();
  if (!all.length) throw new Error('Claude Desktop was not found on this PC. Install it, open it once, and try again.');
  for (const [dir, setup] of all.map(d => [d, read(d)])) {
    const { remai: _, ...rest } = setup.mcpServers || {},
      file = path.join(dir, NAME),
      kept = file + '.before-remai';
    if (on && fs.existsSync(file) && !fs.existsSync(kept)) fs.copyFileSync(file, kept);
    writeJson(file, { ...setup, mcpServers: on ? { ...rest, remai: { command: 'node', args: [server] } } : rest });
  }
  return state();
}
module.exports = { state, link, homes };
