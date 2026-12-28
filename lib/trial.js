// Which model is good at the user's own work. Jobs that were done before are
// done again by other models, in a copy of the project as it was then, and the
// results are compared. This file picks the jobs and reads the scores.
// bridge/trial.js does the work.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { EXAM } = require('./exam');
const { KINDS, modelFor } = require('./projects');
const { show } = require('./edits');

const FEW = 5; // with fewer jobs than this nothing is suggested
const slash = p => p.replaceAll('\\', '/');
const then = (folder, at) => { try { return execFileSync('git', ['rev-list', '-1', `--before=${Math.floor(at / 1000)}`, 'HEAD'], { cwd: folder, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; } };

// What Claude asked for. Jobs from before this was kept are put together from what the model was sent.
function wishOf(c) {
  if (c.job.again) return c.job.again.wish;
  if (c.job.tools || c.job.after || c.job.git) return null;
  const files = [...new Set(c.messages.filter(m => m.role === 'user').flatMap(m => m.files || []).filter(f => !/only to read/.test(f.label || '')).map(f => { const at = /, lines (\d+) to (\d+)$/.exec(f.label || ''); return at ? `${f.path}:${at[1]}-${at[2]}` : f.path; }))];
  const beside = [...new Set(c.messages.flatMap(m => m.files || []).filter(f => /only to read/.test(f.label || '')).map(f => { const at = /, lines (\d+) to (\d+) \(/.exec(f.label); return at ? `${f.path}:${at[1]}-${at[2]}` : f.path; }))], fresh = c.job.change ? (c.job.changes || []).filter(f => f.made).map(f => f.path) : [];
  const task = c.job.task || c.messages[0]?.content; if (!task) return null;
  return { task: task.replace(/\n\nNew files you may make:[^\n]*$/, ''), kind: c.job.kind, ...(c.job.change ? { change: true } : {}), files: files.filter(f => !fresh.includes(f)), ...(beside.length ? { look_at: beside } : {}), ...(fresh.length ? { new_files: fresh } : {}) };
}
// What Claude got for it, which is what the others are held against.
function gotOf(c, record) {
  if (c.job.changes?.length) return show(c.job.changes);
  if (record?.result?.text) return record.result.text;
  return c.job.again?.wish.proof ? '' : c.messages.findLast(m => m.role === 'assistant' && m.content?.trim())?.content || '';
}

// The jobs that can be done again, newest first, at most `most` of each kind of work.
function cases({ chats, projects, record = () => null, most = 8 }) {
  const out = [], seen = new Set(), n = {};
  for (const c of [...chats].sort((a, b) => b.createdAt - a.createdAt)) {
    const j = c.job; if (!j || j.state !== 'done' || j.undone || j.verdict?.how === 'thrown_away') continue;
    const kind = Object.hasOwn(KINDS, j.kind) ? j.kind : 'general'; if ((n[kind] || 0) >= most) continue;
    const p = projects.find(p => p.id === c.project); if (!p || !fs.existsSync(p.folder)) continue;
    const wish = wishOf(c), got = gotOf(c, record(c.id)); if (!wish || !got || wish.git?.live || (j.change && !j.changes?.length)) continue;
    const same = kind + c.title.replace(/,? *(try \d+|\((second|third) .*\))$/i, '') + wish.task.replace(/\s+/g, ' ').slice(0, 200); if (seen.has(same)) continue; seen.add(same); // the same work given again counts once
    const at = j.again?.at || then(p.folder, j.startedAt || c.createdAt); if (!at) continue;
    n[kind] = (n[kind] || 0) + 1; out.push({ id: c.id, title: c.title, kind, project: p.id, at, wish, got, why: j.verdict?.how === 'corrected' ? j.verdict.why : '' });
  }
  return out;
}

// Changes every mention of one folder into another, whatever slashes were used.
function moved(v, from, to) {
  if (typeof v === 'string') return [[from, to], [slash(from), slash(to)]].reduce((s, [a, b]) => s.replace(new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[\\\\/:"\'\\s),;])', 'gi'), () => b), v);
  if (Array.isArray(v)) return v.map(x => moved(x, from, to));
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, moved(x, from, to)])) : v;
}

/* ---------- Reading the scores ---------- */
const middle = l => { const s = [...l].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
const pair = name => { const [plan, model] = name.includes(' > ') ? name.split(' > ') : [null, name]; return { plan, model }; };

// { kind: { now, jobs, rows: [{ name, points, jobs, ms }], best, first, plan } }: only what every model in the table has done is counted.
function scores({ results = {}, cases: known = {} }, settings, installed) {
  const out = {};
  for (const kind of Object.keys(KINDS)) {
    const ids = Object.keys(known).filter(id => known[id].kind === kind), fair = (names, all = ids) => all.filter(id => names.every(n => results[n]?.[id]?.points != null));
    const names = Object.keys(results).filter(n => Object.values(pair(n)).every(m => !m || installed.includes(m)) && fair([n]).length), solo = names.filter(n => !pair(n).plan); if (!solo.length) continue;
    const row = (name, list) => ({ name, jobs: list.length, points: list.reduce((s, id) => s + results[name][id].points, 0), ms: middle(list.map(id => results[name][id].ms)) });
    const all = fair(solo), rows = solo.map(n => row(n, all)).sort((a, b) => b.points - a.points || a.ms - b.ms), now = modelFor(kind, null, settings, installed), mine = rows.find(r => r.name === now), one = out[kind] = { now, jobs: all.length, own: all.filter(id => !known[id].fixed).length, judged: all.filter(id => known[id].how === 'judged').length, rows };
    // A plan by another model is held against the same writer without one, on the work where a plan is made at all.
    for (const n of names.filter(n => pair(n).plan)) { const { plan, model } = pair(n), both = results[model] ? fair([n, model]) : []; if (!both.length) continue; const a = row(n, both), b = row(model, both); (one.plans ||= []).push({ ...a, without: b.points, model, plan }); if (both.length >= FEW && a.points >= b.points + 1 && model === now) one.plan = plan; }
    if (all.length < FEW || !mine) continue;
    const top = rows[0]; if (top.name !== now && (top.points >= mine.points + 1 || (top.points >= mine.points && top.ms * 1.5 < mine.ms))) one.best = top.name;
    // A quicker model may try first where a check notices that it failed.
    const checked = all.filter(id => known[id].how === 'checked');
    if (checked.length >= FEW && !one.best) { const base = row(now, checked), fit = solo.filter(n => n !== now).map(n => row(n, checked)).filter(r => r.points >= checked.length * 0.6 && r.ms * 2 <= base.ms).sort((a, b) => b.points - a.points || a.ms - b.ms)[0]; if (fit) one.first = fit.name; }
  }
  return out;
}
module.exports = { cases, moved, scores, pair, EXAM, FEW };
