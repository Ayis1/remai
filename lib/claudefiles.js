// @ts-check
// Everything RemAI knows about where Claude Code keeps its own files, in one place. None of it is promised by
// Claude Code, so a new version of it can move things. Then this file changes, and check() says what no longer fits.
const fs = require('fs');
const os = require('os');
const path = require('path');

/** REMAI_CLAUDE_HOME: another home, for tests, so that none touches the real one. */
const HOME = process.env.REMAI_CLAUDE_HOME || os.homedir();
/** Claude's settings for all folders, with its connectors and the folders it knows. */
const setupFile = () => path.join(HOME, '.claude.json');
/** One folder for each folder Claude worked in, with a .jsonl file for each conversation. */
const transcriptsRoot = () => path.join(HOME, '.claude', 'projects');
const transcriptsOf = folder => path.join(transcriptsRoot(), path.resolve(folder).replace(/[^a-zA-Z0-9]/g, '-'));
/** One small file for each session that is open now, named after its process. */
const sessionsDir = () => path.join(HOME, '.claude', 'sessions');
/** The settings of one folder that are the user's alone, where the hooks stand. */
const ownSettings = folder => path.join(folder, '.claude', 'settings.local.json');

/** The conversations in a folder, newest first: { id, file, at }. */
function transcripts(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter(n => /^[\w-]+\.jsonl$/.test(n))
      .map(n => ({ id: n.slice(0, -6), file: path.join(dir, n), at: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}
const beginning = (file, most = 65536) => {
  const h = fs.openSync(file, 'r'),
    b = Buffer.alloc(most);
  try {
    return b.toString('utf8', 0, fs.readSync(h, b, 0, most, 0));
  } finally {
    fs.closeSync(h);
  }
};
const dirs = dir => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return null;
  }
};

/**
 * Whether Claude Code's files still look the way RemAI reads them, for one folder.
 * @returns {{ name: string, ok: boolean | null, why: string }[]} ok null: nothing to judge by yet
 */
function check(folder) {
  const out = [],
    say = (name, ok, why) => out.push({ name, ok, why });
  const all = dirs(transcriptsRoot());
  say(
    'Claude Code keeps its conversations where RemAI looks',
    !!all,
    all
      ? `${all.length} folders in ${transcriptsRoot()}`
      : `${transcriptsRoot()} is not there. Claude Code is not installed, was never used, or keeps them elsewhere now.`
  );
  const mine = transcripts(transcriptsOf(folder));
  say(
    'Conversations about this folder are found',
    mine.length ? true : null,
    mine.length
      ? `${mine.length}, the latest from ${new Date(mine[0].at).toLocaleString('en-GB')}`
      : 'None yet. When Claude Code has worked in this folder and this still says none, it names its folders differently now.'
  );
  if (mine.length) {
    let fits = false;
    try {
      const lines = beginning(mine[0].file).split('\n').slice(0, 40);
      fits = lines.some(l => {
        try {
          const r = JSON.parse(l);
          return typeof r.sessionId === 'string' && typeof r.cwd === 'string' && typeof r.type === 'string';
        } catch {
          return false;
        }
      });
    } catch {
      /* fits stays false */
    }
    say(
      'A conversation can be read',
      fits,
      fits ? 'Its lines have the fields RemAI reads.' : 'The latest one has no line with sessionId, cwd and type, so its form changed.'
    );
  }
  const open = dirs(sessionsDir());
  let good = 0;
  for (const n of (open || []).filter(n => /^\d+\.json$/.test(n))) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(sessionsDir(), n), 'utf8'));
      if (s.sessionId && s.cwd && s.pid) good++;
    } catch {
      /* one that is being written */
    }
  }
  say(
    'Open sessions of Claude can be seen',
    open ? (good ? true : null) : false,
    !open
      ? `${sessionsDir()} is not there, so RemAI cannot tell which conversations are open.`
      : good
        ? `${good} with the fields RemAI reads`
        : 'None is open now, so there is nothing to judge by.'
  );
  return out;
}
module.exports = { HOME, setupFile, transcriptsRoot, transcriptsOf, sessionsDir, ownSettings, transcripts, beginning, check };
