// Reviews with proof. Every finding has to quote its line, the line has to be
// there, and then the model gets each finding alone, with the task to show that
// it is wrong. What does not hold is dropped, and Claude is told how many.
const path = require('path');

const MOST = 30,
  AROUND = 60;
const FORM = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'integer' },
          quote: { type: 'string' },
          problem: { type: 'string' },
          proof: { type: 'string' },
          weight: { type: 'string', enum: ['high', 'medium', 'low'] }
        },
        required: ['file', 'line', 'quote', 'problem', 'proof', 'weight']
      }
    }
  },
  required: ['findings']
};
const VERDICT = {
  type: 'object',
  properties: { reason: { type: 'string' }, verdict: { type: 'string', enum: ['real', 'wrong', 'unclear'] } },
  required: ['reason', 'verdict']
};
const HOW = `Write down each problem as a finding:
- file and line: where it is
- quote: that one line, copied exactly
- problem: what goes wrong, in one or two sentences
- proof: the input or the steps that make it go wrong, and what the code then does
- weight: high, medium or low
Go through the code one function at a time. For each one, note what its name, its comments and its callers promise, take one example with real values, follow it line by line, and compare what comes out with what was promised.
Only findings you can prove from the text you see. No matters of taste, no guesses about code you cannot see. When there is nothing, give an empty list.`;
// A long file is looked at in turns, a few functions at a time, because a model that has all of it to judge at once skims. It sees the whole file each time.
const TURN = 70;
function turns(text) {
  const l = text.split('\n'),
    out = [];
  let from = 0;
  while (l.length - from > TURN * 1.5) {
    let best = from + TURN,
      far = Infinity; // between two functions: an empty line, and then one that is hardly indented
    for (let i = from + TURN / 2; i < from + TURN * 1.5; i++)
      if (!l[i - 1].trim() && l[i].trim()) {
        const d = /^\s*/.exec(l[i])[0].length * 20 + Math.abs(i - from - TURN);
        if (d < far) {
          far = d;
          best = i;
        }
      }
    out.push([from + 1, best]);
    from = best;
  }
  return [...out, [from + 1, l.length]];
}
const plain = t =>
  String(t || '')
    .replace(/^\s*\d*\s*[+-]?\s*(?=\S)/, '')
    .replace(/\s+/g, ' ')
    .trim();
const flat = t =>
  String(t || '')
    .replace(/\s+/g, ' ')
    .trim();
const slash = p =>
  String(p || '')
    .replaceAll('\\', '/')
    .toLowerCase();

// Where the quote really is: { file, line, lines, at }, or null. files: [{ path, label, lines: [number, text, near] }]
function find(f, files) {
  const asked = slash(f.file).replace(/ \(.*\)$/, ''),
    mine = files.filter(x => {
      const p = slash(x.path);
      return (
        asked &&
        (p === asked || p.endsWith('/' + asked.replace(/^(\.\/|\/)+/, '')) || path.posix.basename(p) === path.posix.basename(asked))
      );
    });
  const wanted = [
    ...new Set(
      String(f.quote || '')
        .split('\n')
        .flatMap(l => [flat(l), plain(l)])
        .filter(l => l.length > 2)
    )
  ];
  if (!wanted.length) return null;
  for (const same of [(a, b) => a === b, (a, b) => b.length > 7 && a.includes(b)])
    for (const file of mine) {
      const hits = file.lines.flatMap((l, i) => (wanted.some(w => same(flat(l[1]), w)) ? [i] : []));
      if (!hits.length) continue;
      const at = hits.sort((a, b) => Math.abs(file.lines[a][2] - f.line) - Math.abs(file.lines[b][2] - f.line))[0];
      return { file, at, line: file.lines[at][2], gone: file.lines[at][0] == null };
    }
  return null;
}
// Sorts out what quotes nothing and what was said twice.
function sift(list, files) {
  const held = [],
    missing = [],
    had = new Set();
  for (const f of list) {
    const place = find(f, files);
    if (!place) {
      missing.push(f);
      continue;
    }
    const key = `${place.file.path}:${place.line}`;
    if (had.has(key) && held.some(h => h.key === key && alike(h.problem, f.problem))) continue;
    had.add(key);
    held.push({ ...f, key, place, line: place.line, quote: flat(place.file.lines[place.at][1]) });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  held.sort((a, b) => rank[a.weight] - rank[b.weight]);
  return { held: held.slice(0, MOST), missing, over: Math.max(0, held.length - MOST) };
}
const words = t =>
  new Set(
    (
      String(t)
        .toLowerCase()
        .match(/[a-zæøå_]{4,}/g) || []
    ).map(w => w.replace(/(ing|ed|es|s)$/, ''))
  );
function alike(a, b, most = 0.5) {
  const x = words(a),
    y = words(b),
    both = [...x].filter(w => y.has(w)).length;
  return both >= 2 && both / Math.min(x.size, y.size) >= most;
}

// What the second look is given: the finding and the code around it, and nothing the first look thought.
function doubt(f, name) {
  const { lines } = f.place.file,
    part = lines
      .slice(Math.max(0, f.place.at - AROUND), f.place.at + AROUND + 1)
      .map(l => `${l[0] == null ? '    -' : String(l[0]).padStart(5)}| ${l[1]}`)
      .join('\n')
      .slice(0, 14000);
  return `Somebody says there is a mistake in this code. Try to show that they are wrong: look for the check, the condition or the caller that makes it right, and follow the code line by line with the case they name.

File ${name}. Lines with - in place of a number were taken out by the change:
${part}

They say about line ${f.line}, \`${f.quote}\`:
${f.problem}
${f.proof}

First give the reason in at most three sentences, naming lines. Then the verdict: wrong when the code shows that it cannot happen, when it is only a matter of taste, or when it says something about the code that is not true. real when you followed it and it does go wrong. unclear when it depends on code you cannot see.`;
}
const rel = (f, home) => {
  const r = home ? path.relative(home, f.place.file.path) : '';
  return (r && !r.startsWith('..') ? r : f.place.file.path).replaceAll('\\', '/');
};
function text({ kept, wrong, missing, over }, home) {
  const out = kept.map(
    (f, i) =>
      `${i + 1}. ${rel(f, home)}:${f.line} (${f.weight}${f.verdict === 'unclear' ? ', depends on code it could not see' : f.verdict ? '' : ', no second look'})${f.place.gone ? ' in a line that was taken out' : ''}\n   ${f.problem}\n   Line: ${f.quote}\n   Proof: ${f.proof}`
  );
  const said = [
    wrong.length &&
      `${wrong.length} did not hold when the model tried to disprove ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.map(f => `${rel(f, home)}:${f.line} ${f.problem.split(/(?<=\.)\s/)[0].slice(0, 90)}`).join('; ')}`,
    missing.length && `${missing.length} quoted a line that is not there`,
    over && `${over} more were not looked at`
  ].filter(Boolean);
  return [kept.length ? out.join('\n\n') : 'Nothing was found that holds.', said.length && `Dropped: ${said.join('. ')}.`]
    .filter(Boolean)
    .join('\n\n');
}
module.exports = { turns, FORM, VERDICT, HOW, find, sift, doubt, text, alike, rel };
