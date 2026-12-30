// Commands a model runs by itself. How much it may do is set for each project:
//   listed  only the commands the user allowed
//   ask     anything else asks first
//   wide    nearly everything runs, and only what reaches out of the project,
//           sends something or destroys something asks first
// This reads the text of a command. It stops accidents and plain tricks, but a
// program a command starts has the rights of the user, so it is no wall.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { shell } = require('./run');
const { inside } = require('./projects');
const { decode } = require('./files');
const { blocks } = require('./diff');

const LEVELS = ['listed', 'ask', 'wide'],
  MOST = +process.env.REMAI_COMMAND || 5 * 60000,
  BIG = 2e6;
const plain = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd();

// The single commands of a line, or null when it does more than put them in a row.
function parts(line) {
  const out = [''];
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
      out[out.length - 1] += c;
      continue;
    }
    if (c === '"') quote = c;
    if (/[&|;]/.test(c)) {
      if (line[i + 1] === c) i++;
      out.push('');
      continue;
    }
    out[out.length - 1] += c;
  }
  return quote ? null : out.map(s => s.trim()).filter(Boolean);
}
const tricky = s => /[<>^`%!\n\r]|\$\(/.test(s);
// allowed: whole commands, or a beginning such as "npm run *".
function listed(line, allowed) {
  if (allowed.includes(line)) return true;
  const all = parts(line);
  if (!all?.length) return false;
  return all.every(
    p =>
      allowed.includes(p) ||
      (!tricky(p) && !/[&|;]/.test(p) && allowed.some(a => a.endsWith(' *') && (p === a.slice(0, -2) || p.startsWith(a.slice(0, -1)))))
  );
}
const START = '(^|[&|;(]|\\bcall\\s|/c\\s+"?|-c(ommand)?\\s+"?)\\s*"?([\\w.:\\\\/-]*[\\\\/])?',
  word = list => new RegExp(`${START}(${list})(\\.exe|\\.cmd|\\.bat)?"?(?=\\s|$|[&|;/])`, 'i');
const GIT =
  /\bgit(\.exe)?"?\s+(-\S+\s+(\S+\s+)?)*(commit|checkout|switch|reset|stash|merge|rebase|branch|worktree|add|restore|clean|push|pull|fetch|clone|remote|config|rm|tag|cherry-pick|revert|am|apply|filter-branch|gc|update-ref|submodule|init)\b/i;
const WATCH = [
  [
    word(
      'curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|ssh|scp|sftp|ftp|telnet|nc|ncat|bitsadmin|certutil|gh|start|explorer|rundll32|mshta'
    ),
    'It can send something out of this PC, or fetch and open something.'
  ],
  [
    /\b(npm|pnpm|yarn)(\.cmd)?\s+(publish|login|adduser|token|owner|config)\b|\b(npm|pnpm|yarn)(\.cmd)?\b.*\s(-g|--global|global)\b/i,
    'It changes something outside the project.'
  ],
  [word('rm|rd|rmdir|del|erase|remove-item|ri|format|diskpart|cipher|robocopy|clear-content'), 'It deletes files.'],
  [
    word(
      'reg|regedit|schtasks|sc|net|netsh|shutdown|taskkill|stop-process|icacls|takeown|attrib|setx|runas|wmic|winget|choco|scoop|msiexec|bcdedit|vssadmin|mklink|set-executionpolicy'
    ),
    'It changes something in Windows.'
  ],
  [/\s-e(nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{24,}/i, 'What it does is hidden in it.'],
  [/%\w+%|\$env:|\$home\b|(^|[\s"'=])~[\\/]|\\\\[\w.]+\\/i, 'It names a place outside the project.'],
  [
    /\.(env|npmrc|netrc|pem|pfx|kdbx)\b|[\\/]\.(git|ssh|aws|claude)([\\/]|\b)|\bid_(rsa|ed25519)\b/i,
    'It touches a file that can hold secrets or settings.'
  ]
];
// Paths that lead out of the folder.
function outside(line, folder) {
  for (const [, p] of line.matchAll(/(?:^|[\s"'=(,])((?:[A-Za-z]:[\\/]|\.\.?[\\/]|\.\.(?=$|[\s"']))[^\s"'|&;<>,)]*)/g))
    if (!inside(path.resolve(folder, p), folder)) return p;
  for (const [, p] of line.matchAll(/(?:^|[\s"'])([\w.-]+(?:[\\/][\w.-]+)*[\\/]\.\.[\\/][^\s"'|&;<>]*)/g))
    if (!inside(path.resolve(folder, p), folder)) return p;
  return '';
}
// { ok }, { no: why } or { ask: why }. own: RemAI takes care of git by itself there.
function judge(line, { level = 'listed', allowed = [], folder, web = false, own = false }) {
  line = String(line || '').trim();
  if (!line) return { no: 'There is no command.' };
  if (line.length > 2000 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line)) return { no: 'A command is one line of ordinary characters.' };
  if (own && GIT.test(line)) return { no: 'RemAI takes care of git here. Look with git status, git diff or git log only.' };
  const known = listed(line, allowed);
  if (known && !web) return { ok: true };
  if (known) return { ask: 'You allowed this command, but this chat has read web pages, and a page can talk a model into things.' };
  if (level === 'listed')
    return { no: `Only commands the user allowed run here${allowed.length ? `: ${allowed.join(', ')}` : ', and there are none yet'}.` };
  if (level === 'ask') return { ask: 'The model wants to run this in the project, with your rights.', always: !web && !GIT.test(line) };
  const said = line.replace(/\^|""/g, ''); // ways to write a word so that it is not seen
  const why =
    WATCH.find(([re]) => re.test(line) || re.test(said))?.[1] ||
    (GIT.test(line) && 'It changes something in git. Usually Claude looks at the work first.') ||
    (outside(line, folder) && `It names ${outside(line, folder)}, which is outside the project.`) ||
    (web && 'This chat has read web pages, and a page can talk a model into things.');
  return why ? { ask: why, always: !web && !GIT.test(line) } : { ok: true };
}

// Runs it in the folder. Something that never ends, such as a server, is stopped after a while, and what it said until then comes back.
async function run(line, folder, { signal, heard = () => {} }) {
  const late = AbortSignal.timeout(MOST),
    lines = [];
  let code = null;
  try {
    ({ code } = await shell(line, {
      cwd: folder,
      bare: true,
      signal: AbortSignal.any([signal, late].filter(Boolean)),
      line: l => {
        lines.push(l);
        if (lines.length > 20000) lines.shift();
        heard();
      }
    }));
  } catch (e) {
    if (signal?.aborted || !late.aborted) throw e;
  }
  const out = lines.map(plain).join('\n').trim();
  return `${code === null ? `It was stopped after ${Math.round(MOST / 60000)} minutes, because it did not end.` : code === 0 ? 'It worked.' : `It ended with error ${code}.`}\n${out || 'It said nothing.'}`;
}

/* ---------- What a command changed ---------- */
const git = (cwd, args) =>
  new Promise(ok =>
    execFile(
      'git',
      ['-c', 'core.fsmonitor=false', '-c', 'core.longpaths=true', ...args],
      { cwd, windowsHide: true, maxBuffer: 2e8, timeout: 60000, encoding: 'buffer' },
      (e, out) => ok(e ? null : out)
    )
  );
const bytes = f => {
  try {
    const s = fs.statSync(f);
    return s.isFile() ? (s.size > BIG ? Buffer.from(`${s.size} ${s.mtimeMs}`) : fs.readFileSync(f)) : null;
  } catch {
    return null;
  }
};
const same = (a, b) => (a && b ? a.equals(b) : (a ?? null) === (b ?? null));
// The files that differ from the last commit, with their bytes, or null outside git.
async function state(folder) {
  const up = await git(folder, ['rev-parse', '--show-cdup']);
  if (up == null || (await git(folder, ['rev-parse', '--verify', 'HEAD'])) == null) return null;
  const top = path.resolve(folder, up.toString().trim());
  const list = await git(folder, ['status', '--porcelain=v1', '-z', '-uall', '--no-renames', '--ignore-submodules=all', '--', '.']);
  if (list == null) return null;
  return {
    top,
    files: new Map(
      list
        .toString()
        .split('\0')
        .filter(Boolean)
        .slice(0, 3000)
        .map(l => {
          const f = path.join(top, l.slice(3));
          return [f, bytes(f)];
        })
    )
  };
}
// What changed since then: [{ path, before, after }]. big: too large to be put back.
async function since(folder, was) {
  const now = was && (await state(folder));
  if (!now) return [];
  const out = [];
  for (const f of new Set([...was.files.keys(), ...now.files.keys()])) {
    const before = was.files.has(f)
        ? was.files.get(f)
        : await git(was.top, ['cat-file', '--filters', `HEAD:${path.relative(was.top, f).replaceAll('\\', '/')}`]),
      after = bytes(f);
    if (!same(before, after))
      out.push({ path: f, before, after, ...((after?.length || 0) > BIG || (before?.length || 0) > BIG ? { big: true } : {}) });
  }
  return out;
}
const textOf = b => {
  if (b == null) return '';
  const t = decode(b).text.replace(/\r\n/g, '\n');
  return t.slice(0, 8000).includes('\0') ? null : t;
};
// For the screen: which lines changed. Pictures and other files without lines are only named.
const shown = list =>
  list.map(f => {
    const was = f.big ? null : textOf(f.before),
      now = f.big ? null : textOf(f.after);
    return { path: f.path, made: f.before == null, blocks: was == null || now == null ? [] : blocks(was, now) };
  });
module.exports = { shown, judge, run, state, since, parts, LEVELS };
