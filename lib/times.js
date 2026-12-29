// Work at set times: what it is stands in times.json, and Windows' own task
// scheduler starts RemAI for it (timed.js), so the app does not have to be open.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');
const { writeJson } = require('./files');
const { here } = require('./change');
const { ready } = require('./ready');

const WHAT = ['review', 'ask', 'goal'], DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], THREAD = 'At set times';
const xml = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const git = (folder, ...a) => { try { return execFileSync('git', a, { cwd: folder, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

// What Windows is told. program: [file, ...arguments].
function task(t, program, now = new Date()) {
  const pad = n => String(n).padStart(2, '0'), arg = a => (/[\s"]/.test(a) ? `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&')}"` : a);
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>${xml(`RemAI: ${t.title}. Change or remove it in RemAI, under Queue.`)}</Description></RegistrationInfo>
  <Triggers><CalendarTrigger><StartBoundary>${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${t.at}:00</StartBoundary><Enabled>true</Enabled><ScheduleByWeek><DaysOfWeek>${t.days.map(d => `<${DAYS[d]} />`).join('')}</DaysOfWeek><WeeksInterval>1</WeeksInterval></ScheduleByWeek></CalendarTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><WakeToRun>${!!t.wake}</WakeToRun><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Enabled>true</Enabled></Settings>
  <Actions Context="Author"><Exec><Command>${xml(program[0])}</Command><Arguments>${xml(program.slice(1).map(arg).join(' '))}</Arguments></Exec></Actions>
</Task>`;
}
// windows: { put(name, xml), drop(name) }. Tests pass their own.
const NAME = id => `\\RemAI\\${id}`, call = (...a) => new Promise((ok, no) => execFile('schtasks', a, { windowsHide: true }, (e, out, err) => (e ? no(new Error(`Windows did not take it: ${(err || e.message).trim().slice(0, 200)}`)) : ok(out))));
const windows = {
  async put(id, text) { const f = path.join(os.tmpdir(), `remai-task-${id}.xml`); fs.writeFileSync(f, '\ufeff' + text, 'utf16le'); try { await call('/create', '/f', '/tn', NAME(id), '/xml', f); } finally { fs.rmSync(f, { force: true }); } },
  async drop(id) { try { await call('/query', '/tn', NAME(id)); } catch { return; } await call('/delete', '/f', '/tn', NAME(id)); }
};

class Times {
  constructor(root, { program = [], system = windows } = {}) { Object.assign(this, { file: path.join(root, 'times.json'), program, system }); }
  list() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return []; } }
  get(id) { return this.list().find(t => t.id === id); }
  async save(t, projects) {
    const old = this.get(t.id), task_ = String(t.task || '').trim().slice(0, 8000), days = [...new Set(t.days)].filter(d => DAYS[d]).sort();
    if (!WHAT.includes(t.what)) throw new Error('Say what to do.'); if (!projects.some(p => p.id === t.project)) throw new Error('Pick a project.'); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.at)) throw new Error('Pick a time.'); if (!days.length) throw new Error('Pick at least one day.');
    if (t.what !== 'review' && !task_) throw new Error(t.what === 'ask' ? 'Write the question.' : 'Write what has to be reached.');
    const next = { id: old?.id || crypto.randomUUID(), title: String(t.title || '').trim().slice(0, 60) || (t.what === 'review' ? 'Review of what is new' : task_.split('\n')[0].slice(0, 60)), what: t.what, project: t.project, task: task_, ...(t.what === 'goal' && t.check ? { check: String(t.check) } : {}), at: t.at, days, wake: !!t.wake, createdAt: old?.createdAt || Date.now(), ...(old?.last ? { last: old.last } : {}) };
    await this.system.put(next.id, task(next, [...this.program, `--at=${next.id}`]));
    writeJson(this.file, [...this.list().filter(x => x.id !== next.id), next].sort((a, b) => a.at.localeCompare(b.at))); return next;
  }
  async remove(id) { if (!this.get(id)) return; await this.system.drop(id); writeJson(this.file, this.list().filter(t => t.id !== id)); }
  note(id, last) { writeJson(this.file, this.list().map(t => (t.id === id ? { ...t, last: { at: Date.now(), ...last } } : t))); }

  // Gives the job. jobs(folder): the Jobs of a project. Returns its id, or null when there was nothing to do.
  async run(id, projects, jobs) {
    const t = this.get(id); if (!t) throw new Error('This was removed.'); const last = t.last || {}; let point = {};
    try {
      const p = projects.find(p => p.id === t.project); if (!p || !fs.existsSync(p.folder)) throw new Error('The project is not here any more.');
      const j = jobs(p.folder), before = last.job && j.record(last.job); if (before && !before.over && await j.alive(last.job)) throw new Error('The one before is still at it.');
      let wish;
      if (t.what === 'review') { // from where the last review that worked ended, or the last day
        const to = here(p.folder); if (!to) throw new Error('The project is not a git repository, so there is nothing to compare.');
        const good = before?.over && !before.error && !before.result?.stopped && !before.result?.problem, known = c => { if (!c) return ''; try { execFileSync('git', ['merge-base', '--is-ancestor', c, to], { cwd: p.folder, windowsHide: true, stdio: 'ignore' }); return c; } catch { return ''; } }; // a rewritten history has lost it
        const from = known(last.error || good || !last.job ? last.to : last.from) || git(p.folder, 'rev-list', '-1', '--before=24 hours ago', to) || git(p.folder, 'rev-list', '--max-parents=0', to).split('\n')[0]; point = { from, to };
        if (from === to) { this.note(id, { ...point, nothing: true }); return null; }
        wish = ready({ what: 'review', git: `${from}..${to}`, note: t.task }, () => false);
      } else wish = t.what === 'ask' ? { tools: 'search', kind: 'general', task: t.task } : { tools: 'work', kind: 'code', task: t.task, ...(t.check ? { check: t.check } : {}) };
      const job = await j.submit({ ...wish, title: t.title, thread: THREAD, timed: t.id }); this.note(id, { ...point, job }); return job;
    } catch (e) { this.note(id, { ...point, error: e.message }); throw e; }
  }
}
// What a review that starts now looks at: what is not committed, or else the commits of the last day, or else the last one.
function recent(folder) {
  const to = here(folder); if (!to) throw new Error('The project is not a git repository with a commit, so there is nothing to compare.');
  if (git(folder, 'status', '--porcelain')) return 'uncommitted';
  const first = git(folder, 'rev-list', '--max-parents=0', to).split('\n')[0], day = git(folder, 'rev-list', '-1', '--before=24 hours ago', to) || first;
  const from = day !== to ? day : git(folder, 'rev-parse', '--verify', '--quiet', `${to}~1`); if (!from || from === to) throw new Error('There is only one commit and nothing new since, so there is nothing to compare.');
  return `${from}..${to}`;
}
// For Claude: what was done here at set times and not read yet. records and chat come from its Jobs.
function unread(records, chat, folder) {
  return records.filter(r => (r.wish?.timed || r.wish?.mine) && r.over && !r.result?.stopped && Date.now() - r.over < 7 * 864e5 && path.resolve(r.from.folder).toLowerCase() === path.resolve(folder).toLowerCase()).filter(r => { const c = chat(r.id); return c?.job && !c.job.claude; }).slice(0, 4);
}
module.exports = { Times, task, unread, recent, windows, DAYS };
