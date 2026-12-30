// A model reads the documents of a project and suggests its rules and settings.
// It only suggests: the user picks what is kept. What it says is checked here,
// because a small model makes things up: a rule has to name the words it comes
// from, a topic a heading that exists, a limit files that exist, and a command
// has to stand in the project already.
const fs = require('fs');
const path = require('path');
const { documents } = require('./rules');
const { under } = require('./globs');
const { take, ask } = require('./form');

const READ = 70000,
  EACH = 26000; // characters of documents it is shown, and of one
const SKIP =
  /^(node_modules|\.git|\.vs|\.idea|dist|build|out|bin|obj|target|venv|\.venv|__pycache__|Binaries|Intermediate|Saved|DerivedDataCache|Library|Temp)$/i;
const list = (properties, required) => ({ type: 'array', items: { type: 'object', properties, required } }),
  text = { type: 'string' };
const FORM = {
  type: 'object',
  properties: {
    rules: list({ text, quote: text }, ['text', 'quote']),
    topics: list({ name: text, file: text, heading: text, when: { type: 'array', items: text } }, ['name', 'file', 'heading', 'when']),
    limits: list({ files: text, why: text }, ['files', 'why']),
    checks: list({ command: text, why: text }, ['command', 'why'])
  },
  required: ['rules', 'topics', 'limits', 'checks']
};

// Files and folders of the project, up to a number, without what is made by tools.
function tree(folder, most = 4000) {
  const files = [],
    dirs = [['', 0]];
  while (dirs.length && files.length < most) {
    const [dir, deep] = dirs.shift();
    let l = [];
    try {
      l = fs.readdirSync(path.join(folder, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of l) {
      const rel = path.posix.join(dir, d.name);
      if (d.isDirectory()) {
        if (!SKIP.test(d.name) && deep < 7) dirs.push([rel, deep + 1]);
      } else if (d.isFile()) files.push(rel);
    }
  }
  return files.slice(0, most);
}
const headings = t => {
  let code = false;
  return t
    .split('\n')
    .filter(l => {
      if (/^\s*(```|~~~)/.test(l)) code = !code;
      return !code && /^#{1,4}\s+\S/.test(l);
    })
    .map(l =>
      l
        .replace(/^#+\s*/, '')
        .replace(/\s*#+\s*$/, '')
        .trim()
    );
};
const low = s =>
  String(s)
    .toLowerCase()
    .replace(/[`*_"'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
// Commands that stand in the documents or in the project, one for each line or piece of code.
function commands(docs, files, likely) {
  const out = new Set(likely);
  for (const d of docs) {
    for (const m of d.text.matchAll(/`([^`\n]{3,200})`/g)) out.add(m[1].trim());
    for (const m of d.text.matchAll(/```[^\n]*\n([\s\S]*?)```/g))
      for (const l of m[1].split('\n'))
        if (l.trim())
          out.add(
            l
              .trim()
              .replace(/^[$>]\s*/, '')
              .replace(/\s+#\s.*$/, '')
          );
  }
  return out;
}
// A check reads, builds or tests. What sends, installs, deletes or stays open is none.
const HARMFUL =
  /\b(push|publish|deploy|install|uninstall|rm|del|rmdir|remove|clean|reset|checkout|commit|serve|start|watch|dev|play|format|curl|irm|iwr|invoke\w*)\b|[|&;<>]/i;

// What the model is asked, with everything it needs, because it cannot look for itself.
function gather(project, rules, likely = []) {
  const files = tree(project.folder),
    docs = [];
  let left = READ;
  for (const d of documents(project.folder)) {
    let t;
    try {
      t = fs.readFileSync(path.join(project.folder, d.file), 'utf8').replace(/\r\n/g, '\n');
    } catch {
      continue;
    }
    const part = t.slice(0, Math.max(0, Math.min(EACH, left)));
    docs.push({ file: d.file, text: t, part });
    left -= part.length;
  }
  const count = new Map();
  for (const f of files)
    for (let d = path.posix.dirname(f), n = 0; d !== '.' && n < 7; d = path.posix.dirname(d), n++) count.set(d, (count.get(d) || 0) + 1);
  const folders = [...count]
      .filter(([d, n]) => d.split('/').length <= 3 && (n > 1 || count.size < 60))
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(0, 90)
      .map(([d, n]) => `${d}/ (${n})`),
    top = files.filter(f => !f.includes('/')).slice(0, 40);
  const kinds = new Map();
  for (const f of files) {
    const e = path.posix.extname(f);
    if (e) kinds.set(e, (kinds.get(e) || 0) + 1);
  }
  const now = rules.items
    .map(i =>
      i.kind === 'rule'
        ? `- ${i.text}`
        : i.kind === 'limit'
          ? `- may not change ${i.text}`
          : `- topic "${i.name}" from ${i.file}, "${i.heading}", for ${i.when.join(', ')}`
    )
    .join('\n');
  const said = [
    `Small local models work on the project "${project.name}". They only know what they are told, so they need good rules. Read what follows and suggest what is missing.`,
    `RULES: short orders in one or two sentences that hold for every piece of work, such as where something belongs, what must never be done, and conventions a stranger would break. Only what stands in the documents. In "quote" copy 5 to 15 words from the document word for word that say it. Leave out what is obvious, what is about people or releases, and what the rules there are now already say. At most 8.`,
    `TOPICS: parts of a document that matter only for some files. "file" and "heading" exactly as listed below, "when" the folders or files it is for, such as src/net/ or *.sql. At most 6.`,
    `LIMITS: files or folders a small model should never change, such as documents, settings, licences, generated files and binary files. A folder ends with /. At most 6.`,
    `CHECKS: commands from the documents or the list below that test or build the project and end by themselves. At most 3.`,
    'An empty list is a good answer where nothing is missing.',
    `<now>\n${now || 'There are no rules yet.'}\n${(project.checks || [])
      .filter(c => c.state === 'yes')
      .map(c => `- check: ${c.command}`)
      .join('\n')}</now>`,
    `<files>\n${top.join('\n')}\n${folders.join('\n')}\nKinds: ${[...kinds]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([e, n]) => `${e} ${n}`)
      .join(', ')}\n</files>`,
    likely.length ? `<commands>\n${likely.join('\n')}\n</commands>` : '',
    ...docs
      .filter(d => d.part || headings(d.text).length)
      .map(
        d =>
          `<document file="${d.file}">\nHeadings: ${headings(d.text).slice(0, 80).join(' | ') || 'none'}\n\n${d.part}${d.part.length < d.text.length ? '\n[the rest is not shown]' : ''}\n</document>`
      ),
    ask(FORM)
  ]
    .filter(Boolean)
    .join('\n\n');
  return { text: said, docs, files, likely };
}
// What of an answer holds. Returns { items: [{ kind, ..., why }], dropped }.
function sift(data, { docs, files, likely }, rules, project) {
  const items = [],
    all = low(docs.map(d => d.text).join('\n')),
    known = commands(docs, files, likely);
  let dropped = 0;
  const no = () => {
    dropped++;
  };
  const words = s =>
      new Set(
        low(s)
          .split(/[^\p{L}\p{N}_]+/u)
          .filter(w => w.length > 3)
      ),
    alike = (a, b) => {
      const x = words(a),
        y = words(b);
      let n = 0;
      for (const w of x) if (y.has(w)) n++;
      return n / Math.max(1, Math.min(x.size, y.size)) > 0.7;
    };
  const matching = w => {
      try {
        const f = under(w);
        return files.some(f);
      } catch {
        return false;
      }
    },
    slashed = s =>
      String(s)
        .trim()
        .replaceAll('\\', '/')
        .replace(/^\.?\//, '')
        .replace(/\/\*{1,2}$/, '/');
  for (const r of data.rules.slice(0, 12)) {
    const q = low(r.quote),
      t = r.text.replace(/\s+/g, ' ').trim(),
      from = q.length >= 12 && docs.find(d => low(d.text).includes(q));
    if (
      !from ||
      !all.includes(q) ||
      t.length < 15 ||
      t.length > 400 ||
      [...rules.of('rule'), ...items.filter(i => i.kind === 'rule')].some(x => alike(x.text, t))
    ) {
      no();
      continue;
    }
    items.push({ kind: 'rule', text: t, why: `${from.file}: “${r.quote.replace(/\s+/g, ' ').trim().slice(0, 160)}”` });
  }
  for (const t of data.topics.slice(0, 8)) {
    const when = [...new Set((t.when || []).map(slashed))].filter(w => w && matching(w)),
      one = { kind: 'topic', name: t.name.slice(0, 80), file: slashed(t.file), heading: t.heading, when };
    try {
      if (
        !when.length ||
        [...rules.of('topic'), ...items].some(
          x => x.kind === 'topic' && x.file === one.file && low(x.heading) === low(one.heading.replace(/^#+\s*/, ''))
        )
      )
        throw 0;
      items.push({ ...rules.clean(one), why: '' });
    } catch {
      no();
    }
  }
  for (const l of data.limits.slice(0, 8)) {
    const f = slashed(l.files);
    if (
      !f ||
      /^[*./]+$/.test(f) ||
      !matching(f) ||
      (files.length > 20 && files.filter(under(f)).length > files.length * 0.8) ||
      [...rules.of('limit'), ...items.filter(i => i.kind === 'limit')].some(
        x => low(x.text) === low(f) || (x.text.endsWith('/') && low(f).startsWith(low(x.text)))
      )
    ) {
      no();
      continue;
    }
    items.push({ kind: 'limit', text: f, why: String(l.why).slice(0, 160) });
  }
  for (const c of data.checks.slice(0, 4)) {
    const line = String(c.command).replace(/\s+/g, ' ').trim();
    if (
      ![...known].some(k => k.replace(/\s+/g, ' ') === line) ||
      HARMFUL.test(line) ||
      !/\s|[\\/.]/.test(line) ||
      (project.checks || []).some(x => x.command === line) ||
      items.some(i => i.kind === 'check' && i.text === line)
    ) {
      no();
      continue;
    }
    items.push({ kind: 'check', text: line, why: String(c.why).slice(0, 160) });
  }
  return { items, dropped };
}
// One round with a model, and a second one when its answer is no form. Returns { items, dropped }.
async function advise({ ollama, model, project, rules, likely, context, signal, say = () => {} }) {
  const g = gather(project, rules, likely);
  if (!g.docs.length && !likely.length)
    throw new Error(
      'There is no document in this project that a model could read, such as a README.md. Add a rule yourself, or ask Claude to write them.'
    );
  const messages = [{ role: 'user', content: g.text }];
  let why = '';
  for (let i = 0; i < 2; i++) {
    let out = '',
      n = 0;
    for await (const p of ollama.chat(
      await ollama.request({
        model,
        messages,
        think: false,
        odds: false,
        form: FORM,
        context,
        options: { temperature: 0.2, num_predict: 4000 }
      }),
      signal
    )) {
      out += p.message?.content || '';
      if (p.message?.content && ++n % 10 === 1) say(n);
    }
    const r = take(out, FORM);
    if (r.data) return sift(r.data, g, rules, project);
    why = r.why;
    messages.push({ role: 'assistant', content: out.slice(0, 4000) }, { role: 'user', content: `${why} Answer again.` });
  }
  throw new Error(`The model did not give an answer that can be used. ${why} Try it with another model.`);
}
// Keeps what the user picked. by: whose name stands at the change.
function keep(projects, rules, id, items, model) {
  const add = items
    .filter(i => /^(rule|topic|limit)$/.test(i.kind))
    .map(({ kind, text, name, file, heading, when }) => (kind === 'topic' ? { kind, name, file, heading, when } : { kind, text }));
  if (add.length) rules.write({ add }, 'you', `Suggested by ${model}`);
  for (const c of items.filter(i => i.kind === 'check')) projects.setCheck(id, c.text, 'yes');
}
module.exports = { advise, gather, sift, keep, tree };
