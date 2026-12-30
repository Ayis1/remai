// A map of a project for a model that has never seen it: the files that matter
// most, with the names they define. A file matters when many others use what it
// defines. Kept per project, and only files that changed are read again.
const fs = require('fs');
const path = require('path');
const { decode, writeJson } = require('./files');

const CODE = /\.(m?[jt]sx?|cjs|vue|svelte|py|cs|java|kt|go|rs|rb|php|swift|lua|dart|c|cc|cpp|cxx|h|hh|hpp|hxx|gd|ps1|sh)$/i;
const FILES = 4000,
  SIZE = 300000,
  NAMES = 9;
const NOT = new Set(
  'if for while switch catch return function else do try new class struct enum const let var async await static public private protected virtual override void int bool float double char auto default main test describe it constructor'.split(
    ' '
  )
);
// Definitions at the start of a line, in the languages above. The first group is the name.
const DEFINED = [
  /^[ \t]*(?:export\s+)?(?:default\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:public\s+|private\s+|internal\s+|abstract\s+|sealed\s+|static\s+|final\s+|partial\s+|data\s+)*(?:class|struct|enum(?:\s+class)?|interface|trait|type|protocol|record|object)\s+(?:[A-Z][A-Z0-9_]*_API\s+)?([A-Za-z_]\w+)(?!\w*\s*;)/gm,
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$]\w+)/gm,
  /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$]\w+)\s*=\s*(?:async\s*)?(?:function|\([^)\n]*\)\s*=>|\w+\s*=>)/gm,
  /^[ \t]*(?:async\s+)?def\s+([A-Za-z_]\w+)/gm,
  /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w+)/gm,
  /^[ \t]*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w+)/gm,
  /^[ \t]*(?:(?:public|private|internal|override|suspend|open)\s+)*fun\s+([A-Za-z_]\w+)/gm,
  /^[\w:<>*&~,\t ]+?\b(?:[A-Za-z_]\w*::)?([A-Za-z_]\w+)\s*\([^;{}\n]*\)\s*(?:const\s*)?(?:override\s*)?\{?\s*$/gm, // C, C++, C#, Java
  /^ {2}(?:async\s+|static\s+|\*\s*)*([a-zA-Z_]\w+)\([^)\n]*\)\s*\{/gm // methods in JavaScript
];
const namesIn = text => {
  const out = new Map();
  for (const re of DEFINED)
    for (const m of text.matchAll(re))
      if (!NOT.has(m[1]) && m[1].length > 2 && !/^([A-Z][A-Z0-9]*_[A-Z0-9_]*|Super)$/.test(m[1]) && !out.has(m[1])) out.set(m[1], m.index);
  return [...out]
    .sort((a, b) => a[1] - b[1])
    .map(n => n[0])
    .slice(0, 60);
};
const wordsIn = text => [...new Set(text.match(/[A-Za-z_]\w{2,}/g) || [])];

// files: full paths. keep: where to remember what was read. Returns [{ file, names, score }], the most used first.
function survey(folder, files, keep) {
  let old = {};
  try {
    old = JSON.parse(fs.readFileSync(keep, 'utf8'));
  } catch {
    /* the first time */
  }
  const seen = {};
  let fresh = false;
  for (const f of files.filter(f => CODE.test(f)).slice(0, FILES)) {
    const rel = path.relative(folder, f).replaceAll('\\', '/');
    let st;
    try {
      st = fs.statSync(f);
    } catch {
      continue;
    }
    const print = `${st.size}-${Math.round(st.mtimeMs)}`;
    if (old[rel]?.print === print) {
      seen[rel] = old[rel];
      continue;
    }
    fresh = true;
    if (st.size > SIZE) {
      seen[rel] = { print, names: [], uses: [] };
      continue;
    }
    let text;
    try {
      text = decode(fs.readFileSync(f)).text.replace(/\r\n/g, '\n');
    } catch {
      continue;
    }
    seen[rel] = { print, names: namesIn(text), words: wordsIn(text) };
  }
  const all = new Set(Object.values(seen).flatMap(f => f.names));
  for (const f of Object.values(seen))
    if (f.words) {
      f.uses = f.words;
      delete f.words;
    }
  const used = new Map();
  for (const f of Object.values(seen)) for (const w of f.uses) if (all.has(w)) used.set(w, (used.get(w) || 0) + 1);
  if (fresh || Object.keys(old).length !== Object.keys(seen).length) {
    fs.mkdirSync(path.dirname(keep), { recursive: true });
    writeJson(keep, seen);
  }
  const many = new Map();
  for (const f of Object.values(seen)) for (const n of f.names) many.set(n, (many.get(n) || 0) + 1);
  // A name that is defined everywhere says little about any one file.
  return Object.entries(seen)
    .map(([file, f]) => ({
      file,
      names: f.names,
      score: f.names.reduce((n, x) => n + Math.max(0, (used.get(x) || 0) - 1) / many.get(x) ** 2, 0)
    }))
    .sort((a, b) => b.score - a.score);
}

// The map as text. about: what the work is about, so the files it names come first.
function draw(list, { about = '', most = 3600 } = {}) {
  if (!list.length) return '';
  const said = new Set(
      wordsIn(about)
        .map(w => w.toLowerCase())
        .filter(w => w.length > 3)
    ),
    hit = f =>
      (wordsIn(f.file.replace(/[/.-]/g, ' ')).some(w => said.has(w.toLowerCase())) ? 1 : 0) +
      (f.names.some(n => said.has(n.toLowerCase())) ? 1 : 0);
  const best = [...list].sort((a, b) => hit(b) - hit(a) || b.score - a.score),
    out = [];
  let size = 0;
  for (const f of best) {
    const l = f.file + (f.names.length ? `: ${f.names.slice(0, NAMES).join(', ')}${f.names.length > NAMES ? ', ...' : ''}` : '');
    if (size + l.length > most) break;
    out.push([f.file, l]);
    size += l.length + 1;
  }
  out.sort((a, b) => a[0].localeCompare(b[0]));
  return `A map of the project, with ${out.length < list.length ? `the ${out.length} most used of ${list.length} code files` : 'its code files'} and what they define:\n${out.map(o => o[1]).join('\n')}`;
}
const mapOf = (root, project, shared, folder, how) => {
  try {
    return draw(survey(folder, shared.find('*', 20000), path.join(root, 'maps', project.id + '.json')), how);
  } catch {
    return '';
  }
};
module.exports = { survey, draw, mapOf };
