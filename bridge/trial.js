// Lets several models do earlier jobs once more and keeps the scores, in
// trials.json. It runs as a program of its own, gives way to every chat and
// job, and goes on with what is missing when it is started again.
// Usage: node bridge/trial.js '{"models":["a:1b"],"most":8}'
const fs = require('fs');
const path = require('path');
const { Jobs } = require('./jobs');
const { Store } = require('../lib/store');
const { Projects } = require('../lib/projects');
const { Line, hold } = require('../lib/line');
const { Ollama } = require('../lib/ollama');
const { cases, moved, pair, EXAM } = require('../lib/trial');
const { bothEnds, writeJson } = require('../lib/files');
const copy = require('../lib/copy');
const unreal = require('../lib/unreal');

const root = process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'), at = (...p) => path.join(root, ...p);
const read = (f, or) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return or; } };
const VERDICT = { type: 'object', properties: { reason: { type: 'string' }, verdict: { type: 'string', enum: ['good', 'partly', 'bad'] } }, required: ['reason', 'verdict'] }, POINTS = { good: 1, partly: 0.5, bad: 0 };
const JUDGE = (c, text) => `Two assistants were given the same task. The first result was accepted${c.why ? `, after this was corrected in it: ${c.why}` : ''}. Judge the second result: good when it does what the task asks as well as the first, partly when something that matters is missing or wrong, bad when it does not do the task. Another way to do it, other words or another length are fine. Say the reason first, in one or two sentences.\n\nTHE TASK\n${bothEnds(c.wish.task, 6000)}\n\nTHE FIRST RESULT, ACCEPTED\n${bothEnds(c.got, 9000)}\n\nTHE SECOND RESULT\n${bothEnds(text, 9000)}`;

class Trial {
  constructor(o) { Object.assign(this, { o, status: { state: 'running', from: Date.now(), done: 0, total: 0, doing: '' }, kept: read(at('trials.json'), { results: {}, cases: {} }), den: at('trial') }); }
  tell(patch) { Object.assign(this.status, patch, { beat: Date.now() }); writeJson(at('trial.json'), this.status); }
  save() { writeJson(at('trials.json'), this.kept); }
  get stopped() { return fs.existsSync(at('trial.stop')); }

  // A place where jobs run as always, but apart from the user's own jobs, notes and numbers.
  jobs(folder, project) {
    const settings = read(at('settings.json'), {}), put = (f, v) => writeJson(path.join(this.den, f), v); fs.mkdirSync(path.join(this.den, 'rules'), { recursive: true });
    put('settings.json', { tuning: settings.tuning, model: settings.model, jobModel: settings.jobModel, codeModel: settings.codeModel, auditModel: settings.auditModel });
    put('projects.json', project ? [{ ...project, folder, edit: true }] : []); put('shared.json', { folders: [folder] });
    put('probes.json', read(at('probes.json'), {}));
    if (project && fs.existsSync(at('rules', project.id + '.json'))) fs.copyFileSync(at('rules', project.id + '.json'), path.join(this.den, 'rules', project.id + '.json'));
    const jobs = new Jobs(this.den, { folder }); jobs.line = new Line(root); jobs.rank = 2; jobs.start = () => {}; return jobs;
  }
  async run(jobs, wish) {
    const id = await jobs.submit({ title: 'Test', ...wish }); this.now = { jobs, id };
    const look = setInterval(() => { this.tell({}); if (this.stopped) fs.writeFileSync(jobs.stopFile(id), ''); }, 1000);
    try { await jobs.perform(id); const rec = jobs.record(id), c = jobs.store.load(id); return { rec, job: c?.job || {} }; }
    finally { clearInterval(look); for (const f of [jobs.file(id), jobs.chatFile(id), jobs.stopFile(id)]) fs.rmSync(f, { force: true }); jobs.store.items.delete(id); }
  }

  // One job by one model. Returns { points, ms, how, why }, or { text } that is judged later, or { skip }.
  async replay(c, name, project) {
    const { plan, model } = pair(name), dir = at('copies', 'trial-' + c.id.slice(0, 8)); let made;
    try {
      made = copy.make(project.folder, dir, c.at);
      for (const f of read(at('undo', c.id + '.json'), { files: [] }).files) { // what this job changed, as it was before
        const rel = path.relative(project.folder, f.path), to = path.join(made.folder, rel); if (rel.startsWith('..')) continue;
        if (f.before == null) fs.rmSync(to, { force: true }); else { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, Buffer.from(f.before, f.bytes ? 'base64' : 'utf8')); }
      }
      const { save_as, fails_first, copy: _, commit, memory, ...old } = c.wish, wish = moved(old, project.folder, made.folder), slow = w => /^(build|test)$/.test(w || '') && !!unreal.find(project.folder); // an Unreal build in a new copy takes hours
      if (slow(wish.check)) delete wish.check; if (wish.plan) wish.plan = wish.plan.map(({ fails_first, ...s }) => { if (slow(s.check)) delete s.check; return s; });
      let r; try { r = await this.run(this.jobs(made.folder, project), { ...wish, model, ...(plan ? { plan_with: plan } : {}), ...(wish.tools === 'work' ? { copy: false, commit: false, max_hours: 1, max_rounds: Math.min(8, wish.max_rounds || 8) } : {}) }); }
      catch (e) { return { skip: e.message.slice(0, 300) }; }
      const { rec, job } = r, res = rec?.result, ms = job.ms || 0, wrote = job.wrote || 0; if (!rec || res?.stopped) return null;
      if (rec.error || res.problem) return { points: 0, ms, wrote, how: res?.check ? 'checked' : 'failed', why: rec.error || res.problem };
      const before = rec.work ? rec.work.done.length === 1 && rec.work.before : rec.before;
      if (res.check && !before?.ok) return { points: res.check.ok ? 1 : 0, ms, wrote, how: 'checked', why: res.check.ok ? '' : bothEnds(res.check.text, 300) };
      if (c.wish.change || c.wish.tools === 'work') { if (!res.sizes.length) return { points: 0, ms, wrote, how: 'failed', why: 'It changed nothing.' }; }
      return { ms, wrote, how: 'judged', text: moved(res.text, made.folder, project.folder).slice(0, 20000) };
    } finally { if (made || fs.existsSync(dir)) copy.remove(project.folder, dir); }
  }
  async exam(t, name) {
    const empty = path.join(this.den, 'empty'); fs.mkdirSync(empty, { recursive: true });
    const { rec, job } = await this.run(this.jobs(empty, null), { task: t.ask, kind: t.kind, model: name, think: false }); if (!rec || rec.result?.stopped) return null;
    const ok = !rec.error && t.good(rec.result.text); return { points: ok ? 1 : 0, ms: job.ms || 0, wrote: job.wrote || 0, how: 'checked', why: rec.error || '' };
  }

  async all() {
    const { o, kept } = this, store = new Store(root), projects = new Projects(root).list(), records = f => read(at('jobs', f + '.json'), null), ollama = new Ollama();
    if (await ollama.ensureRunning() !== 'ready') throw new Error('Ollama is not running on this PC.');
    const own = o.own === false ? [] : cases({ chats: store.items.values(), projects, record: records, most: o.most || 8 }).filter(c => !o.kinds || o.kinds.includes(c.kind)), fixed = o.fixed === false ? [] : EXAM.filter(t => !o.kinds || o.kinds.includes(t.kind));
    const names = [...o.models, ...(o.plan ? o.models.filter(m => m !== o.plan).map(m => `${o.plan} > ${m}`) : [])], todo = [];
    for (const name of names) for (const c of [...own, ...(pair(name).plan ? [] : fixed)]) if ((!pair(name).plan || c.wish.tools === 'work') && !kept.cases[c.id]?.skip && !((kept.results[name] ||= {})[c.id])) todo.push([name, c]);
    this.tell({ total: todo.length });
    for (const [name, c] of todo) {
      if (this.stopped) return; const mine = kept.results[name], isFixed = !c.wish;
      this.tell({ doing: `${name}: ${isFixed ? 'small task ' + (fixed.indexOf(c) + 1) : c.title}` });
      if (kept.cases[c.id]?.skip) { this.tell({ done: this.status.done + 1 }); continue; }
      const r = isFixed ? await this.exam(c, name) : await this.replay(c, name, projects.find(p => p.id === c.project)); if (!r) return;
      const old = kept.cases[c.id]; kept.cases[c.id] = { kind: c.kind, title: c.title || c.id, ...(isFixed ? { fixed: true } : { project: c.project }), how: r.how === 'checked' || old?.how === 'checked' ? 'checked' : 'judged', ...(r.skip ? { skip: r.skip } : {}) };
      if (!r.skip) mine[c.id] = { ...r, at: Date.now() }; this.save(); this.tell({ done: this.status.done + 1 });
    }
    // The answers without a check are judged at the end, so that the judge is loaded once.
    const judge = o.judge, wait = Object.entries(kept.results).flatMap(([name, l]) => Object.entries(l).filter(([, r]) => r.points == null && r.text).map(([id, r]) => [name, id, r])); this.tell({ total: this.status.total + wait.length });
    const empty = path.join(this.den, 'empty'); fs.mkdirSync(empty, { recursive: true });
    for (const [name, id, r] of wait) {
      if (this.stopped) return; const c = own.find(c => c.id === id); this.tell({ doing: `Judging ${name}: ${kept.cases[id].title}`, done: this.status.done + 1 }); if (!c) continue;
      const got = await this.run(this.jobs(empty, null), { task: JUDGE(c, r.text), kind: 'audit', model: judge, form: VERDICT }); if (!got.rec || got.rec.result?.stopped) return;
      let v = null; try { v = JSON.parse(got.rec.result.text); } catch { continue; } // tried again next time
      const { text, ...rest } = r; kept.results[name][id] = { ...rest, points: POINTS[v.verdict], why: v.reason.slice(0, 400), judge }; this.save();
    }
  }
}

(async () => {
  if (!await hold('trial ' + path.resolve(root))) return; // one at a time
  fs.rmSync(at('trial.stop'), { force: true }); const t = new Trial(JSON.parse(process.argv[2] || '{}'));
  try { t.tell({}); await t.all(); t.tell({ state: t.stopped ? 'stopped' : 'done', doing: '' }); }
  catch (e) { t.tell({ state: 'failed', doing: '', note: e.message }); }
  fs.rmSync(at('trial.stop'), { force: true }); fs.rmSync(t.den, { recursive: true, force: true, maxRetries: 5 });
})().finally(() => process.exit(0));
