// The tools of a job from Claude that works by itself. They reach one folder
// only: the project, or the separate copy the job works in. Everything a model
// asks for is checked here, whatever it was told.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Toolbox } = require('./toolbox');
const { Edits, GUARDED } = require('./edits');
const { inside } = require('./projects');
const { under } = require('./globs');
const checks = require('./checks');
const copy = require('./copy');
const commands = require('./commands');

const RESULT = 9000; // characters of one result
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } }
});
const slash = p => p.replaceAll('\\', '/');

class Desk extends Toolbox {
  // folder: where it works. home: the project's own folder. files: Map rel -> { before, after } of what it changed.
  // may: patterns of what may change, or nothing for everything. check(command): runs it. ask(question): gets an answer.
  constructor(o) {
    super(o);
    Object.assign(this, o);
    this.folder = fs.realpathSync(o.folder);
    this.view = Object.create(o.shared);
    this.view.roots = () => [this.folder];
  }

  async prepare() {
    const offered = new Map(),
      add = (spec, kind) => offered.set(spec.function.name, { spec, kind });
    add(
      fn(
        'find_files',
        'List files of the project by name.',
        { pattern: { type: 'string', description: 'Such as *.cpp or src/**/skill*.js' } },
        ['pattern']
      ),
      'files'
    );
    add(
      fn(
        'search_files',
        'Find lines of text in the project, with file and line number.',
        {
          text: { type: 'string' },
          pattern: { type: 'string', description: 'Only in files like this, such as *.json' },
          regex: { type: 'boolean', description: 'true when text is a regular expression' },
          around: { type: 'integer', description: 'Lines to show before and after each hit, 0 to 10' }
        },
        ['text']
      ),
      'files'
    );
    add(
      fn(
        'read_file',
        'Read a file of the project. Every line comes with its number.',
        { path: { type: 'string' }, from_line: { type: 'integer', description: 'Leave out to start at the top' } },
        ['path']
      ),
      'files'
    );
    if (this.write)
      add(
        fn(
          'edit_file',
          'Change a file, or make a new one. Read the file first.',
          {
            path: { type: 'string' },
            old: {
              type: 'string',
              description:
                'The lines to replace, copied exactly and without line numbers, enough of them to be in only one place. Empty for a new file'
            },
            new: { type: 'string', description: 'The lines that replace them. Empty to remove them' }
          },
          ['path', 'old', 'new']
        ),
        'edit'
      );
    if (this.commands?.length)
      add(
        fn(
          'run_check',
          this.commands.length === 1
            ? `Run ${this.commands[0]} and get what it says.`
            : 'Run one of the allowed commands and get what it says.',
          this.commands.length === 1 ? {} : { command: { type: 'string', enum: this.commands } },
          []
        ),
        'check'
      );
    const t = this.terminal;
    if (t && (t.level !== 'listed' || t.allowed.some(c => !this.commands?.includes(c))))
      add(
        fn(
          'run_command',
          `Run a command in the folder of the project and get what it says, in cmd.exe on Windows. It cannot be typed into, and RemAI takes care of git.${t.level === 'listed' ? ` Only these are allowed: ${t.allowed.join(', ')}.` : ''}`,
          { command: { type: 'string', description: 'One line' } },
          ['command']
        ),
        'command'
      );
    if (this.ask)
      add(
        fn(
          'ask_question',
          'Ask the one who gave you this task a question, and wait for the answer. You have only one question, so use it only when the task can mean different things and a wrong guess would spoil the work.',
          {
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' }, description: 'Possible answers, if there are a few' }
          },
          ['question']
        ),
        'ask'
      );
    for (const [spec, take] of this.says || []) offered.set(spec.function.name, { spec, kind: 'say', take });
    return {
      offered,
      system: this.system,
      specs: [...offered.values()].map(o => o.spec),
      room: Infinity,
      rounds: this.rounds,
      brief: 1500,
      state: () => this.state(),
      news: this.news
    };
  }
  judge() {
    return { ok: true };
  } // what is offered above is what it may do, and each tool has its own limits
  state() {
    return crypto
      .createHash('sha256')
      .update(
        [...this.files]
          .filter(([, f]) => !same(f.before, f.after))
          .map(([rel, f]) => rel + (f.after || '').toString('base64'))
          .sort()
          .join('\n')
      )
      .digest('hex')
      .slice(0, 16);
  }

  async perform(tool, args, box, signal) {
    if (tool.take) return tool.take(args); // an answer in parts, such as whether the work is good
    if (tool.kind === 'kept') return this.kept(args, { ...box, room: 9000 });
    if (tool.kind === 'edit') {
      const done = this.change(args);
      this.looks = 0;
      return done;
    }
    if (tool.kind === 'ask') {
      const spec = box.specs;
      box.specs = spec.filter(s => s.function.name !== 'ask_question');
      return this.ask(String(args.question), args.options, box.pause);
    }
    const text =
      tool.kind === 'command'
        ? await this.command(String(args.command || '').trim(), box, signal)
        : tool.kind === 'check'
          ? (await this.check(args.command || this.commands[0])).text
          : this.see(tool.spec.function.name, args);
    this.took?.(text);
    const shown = text.length > RESULT ? this.shorten(text, RESULT, box) : text;
    return tool.kind === 'files' ? shown + this.hurry() : shown;
  }
  // A small model can read until its steps are used up. After a while without a change it is told to write, and then again.
  hurry() {
    if (!this.write) return '';
    const n = (this.looks = (this.looks || 0) + 1),
      first = this.late ? 4 : 14;
    if (n < first || (n - first) % 6) return '';
    return `\n\n[You looked ${n} times in a row and changed nothing. ${[...this.files.values()].some(f => !same(f.before, f.after)) ? 'Make the next change now' : 'Nothing is written yet. Write the first version now'} with edit_file, with what you know. It can be repaired afterwards.]`;
  }
  // Paths as the project knows them. A full path of the real project means the same file here.
  rel(p) {
    p = String(p || '')
      .trim()
      .replace(/:\d+(-\d+)?$/, '');
    if (path.isAbsolute(p)) for (const home of [this.folder, this.home]) if (inside(p, home)) return path.relative(home, p);
    return p;
  }
  names(text) {
    const top = this.folder + path.sep;
    return text
      .split('\n')
      .map(l => {
        if (!l.startsWith(top)) return l;
        const m = /^(.*?)(:\d+[:-] .*)?$/s.exec(l.slice(top.length));
        return slash(m[1]) + (m[2] || '');
      })
      .join('\n');
  }
  see(name, a) {
    if (name === 'find_files') {
      const all = this.view.find(a.pattern, 20000);
      return all.length
        ? `${all.length} ${all.length === 1 ? 'file fits' : 'files fit'}${all.length > 120 ? ', and these are the first 120' : ''}.\n${this.names(all.slice(0, 120).join('\n'))}`
        : 'No file fits.';
    }
    if (name === 'search_files')
      return this.names(
        this.view.grep(a.text, { pattern: a.pattern || undefined, regex: a.regex === true, around: a.around, room: 6500 }).text
      );
    const lines = this.view.read(this.rel(a.path)).text.replace(/\r\n/g, '\n').split('\n'),
      from = Math.max(1, a.from_line || 1);
    let out = '',
      i = from - 1;
    if (i >= lines.length) return `It has only ${lines.length} lines.`;
    while (i < lines.length && out.length + lines[i].length < RESULT - 200) {
      out += `${i + 1}| ${lines[i]}\n`;
      i++;
    }
    this.opened?.(slash(this.rel(a.path)), from, Math.max(i, from));
    if (i === from - 1) {
      out = `${i + 1}| ${lines[i].slice(0, RESULT - 300)} [this line goes on]\n`;
      i++;
    }
    return out + (i < lines.length ? `[The file goes on. Read from line ${i + 1} of ${lines.length}.]` : '');
  }
  change(a) {
    const bare = t => {
      const l = String(t ?? '')
        .replace(/\r\n/g, '\n')
        .split('\n');
      return (l.some(x => x.trim()) && l.every(x => !x.trim() || /^\s*\d+\| ?/.test(x)) ? l.map(x => x.replace(/^\s*\d+\| ?/, '')) : l)
        .join('\n')
        .replace(/\n$/, '');
    };
    const old = bare(a.old),
      now = bare(a.new),
      asked = this.rel(a.path);
    if (!asked) throw new Error('Say which file.');
    let up = path.resolve(this.folder, asked);
    const full = up;
    while (!fs.existsSync(up)) up = path.dirname(up);
    const file = path.join(fs.realpathSync(up), path.relative(up, full)); // links are followed first
    if (!inside(file, this.folder) || file === this.folder || GUARDED.test(file.slice(this.folder.length)))
      throw new Error('That file may not be changed. Only ordinary files inside the project.');
    this.shared.allowed(file);
    const rel = path.relative(this.folder, file),
      mine = path.join(this.home, rel),
      limit = this.rules?.limit(mine);
    if (limit) throw new Error(`That file may not be changed. The project's rules keep ${limit} out of reach.`);
    if (this.may?.length && !this.may.some(p => under(p)(rel)))
      throw new Error(`That file is not part of this task. You may only change ${this.may.join(', ')}.`);
    if (this.fixed && checks.decides(rel))
      throw new Error('That file decides whether the check passes, so it may not be changed. Change the code instead.');
    const there = fs.existsSync(file),
      fresh = !old.trim();
    if (there && this.folder !== this.home && !this.files.has(rel)) copy.level(mine, file);
    if (fresh && there && fs.readFileSync(file).length)
      throw new Error('That file already has text. Read it, and give the lines to replace.');
    if (!fresh && !there) throw new Error('There is no such file. To make a new one, leave old empty.');
    const bytes = there ? (fresh ? fs.readFileSync(file) : this.view.open(file).bytes) : null;
    if (fresh) {
      // an empty file is filled like a new one
      const had = this.files.get(rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const after = Buffer.from(now + '\n');
      this.guarded(rel, file, bytes);
      fs.writeFileSync(file, after);
      this.files.set(rel, { before: had ? had.before : bytes, after });
      this.saved?.();
      return `Made ${slash(rel)}, ${now.split('\n').length} lines.`;
    }
    const e = new Edits([{ path: file, bytes }]),
      wrong = e.take('', [{ file, old, now }]);
    if (wrong.length) throw new Error(wrong[0].why);
    const [done] = e.changed();
    if (!done) return 'Nothing was different, so nothing was written.';
    this.guarded(rel, file, bytes);
    const had = this.files.get(rel),
      at = done.blocks[0];
    fs.mkdirSync(path.dirname(this.scrap), { recursive: true });
    e.write(this.scrap);
    fs.rmSync(this.scrap, { force: true });
    this.files.set(rel, { before: had ? had.before : bytes, after: fs.readFileSync(file) });
    this.saved?.();
    return `Changed ${slash(rel)} at line ${at.line}.`;
  }
  // A command the model thought of. What it changed counts as the model's own work, and has to keep to the same limits.
  async command(line, box, signal) {
    const t = this.terminal,
      v = commands.judge(line, { level: t.level, allowed: t.allowed, folder: this.folder, own: true });
    if (v.no) throw new Error(v.no);
    if (v.ask) {
      const why = await t.permit(line, v.ask, box.pause);
      if (why) throw new Error(why);
    }
    const mine = this.folder !== this.home,
      was = await commands.state(this.folder),
      text = await commands.run(line, this.folder, { signal, heard: t.heard }),
      did = [],
      not = [];
    for (const f of await commands.since(this.folder, was)) {
      const rel = path.relative(this.folder, f.path),
        had = this.files.get(rel),
        real = path.join(this.home, rel);
      const no =
        f.after == null
          ? had && had.before == null
            ? ''
            : 'files cannot be deleted here'
          : f.big
            ? 'it is too large'
            : GUARDED.test(f.path) ||
                SECRET(this.shared, f.path) ||
                this.rules?.limit(real) ||
                (this.may?.length && !this.may.some(p => under(p)(rel)))
              ? 'it may not be changed'
              : this.fixed && checks.decides(rel)
                ? 'it decides whether the check passes'
                : '';
      if (no) {
        if (mine && !f.big) {
          if (f.before == null) fs.rmSync(f.path, { force: true });
          else {
            fs.mkdirSync(path.dirname(f.path), { recursive: true });
            fs.writeFileSync(f.path, f.before);
          }
        }
        not.push(`${slash(rel)} (${no})`);
        continue;
      }
      if (f.after == null) {
        this.files.delete(rel);
        did.push(slash(rel));
        continue;
      }
      let { before, after } = f;
      if (!had && mine) {
        const own = fs.existsSync(real) ? fs.readFileSync(real) : null;
        if (own && before && !own.equals(before) && lf(own) === lf(before)) {
          before = own;
          after = Buffer.from(own.includes('\r\n') ? lf(after).replace(/\n/g, '\r\n') : lf(after), 'latin1');
          fs.writeFileSync(f.path, after);
        }
      }
      this.files.set(rel, { before: had ? had.before : before, after });
      did.push(slash(rel));
    }
    this.saved?.();
    return [
      text,
      did.length && `[It changed ${did.slice(0, 20).join(', ')}${did.length > 20 ? ` and ${did.length - 20} more` : ''}]`,
      not.length &&
        `[${mine ? 'These changes were taken back' : 'It also changed these, which it should not have. Put them back with edit_file'}: ${not.slice(0, 20).join(', ')}]`
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  // In the project's own folder somebody else may be at the same file.
  guarded(rel, file, bytes) {
    const had = this.files.get(rel);
    if (had && this.folder === this.home && !same(bytes, had.after))
      throw new Error('Somebody else changed that file while you were working, so it is left alone. Leave it as it is.');
  }
}
const lf = b => b.toString('latin1').replace(/\r\n/g, '\n');
const SECRET = (shared, f) => {
  try {
    shared.allowed(f);
    return false;
  } catch {
    return true;
  }
};
const same = (a, b) => (a && b ? a.equals(b) : (a ?? null) === (b ?? null));

// Places an answer names, such as src/a.js:12, that do not exist.
function unreal(text, view) {
  const out = new Set();
  for (const [all, file, line] of text.matchAll(/([\w@.()[\]-]+(?:[\\/][\w@.()[\] -]+)*\.\w{1,8}):(\d+)/g)) {
    if (/^\d+(\.\d+)+$/.test(file) || /^https?$/i.test(file)) continue;
    try {
      const n = view.read(file).text.split('\n').length;
      if (+line < 1 || +line > n) out.add(`${all} (the file has ${n} lines)`);
    } catch {
      if (/[\\/]/.test(file) || view.find(file, 1).length === 0) out.add(all);
    }
  }
  return [...out].slice(0, 10);
}
module.exports = { Desk, unreal, same };
