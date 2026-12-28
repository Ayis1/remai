// What Claude sends here: every job with its project, its thread and how it
// went. This is the first thing on screen; a chat of your own is one click away.
const W = { projects: [], drawn: '', folded: new Set(), adding: null, problem: '' };
const KIND = { general: 'Everyday', code: 'Coding', audit: 'Auditing' };
const STATEWORD = { waiting: 'Waiting for its turn', running: 'Working', done: 'Done', failed: 'Did not work', stopped: 'Stopped by you', lost: 'Broke off' };
const active = j => j.state === 'running' || j.state === 'waiting';
const plural = (n, one, many = one + 's') => `${fmt.n(n)} ${n === 1 ? one : many}`;
const projectName = id => W.projects.find(p => p.id === id)?.name;
const when = t => { const d = new Date(t), days = group(t); return days === 'Today' ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : days === 'Yesterday' ? days : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };

async function loadProjects() { W.projects = await remai.projects(); drawList(); drawPage(); }

// place: 'work', or the id of a project. With a thread, only the work of that thread.
async function go(place, thread) {
  S.drafts.set(S.id, $('input').value);
  Object.assign(S, { id: null, chat: null, place, thread: thread || null, into: null });
  live = null; W.drawn = W.note = ''; W.adding = null; W.problem = '';
  showChat(); drawList(); drawPage();
  $('page').scrollTop = 0;
  loadProjects();
}

/* ---------- Sidebar ---------- */
const THREADS = 6; // shown under a project before "All threads"
function projectRows() {
  const out = [], now = S.chat && S.list.find(c => c.id === S.id)?.job;
  for (const p of W.projects) {
    const jobs = S.list.filter(c => c.job?.project === p.id), threads = threadsOf(jobs), shut = S.shut.has(p.id);
    const row = inStep(el('div', 'item project' + (S.place === p.id && !S.thread ? ' on' : '') + (jobs.some(c => active(c.job)) ? ' busy' : '')));
    const b = el('button'); b.append(icon('folder'), el('span', '', p.name)); b.title = p.folder;
    const flip = () => { S.shut[shut ? 'delete' : 'add'](p.id); remai.settings({ shut: [...S.shut] }); drawList(); };
    b.onclick = () => { if (threads.length) flip(); go(p.id); }; // the whole pill folds, and its page opens
    row.append(b);
    if (threads.length) {
      const fold = iconButton('down', shut ? `Show the threads of ${p.name}` : `Hide the threads of ${p.name}`);
      fold.classList.add('fold'); fold.setAttribute('aria-expanded', !shut);
      fold.onclick = flip;
      row.append(fold);
    }
    out.push(row);
    if (shut || !threads.length) continue;
    const box = el('div', 'threads');
    const add = (name, on, fn, title = name) => { const sub = el('div', 'item sub' + (on ? ' on' : '')), t = el('button', '', name); t.title = title; t.onclick = fn; sub.append(t); box.append(sub); return sub; };
    for (const t of threads.slice(0, THREADS)) {
      const sub = add(t.name, S.place === p.id && S.thread === t.name || now?.project === p.id && now.thread === t.name, () => go(p.id, t.name));
      if (t.jobs.some(c => active(c.job))) inStep(sub).classList.add('busy');
    }
    if (threads.length > THREADS) add(`All ${threads.length} threads`, false, () => go(p.id));
    out.push(box);
  }
  return out;
}
function threadsOf(items) {
  const map = new Map();
  for (const c of items) { if (!map.has(c.job.thread)) map.set(c.job.thread, []); map.get(c.job.thread).push(c); }
  return [...map].map(([name, jobs]) => ({ name, jobs }));
}

/* ---------- Pages ---------- */
function jobRow(c, withProject) {
  const j = c.job, b = el('button', 'job ' + j.state), info = el('span', 'about'), end = el('span', 'end');
  const about = [withProject && [projectName(j.project), j.thread].filter(Boolean).join(' › '), j.change ? (j.undone ? 'Undone' : j.changes?.length ? `Changed ${plural(j.changes.length, 'file')}` : 'Changes files') : KIND[j.kind], j.model, !j.changes?.length && j.files && plural(j.files, 'file')].filter(Boolean).join(' · ');
  info.append(el('b', '', c.title), el('small', '', about));
  if (active(j)) {
    if (j.parts > 1) { const bar = el('progress'); bar.max = j.parts; bar.value = j.finished; info.append(bar); }
    end.append(el('span', 'state', j.state === 'waiting' ? STATEWORD.waiting : j.parts > 1 ? `Part ${Math.min(j.finished + 1, j.parts)} of ${j.parts}` : 'Working'), el('time', '', j.state === 'running' ? fmt.s(Math.max(1000, Math.floor((Date.now() - j.startedAt) / 1000) * 1000)).replace('.0', '') : ''));
  } else end.append(el('span', 'state', j.state === 'done' ? `${fmt.n(j.read)} tokens read` : STATEWORD[j.state]), el('time', '', when(c.updatedAt)));
  const mark = el('i', 'mark'); mark.title = STATEWORD[j.state];
  if (j.state === 'done') mark.append(icon('check')); else if (!active(j)) mark.append(icon('close'));
  b.append(mark, info, end);
  b.title = j.note || '';
  b.onclick = () => open(c.id);
  return b;
}
function totalsLine(jobs) {
  const sum = k => jobs.reduce((n, c) => n + (c.job[k] || 0), 0);
  const box = el('dl', 'totals');
  for (const [name, value] of [[jobs.length === 1 ? 'job from Claude' : 'jobs from Claude', fmt.n(jobs.length)], ['tokens read here, so Claude did not have to', fmt.n(sum('read'))], ['tokens written here', fmt.n(sum('wrote'))], ['time the model worked', fmt.s(sum('ms'))]])
    box.append(el('dt', '', name), el('dd', '', value));
  return box;
}
const pageButton = (text, pic, fn, cls = 'chip') => { const b = el('button', cls); b.append(icon(pic), text); b.onclick = fn; return b; };

function drawPage() {
  const page = $('page');
  if (page.hidden) return;
  const project = W.projects.find(p => p.id === S.place);
  const thread = project && S.thread;
  const jobs = S.list.filter(c => c.job && (S.place === 'work' || c.job.project === S.place) && (!thread || c.job.thread === thread));
  const chats = project && !thread ? S.list.filter(c => !c.job && c.project === project.id) : [];
  // Drawn again only when something in it changed, so nothing jumps under the pointer.
  const now = JSON.stringify([S.loaded, S.place, S.thread, W.projects, W.adding, W.problem, W.note, [...W.folded], jobs, chats, jobs.some(c => c.job.state === 'running') && Math.floor(Date.now() / 1000)]);
  if (W.drawn === now) return;
  W.drawn = now;
  const old = page.scrollTop, out = [];
  const head = el('header'), tools = el('div', 'answers');
  if (thread) {
    const path = el('div', 'path'), link = (text, fn) => { const b = el('button', '', text); b.onclick = fn; return b; };
    path.append(link('Work', () => go('work')), '›', link(project.name, () => go(project.id)));
    head.append(path, el('h2', '', thread));
  } else if (project) {
    const name = el('h2', '', project.name);
    head.append(name, el('p', 'quiet', project.folder));
    tools.append(pageButton('New chat in this project', 'plus', () => newChat(project.id)));
    if (!project.linked) tools.append(pageButton('Let Claude send work from here', 'plug', async e => {
      const b = e.currentTarget; working(b, 'Setting it up in Claude'); W.problem = '';
      try { await remai.linkProject(project.id); W.note = 'Claude can use RemAI in this folder. A Claude session that is already open sees it after a restart.'; } catch (err) { W.problem = clearError(err); }
      loadProjects();
    }, 'btn primary'));
    const gone = pageButton('Remove from the list', 'trash', async () => {
      if (!gone.dataset.sure) { gone.dataset.sure = 1; gone.lastChild.data = 'Remove? Its jobs are kept under Work'; return; }
      await remai.removeProject(project.id); go('work');
    });
    tools.append(gone);
    head.append(tools);
    if (project.linked) head.append(el('p', 'quiet linked', W.note || 'Claude can send work from this folder.'));
    const may = el('div', 'may'), words = el('div'); words.append(el('b', '', 'RemAI may change files here'), el('small', '', project.edit === false ? 'Jobs from Claude can only read. Claude makes the changes itself.' : 'In jobs from Claude and in your chats, without asking first. You see every change and can undo it.'));
    may.append(words, toggle(project.edit !== false, 'RemAI may change files here', async on => { await remai.allowEdits(project.id, on); loadProjects(); })); head.append(may);
  } else {
    head.append(el('h2', '', 'Work from Claude'));
    if (!S.loaded) head.append(loadingCards('Reading your work', 3));
    else if (!jobs.length) head.append(emptyState('folder', 'No work yet', 'When Claude hands a job to this PC, it shows up here by itself: what it asked for, which model did it, how it went and what came back.'));
  }
  if (W.problem) head.append(el('p', 'bad', W.problem));
  out.push(head);
  if (jobs.length) out.push(totalsLine(jobs));

  const running = jobs.filter(c => active(c.job)).reverse(), past = jobs.filter(c => !active(c.job));
  if (running.length) { const s = el('section', 'now'); s.append(el('h3', '', 'Now'), ...running.map(c => jobRow(c, !project))); out.push(s); }
  if (project && !thread) {
    for (const t of threadsOf(jobs)) {
      const s = el('details', 'workthread'), label = el('summary'), done = t.jobs.filter(c => !active(c.job));
      s.dataset.name = t.name; s.open = !W.folded.has(project.id + t.name);
      const name = el('b', '', t.name); name.title = 'Open this thread'; name.onclick = e => { e.preventDefault(); e.stopPropagation(); go(project.id, t.name); };
      label.append(icon('down'), name, el('small', '', `${plural(t.jobs.length, 'job')} · ${fmt.n(t.jobs.reduce((n, c) => n + c.job.read, 0))} tokens read · ${when(t.jobs[0].updatedAt)}`));
      label.onclick = () => W.folded[s.open ? 'add' : 'delete'](project.id + t.name);
      s.append(label, ...done.map(c => jobRow(c)));
      out.push(s);
    }
    if (chats.length) { const s = el('section'); s.append(el('h3', '', 'Your chats'), ...chats.map(c => { const b = el('button', 'job'); const i = el('span', 'about'); i.append(el('b', '', c.title)); const e = el('span', 'end'); e.append(el('time', '', when(c.updatedAt))); b.append(i, e); b.onclick = () => open(c.id); return b; })); out.push(s); }
    if (!jobs.length && !chats.length) out.push(emptyState('folder', 'No work here yet', project.linked ? 'Ask Claude in this project to hand something to RemAI. It shows up here by itself.' : 'Let Claude send work from here first, with the button above.'));
  } else {
    let last;
    for (const c of past.slice(0, 200)) {
      const g = group(c.updatedAt);
      if (g !== last) { const s = el('section'); s.append(el('h3', '', last = g)); out.push(s); }
      out.at(-1).append(jobRow(c, !project));
    }
    if (W.adding) out.splice(1, 0, addCard());
  }
  page.firstElementChild.replaceChildren(...out);
  page.scrollTop = old;
}

/* ---------- Adding a project ---------- */
async function addProjects() {
  await go('work');
  W.adding = 'looking'; drawPage();
  W.adding = await remai.claudeProjects();
  drawPage();
}
function addCard() {
  const card = el('section', 'adding'), row = el('div', 'answers');
  const add = async folder => {
    const p = await remai.addProject(folder).catch(e => { W.problem = clearError(e); return null; });
    drawExtras();
    if (p) { await go(p.id); } else drawPage();
  };
  if (W.adding === 'looking') { card.append(el('h3', '', 'Add a project'), loadingCards('Looking for folders Claude has worked in', 3)); return card; }
  card.append(el('h3', '', 'Add a project'), el('p', 'quiet', W.adding.length ? 'Claude has worked in these folders. RemAI and Claude can both read a project you add. RemAI can also change files there without asking. You can undo every change, or switch it off.' : 'Every folder Claude has worked in is already here.'));
  for (const p of W.adding) {
    const line = el('div', 'entry'), info = el('div'), b = el('button', 'btn primary', 'Add');
    info.append(el('b', '', p.name), el('small', '', [p.folder, p.threads && `${plural(p.threads, 'thread')} in Claude`, p.at && `last used ${when(p.at)}`].filter(Boolean).join(' · ')));
    b.setAttribute('aria-label', `Add ${p.name}`); b.onclick = () => { working(b, 'Adding'); add(p.folder); };
    line.append(info, b); card.append(line);
  }
  const close = el('button', 'chip', 'Close'); close.onclick = () => { W.adding = null; drawPage(); };
  row.append(pageButton('Pick another folder', 'folder', () => add()), close);
  card.append(row);
  return card;
}

/* ---------- The top of a job ---------- */
function jobCard(c) {
  const item = S.list.find(x => x.id === c.id), j = item?.job;
  if (!j) return null;
  const card = el('div', 'jobcard ' + j.state), path = el('div', 'path');
  const link = (text, fn) => { const b = el('button', '', text); b.onclick = fn; return b; };
  path.append(link('Work', () => go('work')));
  if (j.project) path.append('›', link(projectName(j.project), () => go(j.project)), '›', link(j.thread, () => go(j.project, j.thread)));
  const facts = el('p');
  facts.append(el('b', '', STATEWORD[j.state]), [KIND[j.kind], j.model, j.parts > 1 && `${j.finished} of ${j.parts} parts`, j.read && `${fmt.n(j.read)} tokens read`, j.wrote && `${fmt.n(j.wrote)} written`, j.ms && fmt.s(j.ms)].filter(Boolean).map(x => ` · ${x}`).join(''));
  card.append(path, facts);
  if (j.note || j.state === 'lost') card.append(el('p', 'why', j.note || 'What ran this job was closed or restarted before it was done, so there is no answer. A new try stands on its own in the list.'));
  if (j.doing) { const w = el('p', 'wait'); w.append(alive(), el('span', '', j.doing)); card.append(w); }
  if (j.check) { const d = el('details', 'checked'), s = el('summary', j.check.ok ? 'good' : 'bad', j.check.text.split('\n')[0] + (j.check.fixes ? ` It repaired its own work ${j.check.fixes === 1 ? 'once' : 'twice'}.` : '')); d.append(s, el('pre', '', j.check.text)); card.append(d); }
  if (j.changes) card.append(changesPart(j, async () => { await remai.undoJob(c.id); await refreshList(); }));
  return card;
}
// What the job did to the files, line by line, and the way back.
function changesPart(j, undo) {
  const box = el('section', 'changes'), top = el('div', 'answers'), count = f => f.blocks.reduce((n, b) => [n[0] + (b.now ? b.now.split('\n').length : 0), n[1] + (b.old ? b.old.split('\n').length : 0)], [0, 0]);
  if (!j.changes.length) { box.append(el('p', '', 'It looked at the files and changed nothing.')); return box; }
  top.append(el('b', '', j.undone ? `${plural(j.changes.length, 'file')} changed, then undone` : `${plural(j.changes.length, 'file')} changed`));
  if (!j.undone) top.append(pageButton('Undo these changes', 'retry', async e => {
    working(e.currentTarget, 'Undoing');
    try { await undo(); } catch (err) { box.append(el('p', 'bad', clearError(err))); }
  }));
  box.append(top);
  for (const f of j.changes) {
    const d = el('details', 'file'), label = el('summary'), [plus, minus] = count(f), name = el('b', '', f.path.split(/[\\/]/).pop()); label.title = f.path; d.open = j.changes.length < 4;
    label.append(icon('down'), name, el('small', '', f.made ? 'new file' : ''), el('span', 'plus', `+${plus}`), el('span', 'minus', `−${minus}`));
    const code = el('pre');
    for (const b of f.blocks) { code.append(el('i', '', `Line ${b.line}`)); if (b.old) for (const l of b.old.split('\n')) code.append(el('del', '', l || ' ')); if (b.now) for (const l of b.now.split('\n')) code.append(el('ins', '', l || ' ')); }
    d.append(label, code); box.append(d);
  }
  return box;
}
function refreshJobCard() {
  const old = $('thread').querySelector('.jobcard'), fresh = S.chat && old && jobCard(S.chat);
  if (fresh && fresh.textContent !== old.textContent) old.replaceWith(fresh);
}
function newChat(into = null) { S.into = into; open(null); }
$('home').onclick = () => go('work');
