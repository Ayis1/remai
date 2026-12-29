// What Claude sends here: every job with its project, its thread and how it
// went. This is the first thing on screen; a chat of your own is one click away.
const W = { projects: [], drawn: '', stopping: null, folded: new Set(), problem: '', page: 0, picked: new Map() };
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
  Object.assign(S, { id: null, chat: null, place, thread: thread || null });
  stageFor(null); live = null; for (const id of WINDOWS) $(id).close(); W.drawn = W.note = ''; W.page = 0; W.problem = W.noClaude = '';
  showChat(); drawList(); drawPage();
  $('page').scrollTop = 0;
  loadProjects(); W.hand = null; if (projectName(place)) remai.handover(place).then(h => { if (S.place === place) { W.hand = h; drawPage(); } });
}

/* ---------- Sidebar ---------- */
const THREADS = 6, CHATS = 4; // shown under a project before "All"
const chatsOf = id => S.list.filter(c => !c.job && c.project === id);
function projectRows() {
  // Unfolded is the project you are in: its page, its threads, its chats and jobs. The arrow looks into another one, until you go somewhere else.
  const out = [], open = S.id && S.list.find(c => c.id === S.id), now = open?.job, here = S.id ? now?.project || open?.project || S.chat?.project : S.place ? projectName(S.place) && S.place : S.project;
  if (S.within !== here) { S.within = here; S.peek.clear(); }
  for (const p of W.projects) {
    const jobs = S.list.filter(c => c.job?.project === p.id), chats = chatsOf(p.id), threads = threadsOf(jobs), inside = threads.length + chats.length, shut = !(S.peek.get(p.id) ?? here === p.id);
    const row = inStep(el('div', 'item project' + (S.place === p.id && !S.thread ? ' on' : '') + (jobs.some(c => active(c.job)) ? ' busy' : '')));
    const b = el('button'); b.append(icon('folder'), el('span', '', p.name)); b.title = p.folder;
    const flip = () => { S.peek.set(p.id, shut); drawList(); };
    b.onclick = () => go(p.id);
    const fresh = iconButton('plus', `New chat about ${p.name}`, () => newChat(p.id)); fresh.classList.add('fresh');
    row.append(b, fresh);
    row.oncontextmenu = e => { e.preventDefault(); showMenu(row, b, removeButtonOf(p, 'bad')); };
    if (inside) {
      const arrow = iconButton('down', shut ? `Show what is in ${p.name}` : `Hide what is in ${p.name}`, flip);
      arrow.classList.add('fold'); arrow.setAttribute('aria-expanded', !shut); row.append(arrow);
    }
    out.push(row);
    if (shut || !inside) continue;
    const box = el('div', 'threads');
    const add = (name, on, fn, title = name) => { const sub = el('div', 'item sub' + (on ? ' on' : '')), t = el('button', '', name); t.title = title; t.onclick = fn; sub.append(t); box.append(sub); return sub; };
    box.append(...chats.slice(0, CHATS).map(c => chatRow(c, true))); if (chats.length > CHATS) add(`All ${chats.length} chats`, false, () => go(p.id));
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

// Takes a project off the list, from its page or its menu. Its jobs stay.
function removeButtonOf(p, cls) {
  return twice(menuItem('Remove from RemAI', null, { pic: 'trash', cls }), async () => {
    $('ctx').hidden = true;
    await remai.removeProject(p.id);
    if (S.place === p.id) go('work'); else loadProjects().then(refreshList);
  }, 'Remove? Jobs are kept', 'Its jobs are kept under Work from Claude');
}

const WENT = { used: 'used the result as it was', corrected: 'had to correct it', thrown_away: 'threw it away' };
/* ---------- Pages ---------- */
function jobRow(c, withProject) {
  const j = c.job, b = el('button', 'job ' + j.state), info = el('span', 'about'), end = el('span', 'end');
  const about = [withProject && [projectName(j.project), j.thread].filter(Boolean).join(' › '), j.was, j.verdict && j.verdict.how !== 'used' && { corrected: 'Corrected by Claude', thrown_away: 'Thrown away by Claude' }[j.verdict.how], j.change ? (j.undone ? 'Undone' : j.changes?.length ? `Changed ${plural(j.changes.length, 'file')} ${plusMinus(j.changes).join(' ')}` : active(j) ? 'Changes files' : 'Changed no files') : j.tools === 'search' ? 'Searching' : j.tools === 'web' ? 'Web research' : KIND[j.kind], j.model, !j.changes?.length && j.files && plural(j.files, 'file')].filter(Boolean).join(' · ');
  info.append(el('b', '', c.title), el('small', '', about));
  if (active(j)) {
    if (j.parts > 1) info.append(bar('How far it is', j.finished, j.parts));
    end.append(el('span', 'state', j.state === 'waiting' ? (Q.paused ? 'Paused' : STATEWORD.waiting) : j.doing && j.question && !j.question.answer ? 'Has a question' : j.parts > 1 ? `${j.tools ? 'Step' : 'Part'} ${Math.min(j.finished + 1, j.parts)} of ${j.parts}` : 'Working'), el('time', '', j.state === 'running' ? fmt.s(Math.max(1000, Math.floor((Date.now() - j.startedAt) / 1000) * 1000)).replace('.0', '') : ''));
  } else end.append(el('span', 'state', j.state === 'done' ? `${fmt.n(j.read)} tokens read` : STATEWORD[j.state]), el('time', '', when(c.updatedAt)));
  const sign = j.state === 'stopped' ? mark('', 'close') : mark(j.state === 'lost' ? 'failed' : j.state); sign.title = STATEWORD[j.state];
  b.append(sign, info, end);
  b.title = j.note || '';
  b.onclick = () => open(c.id);
  return b;
}
function totalsLine(jobs) {
  const sum = k => jobs.reduce((n, c) => n + (c.job[k] || 0), 0);
  const box = el('dl', 'totals'), counted = jobs.map(c => tokensSaved(c.job)).filter(n => n != null), all = counted.reduce((n, x) => n + x, 0), part = counted.length < jobs.length ? ` in ${fmt.n(counted.length)} of ${fmt.n(jobs.length)} jobs` : '';
  box.title = 'An estimate: what Claude would have read and written itself, less what it wrote to ask, what it read of the answers, and what it had to do again';
  for (const [name, value] of [[jobs.length === 1 ? 'job from Claude' : 'jobs from Claude', fmt.n(jobs.length)], counted.length ? [`tokens saved for Claude${part}, estimated`, `${all < 0 ? '−' : ''}${fmt.n(Math.abs(all))}`] : ['tokens read', fmt.n(sum('read'))], counted.length ? ['tokens read and written', fmt.n(sum('read') + sum('wrote'))] : ['tokens written', fmt.n(sum('wrote'))], ['time the model worked', fmt.s(sum('ms'))]])
    box.append(el('dt', '', name), el('dd', '', value));
  return box;
}

// Older work stands on pages of its own. Which numbers to show: the first, the last and those around the open one.
const PAGE = 20;
function pager(at, pages, all) {
  const box = el('nav', 'pager'), row = el('div'), to = n => { W.page = n; $('page').scrollTop = 0; drawPage(); }; box.setAttribute('aria-label', 'Pages');
  const arrow = (cls, name, n) => { const b = iconButton('down', name, () => to(n)); b.classList.add(cls); b.dataset.k = cls; b.disabled = n < 0 || n >= pages; return b; };
  row.append(arrow('before', 'Newer work', at - 1)); let last = -1;
  for (let n = 0; n < pages; n++) { if (n && n < pages - 1 && Math.abs(n - at) > 1 && !(at < 3 && n < 4) && !(at > pages - 4 && n > pages - 5)) continue; if (n > last + 1) row.append(el('i', '', '…')); last = n; const b = button(fmt.n(n + 1), () => to(n), { cls: 'num', label: `Page ${n + 1}` }); if (n === at) b.setAttribute('aria-current', 'page'); row.append(b); }
  row.append(arrow('after', 'Older work', at + 1)); box.append(row, el('small', '', `${fmt.n(at * PAGE + 1)} to ${fmt.n(Math.min(all, (at + 1) * PAGE))} of ${fmt.n(all)}`)); return box;
}

// Puts nodes into a box. What says that it is the same as before (keep) stays as it is, with its focus and its place.
function settle(scroll, box, out) {
  const held = scroll.contains(document.activeElement) && document.activeElement.dataset.k;
  const old = scroll.scrollTop, nodes = out.filter(Boolean).map(n => (n.keep && [...box.children].find(x => x.keep === n.keep)) || n);
  for (const x of [...box.children]) if (!nodes.includes(x)) x.remove();
  nodes.forEach((n, i) => { if (box.children[i] !== n) box.insertBefore(n, box.children[i] || null); });
  scroll.scrollTop = old; if (held && !scroll.contains(document.activeElement)) scroll.querySelector(`[data-k="${held}"]:not(:disabled)`)?.focus({ preventScroll: true });
}

function drawPage() {
  if (later(drawPage)) return;
  drawSettings(); const page = $('page');
  if (page.hidden) return;
  const project = W.projects.find(p => p.id === S.place);
  const thread = project && S.thread;
  const jobs = S.list.filter(c => c.job && (S.place === 'work' || S.place === 'queue' || c.job.project === S.place) && (!thread || c.job.thread === thread));
  // Drawn again only when something in it changed, so nothing jumps under the pointer.
  const now = JSON.stringify([Q.paused, Q.order, Q.times, S.models.map(m => m.name), S.loaded, S.place, S.thread, W.projects, W.problem, W.note, [...W.folded], W.page, W.hand, project && chatsOf(project.id), jobs, jobs.some(c => c.job.state === 'running') && Math.floor(Date.now() / 1000)]);
  if (W.drawn === now) return;
  W.drawn = now;
  const show = (out, wide) => { page.classList.toggle('wide', !!wide); settle(page, page.firstElementChild, out); };
  if (S.place === 'queue') return show(queuePage());
  const out = [];
  const head = el('header'), tools = answers();
  if (thread) {
    head.append(crumbs([['Work', () => go('work')], [project.name, () => go(project.id)]], thread), el('h2', '', thread));
  } else if (project) {
    head.append(crumbs([['Work', () => go('work')]], project.name), el('h2', '', project.name), el('p', 'quiet', project.folder));
    tools.append(button('New chat', () => newChat(project.id), { pic: 'chat' }), button('Ask Claude', () => { newChat(project.id); pickClaude(); }, { pic: 'share', title: 'A chat in which your own Claude Code answers, on your Claude plan' }), button('Start or schedule work', () => openGive(project), { pic: 'play' }), settingsButton(project));
    head.append(tools); if (!project.linked || !project.hears) head.append(connectCard(project));
    if (W.note) head.append(el('p', 'quiet linked', W.note));
  } else {
    head.append(el('h2', '', 'Work from Claude'));
    if (!S.loaded) head.append(loadingCards('Reading your work', 3));
    else if (!jobs.length) head.append(emptyState('folder', 'No work yet', 'When Claude hands a job to this PC, it shows up by itself: what it asked for, which model did it, how it went and what came back.'));
  }
  if (W.problem) head.append(el('p', 'bad', W.problem));
  out.push(head);
  if (jobs.length) out.push(totalsLine(jobs));
  if (Q.paused && jobs.some(c => active(c.job))) out.push(pausedNote());
  if (project && !thread) out.push(...askedChecks(project), ...repeats(project), ...(project.leads ? [leadsPart(project)] : []), el('h3', 'work-head', 'Work'));

  const running = jobs.filter(c => active(c.job)).sort((a, b) => (b.job.state === 'running') - (a.job.state === 'running') || a.job.startedAt - b.job.startedAt), past = jobs.filter(c => !active(c.job));
  if (running.length) { const s = el('section', 'now'); s.append(el('h3', '', 'Now'), ...running.map(c => jobRow(c, !project))); out.push(s); }
  if (project && !thread) {
    const times = Q.times.filter(t => t.project === project.id).map(t => timeRow(t, true)); if (times.length) { const s = el('section', 'times'); s.append(el('h3', '', 'At set times'), ...times); s.keep = JSON.stringify(['times', times.map(r => r.keep)]); out.push(s); }
    if (W.hand) out.push(handPart(project));
    const chats = chatsOf(project.id); if (chats.length) { const s = el('section'); s.append(el('h3', '', 'Your chats'), ...chats.slice(0, 30).map(chatLine)); s.keep = JSON.stringify(['chats', chats]); out.push(s); }
    for (const t of threadsOf(jobs)) {
      const s = el('details', 'workthread'), label = el('summary'), done = t.jobs.filter(c => !active(c.job));
      s.dataset.name = t.name; s.open = !W.folded.has(project.id + t.name);
      const name = el('b', '', t.name); name.title = 'Open this thread'; name.onclick = e => { e.preventDefault(); e.stopPropagation(); go(project.id, t.name); };
      label.append(icon('down'), name, el('small', '', `${plural(t.jobs.length, 'job')} · ${fmt.n(t.jobs.reduce((n, c) => n + c.job.read, 0))} tokens read · ${when(t.jobs[0].updatedAt)}`));
      label.onclick = () => W.folded[s.open ? 'add' : 'delete'](project.id + t.name);
      s.append(label, ...done.map(c => jobRow(c)));
      out.push(s);
    }
    if (!jobs.length && !chats.length) out.push(emptyState('folder', 'No work yet', project.linked ? 'Start a chat or some work, or ask Claude in this project to hand something to RemAI.' : 'Start a chat or some work, or connect Claude with the button above.'));
  } else {
    if (thread) out.push(threadCode(jobs));
    let last; const pages = Math.ceil(past.length / PAGE), at = W.page = Math.max(0, Math.min(W.page, pages - 1));
    for (const c of past.slice(at * PAGE, (at + 1) * PAGE)) {
      const g = group(c.updatedAt);
      if (g !== last) { const s = el('section'); s.append(el('h3', '', last = g)); out.push(s); }
      out.at(-1).append(jobRow(c, !project));
    }
    if (pages > 1) out.push(pager(at, pages, past.length));
  }
  // The top and the code stay in place while jobs move on, so an open list of models or a place in the code is not lost.
  head.keep = JSON.stringify([S.models.map(m => m.name), S.loaded, S.place, S.thread, W.projects, W.problem, W.note, !jobs.length]);
  show(out, thread);
}

/* ---------- Work without Claude, and what Claude left ---------- */
// The user's own Claude does the work that is started here, up to a part of their limits. Off until they switch it on.
const setClaude = async (p, o) => { W.noClaude = ''; try { await remai.setClaude(p.id, o); await loadUse(); } catch (e) { W.noClaude = clearError(e); } await loadProjects(); drawPage(); };
const ABOUT = 'Changes you start with Start or schedule work go to your own Claude Code first, on your Claude plan, and it reads what it needs of this project. When your limit is nearly used, a local model goes on in the same files. You choose below how much of it may be used.';
function claudeSwitch(p) {
  const on = !!p.claude?.on, can = p.edit !== false, name = el('b', 'set-name', 'Prioritise Claude limit'), ask = el('span', 'explain', '?'), b = toggle(on, 'Prioritise Claude limit', now => { b.disabled = true; if (now) name.textContent = 'Looking for Claude'; return setClaude(p, { on: now }); });
  ask.title = ABOUT; ask.tabIndex = 0; ask.setAttribute('role', 'img'); ask.setAttribute('aria-label', ABOUT);
  b.disabled = !can && !on; name.onclick = () => b.click(); const line = el('div', 'set-line'); line.append(name, ask);
  const box = settingRow(line, W.noClaude && el('small', 'bad', W.noClaude), b); box.classList.add('claude-switch'); return box;
}
function claudeLine(p) {
  const can = p.edit !== false, box = el('div', 'may claude-line' + (p.claude?.on && can ? '' : ' off')), words = el('div'), use = CL.use, o = p.claude || {}, limit = o.limit || 90, over = use?.bad || use?.windows.find(w => w.used >= limit), at = clockOf;
  words.append(el('b', '', !o.on ? 'Your Claude limit' : !over ? 'Work you start goes to Claude first' : `A local model does the work until ${at(over.until || over.resets)}`), el('small', '', !o.on ? can ? 'Once the switch is on, changes you start in this project use it first, up to the part you choose.' : 'Claude does changes only, and RemAI may not change files in this project.' : over ? `${over.why || `${over.used}% of your ${over.name} limit is used`}. After that Claude is asked again.` : 'It uses your Claude plan, so what it reads of this project goes to Claude. Near the limit a local model takes over in the same files.'));
  if (CL.state === 'ready') words.append(usageOfClaude(limit)); else if (CL.state && can) { const [about, more] = claudeSetup(); words.append(el('small', 'set-up', about), ...more); }
  const pick = (...x) => { const s = dropdown(...x); s.disabled = !o.on || !can; return s; };
  const picks = el('div', 'picks'); picks.append(pick('How much of the limit it may use', [50, 70, 80, 90, 95].map(n => [n, `Up to ${n}%`]), limit, v => setClaude(p, { limit: +v })), pick('Which Claude', [['', 'Usual model'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']], o.model || '', v => setClaude(p, { model: v })));
  box.append(words, picks); return box;
}
const linkButton = p => primary(p.linked ? 'Update the connection' : 'Connect Claude', async e => {
  working(e.currentTarget, 'Connecting'); W.problem = '';
  try { await remai.linkProject(p.id); W.note = 'Connected. Start a session of Claude Code that is already open in this folder again once.'; } catch (err) { W.problem = clearError(err); }
  loadProjects();
}, { pic: 'plug' });
function connectCard(p) {
  const box = settingRow(p.linked ? 'Let Claude hear what you write' : 'Let Claude and RemAI work together', p.linked ? 'Claude can hand work to your models, but it does not hear you yet. After this it gets every message that names it, and answers in the chat.' : 'Claude Code can then hand work in this folder to your models. When you name Claude in a chat of this project, it answers there.', linkButton(p)); box.classList.add('connect'); box.prepend(icon('plug')); return box;
}
function chatLine(c) {
  const b = el('button', 'job done'), info = el('span', 'about'), end = el('span', 'end');
  info.append(el('b', '', c.title), el('small', '', standing(c)?.[0] || 'Only on this PC')); end.append(el('time', '', when(c.updatedAt))); b.append(mark('done', 'chat'), info, end); b.onclick = () => open(c.id); return b;
}
// The project in Claude Desktop that works in the same folder. One chat leads it, and gets what the user writes to Claude here.
const passes = p => !!p?.leads && p.hears && !p.talk;
function leadsPart(p) {
  const s = el('section', 'leads'), only = p.talk && (p.talks?.find(t => t.id === p.talk)?.title || 'one conversation');
  const about = !p.hears ? 'Connect Claude above, so that it gets what you write to it here.' : only ? `What you write to Claude here goes only to “${only}”.` : p.talks?.some(t => t.open && t.hears) ? 'What you write to Claude here is passed on to its main chat.' : 'What you write to Claude here is passed on to its main chat, when one of its threads is open on this PC.';
  s.append(entry(`Claude project: ${p.leads.name}`, [about], ...(only ? [button('Send to the main chat', async () => { await remai.setTalk(p.id, ''); loadProjects(); })] : []), button('Open in Claude', () => remai.openLeads(p.id), { label: `Open ${p.leads.name} in Claude` })));
  s.keep = JSON.stringify(['leads', p.leads, about]); return s;
}
function handPart(p) {
  const s = el('section'), d = el('details', 'details entry hand'), body = el('div', 'md'), gone = button('Remove', async () => { await remai.leaveHandover(p.id, ''); W.hand = null; drawPage(); }); markdown(body, W.hand.text);
  d.append(el('summary', '', `Where Claude left off, ${when(W.hand.at)}`), el('small', '', 'Every chat about this project starts from it.'), body, gone); s.append(d); s.keep = 'hand' + p.id + W.hand.at;
  return s;
}
// Work the user hands over: a change, a question or a review, now or again and again at set times. lib/times.js does the latter.
const GIVE = {
  claude: { pic: 'share', name: 'Get work from Claude', about: 'Claude picks a task and checks it', ask: 'What should Claude look at? (optional)', place: 'For example: Tests for the combat code, or what is still open in the plan.', then: 'Your Claude looks for a task here, a model on this PC does it, and Claude decides whether it is done. Every change can be undone. The asking uses your Claude plan.' },
  goal: { pic: 'edit', name: 'Change something', about: 'Writes code until your goal is reached', ask: 'What should be different when it is done?', place: 'For example: The search also finds chats by their project name. Add a test for it.', then: 'Every change can be undone, and nothing is committed to git.' },
  ask: { pic: 'search', name: 'Answer a question', about: 'Looks through the project and explains', ask: 'What do you want to know?', place: 'For example: Where is decided how much damage a hit from behind does?', then: 'It only reads. The answer names files and lines.' },
  review: { pic: 'list', name: 'Review what is new', about: 'Looks for mistakes in changes', ask: 'Anything to look at closely? (optional)', place: 'For example: Saving and loading, and what happens when a file is missing.', then: 'It only reads. Every mistake it reports is checked a second time.' }
};
// p: the project whose page it is. t: work at a set time that is changed.
function openGive(p, t) {
  const o = t ? { ...t, timed: true } : ((W.gave ||= {})[p.id] ||= { what: 'claude', timed: true, every: 120, at: '08:00', project: p.id });
  const name = t ? 'Change work at set times' : 'Start or schedule work', f = giveForm(o, !p, !t && !!p); openWindow($('giving'), name, p ? `in ${p.name}` : projectName(o.project) ? `in ${projectName(o.project)}` : '', f); f.querySelector('textarea').focus();
}
// o: what was filled in so far, kept until the work is given. choose: the project can be picked. both: it can also start now.
function giveForm(o, choose, both) {
  for (const [k, v] of Object.entries({ task: '', title: '', check: null, at: '03:00', days: [0, 1, 2, 3, 4, 5, 6], wake: false, timed: false, every: 0 })) o[k] ??= v;
  const f = el('form', 'give'), body = el('div', 'scroll'), project = () => W.projects.find(p => p.id === o.project), wrong = el('p', 'bad'); f.id = 'give'; f.noValidate = true;
  const kinds = el('div', 'kinds'); kinds.setAttribute('role', 'radiogroup'); kinds.setAttribute('aria-label', 'What kind of work');
  for (const [id, k] of Object.entries(GIVE)) { const b = el('button', 'kind'); b.type = 'button'; b.dataset.what = id; b.setAttribute('role', 'radio'); b.append(icon(k.pic), el('b', '', k.name), el('small', '', k.about)); b.onclick = () => { o.what = id; if (both && !o.chose) Object.assign(o, id === 'claude' ? { timed: true, every: 120, at: '08:00' } : { timed: false, every: 0, at: '03:00' }); at.value = o.at; often.value = o.every; fit(); task.focus(); }; kinds.append(b); }
  const task = textField('', { value: o.task, rows: 3, raised: true, on: v => { o.task = v; ready(); } }), label = labelled('', '', task), asked = label.firstChild; label.classList.add('what-to-do');
  // How it knows that it worked
  const check = dropdown('Check the work', [], '', v => { own.hidden = v !== 'own'; if (v === 'own') text.focus(); else if (v.startsWith('allow ')) allow(v.slice(6)); else o.check = v; });
  const own = el('div', 'may own'), text = textField('Your own command', { place: 'npm test', small: true }), use = button('Allow and use', () => (text.value.trim() ? allow(text.value.trim()) : text.focus())), checks = settingRow('Check the work', 'Runs after every try, and the model repairs what fails.', check); let proofs = { ready: [], likely: [] };
  own.append(text, use); own.hidden = true;
  const words = c => (proofs.unreal && c === 'test' ? 'Build it and run the tests' : proofs.unreal && c === 'build' ? 'Build it' : c);
  const drawChecks = () => { check.replaceChildren(...proofs.ready.map(c => new Option(words(c), c)), ...proofs.likely.map(c => new Option(`Allow and use ${c}`, 'allow ' + c)), new Option('Another command', 'own'), new Option('No check', '')); check.value = own.hidden ? o.check || '' : 'own'; };
  const loadChecks = async () => { const id = o.project, got = await remai.proofs(id).catch(() => proofs); if (id !== o.project) return; proofs = got; if (o.check == null) o.check = proofs.ready[0] || ''; else if (!proofs.ready.includes(o.check)) o.check = ''; drawChecks(); };
  const allow = async c => { wrong.textContent = ''; try { await remai.setCheck(o.project, c, 'yes'); o.check = c; own.hidden = true; text.value = ''; await loadChecks(); loadProjects(); } catch (e) { wrong.textContent = clearError(e); drawChecks(); } };
  text.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); use.click(); } };
  // Now, or again and again
  const WHEN = [[false, 'Once, now'], [true, 'Repeat']], pick = segment('When', WHEN, !!o.timed, timed => { o.timed = timed; o.chose = true; fit(); }), start = settingRow('When', '', pick), plan = el('div', 'may plan'), days = el('div', 'places');
  const at = textField('Time', { value: o.at, small: true, on: v => { o.at = v; o.chose = true; fit(); } }); at.type = 'time'; at.value = o.at; const often = dropdown('How often', OFTEN, o.every, v => { o.every = +v; o.chose = true; fit(); }); plan.append(days, at, often);
  for (const d of WEEK) { const b = pressed(DAYNAMES[d], o.days.includes(d), () => { o.days = o.days.includes(d) ? o.days.filter(x => x !== d) : [...o.days, d]; b.setAttribute('aria-pressed', o.days.includes(d)); fit(); }); days.append(b); }
  const wakes = settingRow('Wake the PC', 'When it is asleep at that time.', toggle(o.wake, 'Wake the PC', on => { o.wake = on; }));
  const title = textField('Name', { value: o.title, place: 'Name', small: true, on: v => { o.title = v; } }), named = settingRow('Name', 'Optional. Otherwise it is named after the task.', title); title.maxLength = 60;
  const rows = el('div', 'settings');
  if (choose) { if (!project()) o.project = W.projects[0]?.id; rows.append(settingRow('Project', '', dropdown('Project', W.projects.map(p => [p.id, p.name]), o.project, id => { o.project = id; o.check = null; own.hidden = true; loadChecks(); fit(); }))); }
  rows.append(start, plan, wakes, checks, own, named);
  const foot = el('footer'), then = el('p', 'quiet'), go = primary('', null, { submit: true }); foot.append(then, edged('Cancel', () => { if (both) delete W.gave[o.project]; $('giving').close(); }), go);
  const goalish = () => ['goal', 'claude'].includes(o.what), ready = () => { go.disabled = !['review', 'claude'].includes(o.what) && !o.task.trim() || o.timed && (!o.days.length || !o.at); };
  const fit = () => {
    const k = GIVE[o.what], goal = goalish(); for (const b of kinds.children) b.setAttribute('aria-checked', b.dataset.what === o.what); WHEN.forEach(([timed], i) => pick.children[i].setAttribute('aria-selected', timed === !!o.timed));
    asked.textContent = k.ask; task.placeholder = k.place; checks.hidden = !goal; if (!goal) own.hidden = true; else drawChecks(); pick.hidden = !both; plan.hidden = wakes.hidden = !o.timed;
    start.small.textContent = o.timed ? (o.days.length ? `${timesOf(o)}, also while RemAI is closed.` : 'Pick at least one day.') : 'It waits its turn in the queue. You can close RemAI.';
    then.textContent = (o.what === 'goal' && project()?.claude?.on ? 'Your Claude works on it first, then a model on this PC. ' : o.what === 'review' ? (o.timed ? 'It reads what was committed since the last review. ' : 'It reads what is not committed yet, or else the commits of the last day. ') : '') + k.then;
    go.replaceChildren(icon(o.timed ? 'check' : 'play'), o.timed ? 'Save' : 'Start'); ready();
  };
  body.append(kinds, label, rows, wrong); f.append(body, foot); fit(); loadChecks();
  f.onsubmit = async e => {
    e.preventDefault(); if (go.disabled) return; wrong.textContent = ''; working(go, o.timed ? 'Saving' : 'Starting'); go.disabled = true;
    const wish = { what: o.what, task: o.task, title: o.title, check: goalish() ? o.check || '' : '' };
    try {
      const id = o.timed ? (await remai.saveTime({ ...wish, id: o.id, project: o.project, at: o.at, days: o.days, every: o.every, wake: o.wake }), null) : await remai.giveWork(o.project, wish);
      if (both) delete W.gave[o.project]; $('giving').close(); await refreshList(); if (id) open(id); else drawPage();
    } catch (err) { wrong.textContent = clearError(err); wrong.scrollIntoView({ block: 'nearest' }); go.classList.remove('working'); fit(); }
  };
  return f;
}

/* ---------- The windows of a project: its settings, starting work, and adding one ---------- */
const WINDOWS = ['project-settings', 'queue-settings', 'giving', 'adding'];
for (const id of WINDOWS) closesOutside($(id));
const needsLook = p => (p.checks || []).some(c => c.state === 'asked');
function settingsButton(p) {
  const b = button('Settings', () => openSettings(p), { pic: 'sliders', cls: 'chip to-settings' }); if (needsLook(p)) { b.append(el('i', 'dot')); b.title = 'Claude asks to run a check'; } return b;
}
function openSettings(p) { lookForClaude(); W.settings = p.id; W.settled = W.noClaude = ''; loadAdvice(p.id); openWindow($('project-settings'), 'Settings', p.name, el('div', 'scroll')); drawSettings(); }
function drawSettings() {
  const box = $('project-settings'); if (!box.open) return; const p = W.projects.find(p => p.id === W.settings); if (!p) return box.close();
  if (box.querySelector('select:open')) { clearTimeout(W.later); W.later = setTimeout(drawSettings, 300); return; } // as in the window with models
  const now = JSON.stringify([p, W.advice?.[p.id], CL, W.noClaude, S.models.map(m => m.name), M.probes.done]); if (W.settled === now) return; W.settled = now;
  const body = box.querySelector('.scroll'); settle(body, body, settingsPart(p));
}
// A command Claude asks for holds its work up, so it stands on the page itself.
function askedChecks(p) {
  return (p.checks || []).filter(c => c.state === 'asked').map(c => {
    const set = state => async () => { await remai.setCheck(p.id, c.command, state); loadProjects(); };
    const box = askNote('Claude asks to run a check', [el('code', '', c.command), 'It runs after a model changed files, with your rights in this folder.'], edged('No', set('no')), primary('Allow', set('yes')));
    box.keep = JSON.stringify(['asked', p.id, c]); return box;
  });
}
const RUNS = { listed: ['Only the ones I allowed', 'Allow them under Checks. npm run * allows all that begin like that.'], ask: ['Ask me first', 'It waits for your yes, except for those you always allow.'], wide: ['Nearly everything', 'It still asks before risky ones, such as deleting files or going online.'] };
function commandsRow(p) {
  const now = RUNS[p.commands] ? p.commands : 'listed';
  return settingRow('Commands a model may run by itself', RUNS[now][1], dropdown('Commands a model may run by itself', Object.entries(RUNS).map(([k, [name]]) => [k, name]), now, async v => { await remai.setCommands(p.id, v); loadProjects(); }));
}
function settingsPart(p) {
  const group = (title, more, ...rows) => { const g = el('section', 'group'), box = el('div', 'settings'); box.append(...rows.filter(Boolean)); g.append(el('h3', '', title), box); g.keep = JSON.stringify([title, p, S.models.map(m => m.name), more]); return g; };
  return [group('Claude settings', [CL, W.noClaude], p.linked && p.hears ? null : settingRow(p.linked ? 'The connection is old' : 'Claude is not connected', p.linked ? 'Updated, Claude also gets the messages that name it.' : 'Connected, it can hand work in this folder to your models, and it answers when you name it in a chat.', linkButton(p)), claudeSwitch(p), claudeLine(p)),
    group('Project settings', W.advice?.[p.id], advicePart(p), modelsPart(p), rulesPart(p),
      settingRow('Remove this project', `Takes ${p.name} out of RemAI. The folder and its files stay as they are, and its jobs are kept under Work from Claude.`, removeButtonOf(p, 'chip'))),
    group('What models may do', null,
      settingRow('RemAI may change files', p.edit === false ? 'Jobs from Claude can only read.' : 'You see every change and can undo it.', toggle(p.edit !== false, 'RemAI may change files', async on => { await remai.allowEdits(p.id, on); loadProjects(); })),
      commandsRow(p), checksPart(p), formatPart(p))];
}

// A model on this PC suggests rules and settings, and the user picks what is kept. See lib/advise.js
const ADVICE = { rule: ['Rules', 'Given to every job and chat of this project'], topic: ['Topics', 'Given only for the files they fit'], limit: ['Limits', 'Files no model may change'], check: ['Checks', 'Commands that may run by themselves after a change, with your rights'] };
async function loadAdvice(id) { (W.advice ||= {})[id] = await remai.advice(id).catch(() => null); drawSettings(); }
function advicePart(p) {
  const a = W.advice?.[p.id], redo = () => loadAdvice(p.id), ask = async () => { try { await remai.advise(p.id); } catch (e) { (W.advice ||= {})[p.id] = { state: 'bad', why: clearError(e) }; drawSettings(); return; } redo(); }, end = async () => { await remai.endAdvice(p.id); redo(); };
  if (a?.state === 'working') return settingRow('A model reads this project', waitLine(a.waiting ? 'Waiting for the graphics card' : a.n ? 'Writing its suggestions' : `${a.model} reads the documents`), button('Stop', end));
  if (a?.state !== 'ready') return settingRow('Suggest rules and settings', [a?.why && el('small', 'bad', a.why), 'A model on this PC reads the documents of this project. You choose what is kept.'].filter(Boolean), button(a ? 'Try again' : 'Suggest', ask, { pic: 'spark' }));
  if (!a.items.length) return settingRow('Nothing to add', `${a.model} found nothing that is missing.`, button('Close', end));
  const picks = a.picks ||= new Set(a.items.flatMap((x, i) => (x.kind === 'check' ? [] : [i]))), box = el('div', 'advice'), wrong = el('p', 'bad'), use = primary('', async e => { working(e.currentTarget, 'Saving'); try { await remai.takeAdvice(p.id, [...picks]); await loadProjects(); redo(); } catch (err) { wrong.textContent = clearError(err); count(); } });
  const count = () => { use.replaceChildren(icon('check'), picks.size ? `Keep ${picks.size}` : 'Keep none'); use.disabled = !picks.size; }; box.append(el('b', '', 'Suggestions'), el('small', '', `From ${a.model}. A small model can be wrong, so read them before you keep them. You can change them later.`));
  for (const [kind, [name, about]] of Object.entries(ADVICE)) { const l = a.items.map((x, i) => [x, i]).filter(([x]) => x.kind === kind); if (!l.length) continue; box.append(el('h4', '', name), el('small', '', about));
    for (const [x, i] of l) { const row = el('div', 'rule'), info = el('div'), words = kind === 'topic' ? topicText(x) : x.text; info.append(el(kind === 'rule' || kind === 'topic' ? 'span' : 'code', '', words)); if (x.why) info.append(el('small', '', x.why)); row.append(info, toggle(picks.has(i), `Keep: ${words}`, on => { picks[on ? 'add' : 'delete'](i); count(); })); box.append(row); } }
  const row = answers(use, button('Throw away', end)); count(); box.append(wrong, row); return box;
}

// Which model does Claude's work in this project. Left alone, the defaults hold.
const USES = [['general', 'Everyday'], ['code', 'Coding'], ['audit', 'Auditing']];
function modelsPart(p) {
  const picks = el('div', 'picks'), own = USES.filter(([k]) => p.models?.[k]);
  for (const [kind, name] of USES) {
    const line = el('label'); line.append(name, dropdown(name, [['', `Default (${p.usual?.[kind] || 'the smallest model'})`], ...S.models.map(m => [m.name, m.name, fromHugging(m.name) && !M.probes.done[m.name]?.chat])],
      S.models.some(m => m.name === p.models?.[kind]) ? p.models[kind] : '', async v => { await remai.projectModel(p.id, kind, v); loadProjects(); })); picks.append(line);
  }
  const box = fold('Models', own.length ? own.map(([k, name]) => `${name}: ${p.models[k]}`).join(', ') : 'The defaults, for every kind of work', W.models === p.id, on => { W.models = on ? p.id : null; },
    el('small', '', 'Claude says what kind of work a job is, and the model chosen for it does the job.'), picks); box.classList.add('models'); return box;
}

/* ---------- Commands that check the work in a project ---------- */
function checksPart(p) {
  const list = p.checks || [], asked = list.filter(c => c.state === 'asked'), yes = list.filter(c => c.state === 'yes');
  const box = fold('Checks', asked.length ? `Claude asks to run ${asked.map(c => c.command).join(', ')}` : yes.length ? `${yes.map(c => c.command).join(', ')} may run after a change` : 'Commands such as npm test that may run after a change', asked.length > 0 || W.checks === p.id, on => { W.checks = on ? p.id : null; }), inner = box.inner;
  const set = async (command, state) => { W.checks = p.id; try { await remai.setCheck(p.id, command, state); await loadProjects(); } catch (e) { inner.querySelector('.bad')?.remove(); inner.append(el('p', 'bad', clearError(e))); } };
  inner.append(el('small', '', 'When Claude asks for one, it runs after the model changed files, and the model repairs what it finds. It runs with your rights in this folder, together with the code the model just wrote.'));
  for (const c of [...asked, ...yes, ...list.filter(c => c.state === 'no')]) {
    const row = el('div', 'rule'), press = (words, state, cls) => button(words, () => set(c.command, state), { cls });
    row.append(el('code', '', c.command));
    if (c.state === 'yes') row.append(iconButton('close', `Remove ${c.command}`, () => set(c.command, '')));
    else if (c.state === 'asked') row.append(press('Allow', 'yes', 'btn primary'), press('No', 'no', 'btn edged'));
    else row.append(el('small', '', 'You said no'), press('Allow after all', 'yes', 'chip'));
    inner.append(row);
  }
  const add = addLine('Add a command', text => set(text, 'yes'));
  const row = answers(); inner.append(add, row);
  remai.likelyChecks(p.id).then(all => { for (const c of all) if (!list.some(x => x.command === c)) row.append(button(`Allow ${c}`, () => set(c, 'yes'))); }).catch(() => {});
  return box;
}

// The project's own formatter, for what a model changed.
function formatPart(p) {
  const had = p.format, box = fold('Tidy up after a change', had ? `${had.command.replace(' {files}', '')}, for ${had.files.join(' ')}` : 'Run the formatter of this project on what a model changed', W.format === p.id, on => { W.format = on ? p.id : null; }), inner = box.inner; box.classList.add('format');
  const set = async f => { W.format = p.id; try { await remai.setFormat(p.id, f); await loadProjects(); } catch (e) { inner.querySelector('.bad')?.remove(); inner.append(el('p', 'bad', clearError(e))); } };
  const form = el('form', 'details'), line = textField('', { value: had?.command, place: 'npx prettier --write {files}' }), files = textField('', { value: had?.files.join(' '), place: '*.js *.ts' }), row = answers(primary('Save', null, { submit: true })); if (had) row.append(button('Do not tidy', () => set(null)));
  form.append(labelled('Command', '', line), labelled('For these files', '', files), row); form.onsubmit = e => { e.preventDefault(); if (line.value.trim()) set({ command: line.value, files: files.value.split(/[\s,]+/) }); };
  inner.append(el('small', '', 'It runs before the check, with your rights. Only what it does around the changed lines is kept, so a file that was never formatted does not change all over.'), form);
  if (!had) remai.likelyFormats(p.id).then(all => { for (const f of all) row.append(button(`Use ${f.command.replace('npx --no-install ', '').split(' ')[0]}`, () => set(f), { title: f.command })); }).catch(() => {});
  return box;
}

/* ---------- Corrections that keep coming back ---------- */
// They are looked up when the page is drawn, and the page is drawn again when there is something new.
function repeats(p) {
  remai.lessons(p.id).then(l => { const now = JSON.stringify(l); const had = (W.lessons ||= {})[p.id]; if (had?.now !== now) { W.lessons[p.id] = { now, l }; if (l.length || had?.l.length) { W.drawn = null; drawPage(); } } }).catch(e => console.error(e));
  return (W.lessons?.[p.id]?.l || []).map(g => {
    const key = g.ids[0], text = textField('The rule', { value: W.drafts?.[key] ?? g.whys[0], rows: 2, small: true, on: v => { W.drafts = { ...W.drafts, [key]: v }; } });
    const end = async (b, rule) => { working(b, 'Saving'); try { await remai.settleLesson(p.id, g.ids, rule); W.lessons[p.id] = null; W.drawn = null; drawPage(); } catch (e) { card.append(el('p', 'bad', clearError(e))); b.replaceWith(el('span')); } };
    const card = askNote(`Claude corrected the same thing ${g.ids.length} times`, [g.whys.slice(0, 3).join(' '), text, answers(primary('Make it a rule', e => text.value.trim() && end(e.currentTarget, text.value.trim())), edged('No rule', e => end(e.currentTarget, ''))),
      'As a rule, every model in this project is told. Write it as what has to be done.']); card.classList.add('lesson');
    card.keep = 'lesson' + key; return card;
  });
}

/* ---------- The rules of a project ---------- */
const RULEKINDS = [['rule', 'Rules', 'What always holds, such as: Balance belongs in the data files, not in the code.'], ['topic', 'Topics', 'Parts of your own documents, given to jobs on the files they are for. Claude can add these too.'], ['limit', 'Not to be changed', 'Files the models may not change, such as Docs/ or *.lock']];
const topicText = t => `${t.name}: “${t.heading}” in ${t.file}${t.when.length ? `, for ${t.when.join(', ')}` : ''}`;
// A topic needs a document and a heading in it, so it has a small form of its own.
function topicForm(change) {
  const box = el('div'), open = button('Add a topic', () => { open.hidden = true; form.hidden = false; form.querySelector('input').focus(); }, { pic: 'plus' }), form = el('form', 'details topic'), field = (name, place, about) => { const i = textField('', { place }); form.append(labelled(name, about, i)); return i; };
  const name = field('Name', 'Damage'), file = field('Document', 'Docs/MASTER.md', 'A text file in this project'), heading = field('Heading', 'How damage works', 'The part under this heading is given to the model'), when = field('For work on (optional)', 'Source/Combat/, *.json', 'Files or folders, with commas between them. Without any, a model reads it when it sees fit.');
  form.append(answers(primary('Add topic', null, { submit: true }), edged('Cancel', () => { form.hidden = true; form.reset(); open.hidden = false; }))); form.hidden = true;
  form.onsubmit = e => { e.preventDefault(); const empty = [name, file, heading].find(i => !i.value.trim()); if (empty) return empty.focus(); change({ add: [{ kind: 'topic', name: name.value, file: file.value, heading: heading.value, when: when.value.split(',').map(w => w.trim()).filter(Boolean) }] }); };
  box.append(open, form); return box;
}
function rulesPart(p) {
  const box = fold('Project rules', 'Reading them', W.rules === p.id, on => { W.rules = on ? p.id : null; }), words = box.small, inner = box.inner; let last = '', pastOpen = false;
  const say = e => { inner.querySelector('.bad')?.remove(); if (e) { const b = el('p', 'bad', clearError(e)); (inner.querySelector('form.topic:not([hidden]) .answers') || inner).append(b); b.scrollIntoView({ block: 'nearest' }); } };
  const change = async what => { try { await remai.writeRules(p.id, what); say(); await fill(true); return true; } catch (e) { say(e); return false; } };
  async function fill(force) {
    const r = await remai.rules(p.id).catch(() => null), now = JSON.stringify(r); const at = inner.contains(document.activeElement) && document.activeElement;
    if (!r || (!force && (now === last || at && at.matches('input, textarea') && at.value !== (at.was || '')))) return; // not while somebody types
    last = now; const count = k => r.items.filter(i => i.kind === k).length;
    words.textContent = r.stale.length ? 'Something needs a look' : r.items.length ? `${plural(count('rule'), 'rule')}, ${plural(count('topic'), 'topic')} and ${plural(count('limit'), 'limit')}, given to every job` : 'None yet. Ask Claude in this project to write them, or add the first one yourself.';
    inner.replaceChildren(...r.stale.map(s => el('p', 'why', s + ' Ask Claude to check the rules.')));
    for (const [kind, name, about] of RULEKINDS) {
      inner.append(el('h4', '', name), el('small', '', about));
      for (const i of r.items.filter(i => i.kind === kind)) {
        const row = el('div', 'rule'), text = kind === 'topic' ? el('span', '', topicText(i)) : textField(i.id, { value: i.text, rows: Math.ceil(i.text.length / 52) || 1, small: true });
        if (kind !== 'topic') { text.was = i.text; text.onchange = async () => { if (text.value.trim() ? !await change({ change: [{ id: i.id, text: text.value }] }) : !await change({ remove: [i.id] })) text.focus(); }; }
        row.append(text, iconButton('close', `Remove ${i.id}`, () => change({ remove: [i.id] }))); inner.append(row);
      }
      if (kind === 'topic') { inner.append(topicForm(change)); continue; }
      const place = kind === 'rule' ? 'Add a rule' : 'Add a file or folder';
      inner.append(addLine(place, async text => { if (await change({ add: [{ kind, text }] })) inner.querySelector(`[aria-label="${place}"]`).focus(); }));
    }
    if (r.log.length) {
      const past = el('details'), s = el('summary', '', 'Changes'); past.append(s); past.open = pastOpen; past.ontoggle = () => { if (past.isConnected) pastOpen = past.open; };
      for (const e of r.log) {
        const row = el('div', 'rule'), info = el('div'), show = i => (i.kind === 'topic' ? topicText(i) : i.text);
        info.append(el('b', '', `${e.by === 'claude' ? 'Claude' : 'You'}, ${when(e.at)}${e.why ? `: ${e.why}` : ''}`), ...e.steps.flatMap(x => [x.was && el('del', '', show(x.was)), x.now && el('ins', '', show(x.now))].filter(Boolean)));
        row.append(info);
        if (e.undone) row.append(el('small', '', 'Undone')); else row.append(button('Undo', async () => { try { await remai.undoRule(p.id, e.id); say(); await fill(true); } catch (err) { say(err); } }, { pic: 'retry' }));
        past.append(row);
      }
      inner.append(past);
    }
    if (at && !force) inner.querySelector(`[aria-label="${at.getAttribute('aria-label')}"]`)?.focus();
  }
  fill(); const timer = setInterval(() => { if (box.isConnected) fill(); else if (box.seen) clearInterval(timer); box.seen ||= box.isConnected; }, 2000);
  return box;
}

/* ---------- Adding a project ---------- */
async function addProjects() {
  const body = el('div', 'scroll'), box = openWindow($('adding'), 'Add a project', 'Your models and Claude can then work together in its folder.', body); body.append(loadingCards('Looking for folders Claude has worked in', 3));
  const found = await remai.claudeProjects().catch(() => []); if (!box.contains(body)) return;
  const wrong = el('p', 'bad'), other = button('Pick another folder', () => add(), { pic: 'folder' }), foot = el('footer');
  const add = async folder => {
    wrong.textContent = ''; const p = await remai.addProject(folder).catch(e => { wrong.textContent = clearError(e); return null; });
    drawExtras(); if (p) return go(p.id); if (folder) list();
  };
  const list = () => body.replaceChildren(wrong, ...(found.length ? [el('h3', '', 'Folders Claude has worked in'), ...found.map(p => {
    return entry(p.name, [cut(p.folder), [p.threads && `${plural(p.threads, 'thread')} in Claude`, p.at && `last used ${when(p.at)}`].filter(Boolean).join(' · ')], primary('Add', e => { working(e.currentTarget, 'Adding'); add(p.folder); }, { label: `Add ${p.name}` }));
  })] : [emptyState('folder', 'Nothing new', 'Every folder Claude has worked in is already added. You can pick any other folder.')]));
  list(); foot.append(el('p', 'quiet', 'Models may change files in a project you add. You can undo every change, or switch this off in its settings.'), other); box.append(foot);
}

/* ---------- The top of a job ---------- */
function jobCard(c) {
  const item = S.list.find(x => x.id === c.id), j = item?.job;
  if (!j) return null;
  const card = el('div', 'jobcard ' + j.state), path = crumbs([['Work', () => go('work')], ...(j.project ? [[projectName(j.project), () => go(j.project)], [j.thread, () => go(j.project, j.thread)]] : [])]);
  const facts = el('p');
  facts.append(el('b', '', j.doing && j.question && !j.question.answer ? 'Waiting for an answer' : STATEWORD[j.state]), [j.tools === 'search' ? 'Searching' : j.tools === 'web' ? 'Web research' : KIND[j.kind], j.model, j.parts > 1 && `${j.finished} of ${j.parts} ${j.tools ? 'steps' : 'parts'}`, j.attempt > 1 && `attempt ${j.attempt}`, j.round > 1 && `${active(j) ? 'round' : 'rounds:'} ${j.round}`, j.read && `${fmt.n(j.read)} tokens read`, j.wrote && `${fmt.n(j.wrote)} written`, j.ms && fmt.s(j.ms)].filter(Boolean).map(x => ` · ${x}`).join(''));
  card.append(path, facts);
  if (j.note || j.state === 'lost') card.append(el('p', 'why', j.note || 'What ran this job was closed or restarted before it was done. It is taken up again when Claude is opened, if that is within a day.'));
  if (j.after) { const from = S.list.find(x => x.id === j.after.id), row = el('p', 'from', 'Goes on from '); row.append(from ? link(j.after.title, () => open(from.id)) : j.after.title); card.append(row); }
  if (j.tidy) card.append(el('p', '', j.tidy.problem ? `The formatter did not work: ${j.tidy.problem}` : j.tidy.files ? `The formatter tidied ${plural(j.tidy.files, 'file')}.` : 'The formatter found nothing to tidy.'));
  if (j.git) card.append(el('p', '', `It read ${j.git}.`));
  if (j.verdict) card.append(el('p', '', `Claude ${j.boss ? 'says it is done' : WENT[j.verdict.how]}${j.verdict.why ? `: ${j.verdict.why}` : '.'}`));
  { const n = tokensSaved(j); if (n != null && !active(j)) card.append(el('p', '', n >= 0 ? `About ${fmt.n(n)} tokens saved for Claude.` : `It cost Claude about ${fmt.n(-n)} tokens more than doing it itself.`)); }
  if (j.boss) card.append(el('p', '', `Claude gave this work${j.boss.back ? ` and sent it back ${j.boss.back === 1 ? 'once' : `${j.boss.back} times`}` : ''}.`));
  if (j.byClaude) { const c = j.byClaude; card.append(el('p', '', c.now ? 'Your Claude is doing this round.' : [c.rounds ? `Claude did ${plural(c.rounds, 'round')} of this.` : '', c.why ? `A local model took over, because ${c.why}.` : ''].filter(Boolean).join(' '))); }
  if (j.memory) card.append(el('p', '', `It kept up to ${fmt.n(j.memory.context)} tokens in mind.${j.memory.onCard != null ? j.memory.onCard > 99 ? ' The whole model was on the graphics card.' : ` ${j.memory.onCard}% of the model was on the graphics card, the rest in normal memory, which is slower.` : ''}`));
  if (j.rules) card.append(el('p', '', [j.rules.count && `It was given ${plural(j.rules.count, 'project rule')}`, j.rules.topics.length && `${j.rules.count ? 'and' : 'It was given'} ${j.rules.topics.join(', ')}`].filter(Boolean).join(' ') + '. ' + j.rules.problems.join(' ')));
  if (j.steps) card.append(stepList(j.steps));
  if ((j.doing || j.phase) && !(j.question && !j.question.answer)) card.append(waitLine(j.doing || j.phase));
  if (j.check) { const d = el('details', 'checked'), s = el('summary', j.check.ok ? 'good' : 'bad', j.check.text.split('\n')[0] + (j.check.fixes ? ` It repaired its own work ${j.check.fixes === 1 ? 'once' : 'twice'}.` : '')); d.append(s, el('pre', '', j.check.text)); card.append(d); }
  if (j.doubts) card.append(el('p', 'why', 'Look at this yourself, it can make work seem done. ' + j.doubts.join(' ')));
  if (active(j)) {
    if (j.change) card.append(el('p', '', j.tools ? (j.copy ? 'It works in a separate copy. The project gets the result when it is finished and fits.' : 'It works in the folder of the project.') : 'Nothing is in the files yet. The code shows up below while it is written.'));
    const b = button('Stop this job', () => { W.stopping = c.id; working(b, 'Stopping'); remai.stop(c.id); }, { pic: 'close' });
    if (W.stopping === c.id) working(b, 'Stopping');
    card.append(answers(b));
  }
  else if (j.retried) { const next = S.list.find(x => x.id === j.retried); if (next) { const row = el('p', 'from', 'It was tried again in '); row.append(link(next.title, () => open(next.id))); card.append(row); } }
  else if (j.state !== 'done') { const row = answers(), b = button('Try again', async () => { working(b, 'Asking for it again'); try { const id = await remai.retryJob(c.id); await refreshList(); open(id); } catch (err) { row.append(el('p', 'bad', clearError(err))); b.remove(); } }, { pic: 'retry' }); row.append(b); card.append(row); }
  if (j.waits) {
    const b = primary('Put it into the project', async () => { working(b, 'Putting it in'); try { await remai.applyJob(c.id); await refreshList(); } catch (err) { b.previousSibling.append(el('p', 'bad', clearError(err))); b.replaceWith(el('span')); } });
    card.append(askNote('Its last work is not in the project', `${j.waits.why} It is about ${j.waits.files.join(', ')}.`, b));
  }
  if (j.changes) card.append(changesPart(j, async () => { await remai.undoJob(c.id); await refreshList(); }, c.id, active(j) || j.waits ? null : async (path, block, to) => { await remai.review(c.id, null, path, block, to); await refreshList(); }));
  return card;
}
// The steps of a plan, and how each went.
function stepList(steps) {
  const list = el('ol', 'steps'), word = { done: 'Done', failed: 'Did not work', running: 'Working on it', stopped: 'Stopped', todo: 'Not begun' };
  for (const s of steps) {
    const row = el('li', s.state), words = el('span'); row.title = word[s.state];
    words.append(el('b', '', s.title), el('small', '', [s.commit && `commit ${s.commit}`, s.rounds > 1 && `${s.rounds} rounds`, s.attempts > 1 && `${s.attempts} attempts`, s.note].filter(Boolean).join(' · ')));
    row.append(s.state === 'stopped' ? mark('', 'close') : mark(s.state), words); list.append(row);
  }
  return list;
}
// At the bottom, where one types in a chat: what a running job asks, or a word to it.
function drawTalk() {
  const c = S.chat, j = c && fromClaude() && S.list.find(x => x.id === c.id)?.job, box = $('talk'), asks = j?.doing && j.question && !j.question.answer;
  const key = j && active(j) ? c.id + (asks ? j.question.text : '') : '';
  if (box.dataset.key === key) return; // what is being typed stays
  box.dataset.key = key; box.hidden = !key; box.replaceChildren(...key ? [asks ? questionBox(c.id, j.question) : sayBox(c.id, 'Tell it something while it works')] : []);
}
// Text for a job that is running. It hears it before its next step.
function sayBox(id, hint) {
  const f = el('form', 'say'), input = textField(hint, { value: W.said?.[id], place: hint, raised: true, small: true, on: v => { W.said = { ...W.said, [id]: v }; } });
  f.onsubmit = async e => { e.preventDefault(); const text = input.value.trim(); if (!text) return; input.value = ''; W.said = {}; await remai.sayToJob(id, text); input.placeholder = 'Sent. It reads this before its next step'; };
  f.append(input, button('Send', null, { submit: true })); return f;
}
function questionBox(id, q) {
  const row = answers(), box = askNote(q.text); box.classList.add('question');
  for (const o of q.options || []) row.append(button(o, async e => { working(e.currentTarget, 'Sending'); await remai.sayToJob(id, o); }));
  if (q.user) { box.append(row, el('small', '', 'Only you can answer this, not Claude. Without an answer it goes on without the command after half an hour.')); return box; }
  row.append(sayBox(id, 'Your answer')); box.append(row, el('small', '', 'Claude can answer as well. Without an answer it goes on by itself after half an hour.')); return box;
}
/* ---------- Code, as lines taken out and put in ---------- */
const lineCount = t => (t ? t.split('\n').length : 0);
function plusMinus(files) {
  const n = files.flatMap(f => f.blocks).reduce((n, b) => [n[0] + lineCount(b.now), n[1] + lineCount(b.old)], [0, 0]);
  return [`+${fmt.n(n[0])}`, `−${fmt.n(n[1])}`];
}
function fileNode(path, about, files) {
  const d = el('details', 'file'), label = el('summary'), [plus, minus] = plusMinus(files); label.title = path;
  label.append(icon('down'), el('b', '', path.split(/[\\/]/).pop()), el('small', '', about), el('span', 'plus', plus), el('span', 'minus', minus));
  d.append(label);
  return d;
}
// marks(block, number): what stands beside the line number, when the user can decide about each block.
function codeLines(blocks, marks) {
  const code = el('pre');
  for (const [k, b] of blocks.entries()) {
    if (b.line) { const i = el('i', '', `Line ${b.line}`); if (marks) i.append(...marks(b, k)); code.append(i); }
    for (const [tag, t] of [['del', b.old], ['ins', b.now]]) if (t) for (const l of t.split('\n')) code.append(el(tag, b.undone ? 'gone' : '', l || ' '));
  }
  return code;
}
// The code in a reply, also while it is still being written. The form is the one in lib/edits.js.
function codeWritten(text) {
  const out = []; let words = [], file = '', b = null, at = '';
  const said = () => { const t = words.join('\n').trim(); words = []; if (t) out.push(el('p', '', t)); };
  const show = () => {
    let old = b.old, now = b.now; b = null;
    if (at === 'done') while (old.length && now.length && old[0].trimEnd() === now[0].trimEnd()) { old = old.slice(1); now = now.slice(1); }
    if (at === 'done') while (old.length && now.length && old.at(-1).trimEnd() === now.at(-1).trimEnd()) { old = old.slice(0, -1); now = now.slice(0, -1); }
    const f = { blocks: [{ old: old.join('\n'), now: now.join('\n') }] }, d = fileNode(file || 'Code', '', [f]);
    d.open = true; d.append(codeLines(f.blocks)); out.push(d);
  };
  for (const l of text.replace(/\r\n/g, '\n').split('\n')) {
    const name = !b && /^[ \t#*`]*FILE:[ \t]*[`"*]*([^`"*]+)/.exec(l);
    if (name) { said(); file = name[1].trim(); }
    else if (!b && /^<{5,9} ?OLD/.test(l)) { said(); b = { old: [], now: [] }; at = 'old'; }
    else if (!b) { if (!/^\s*```/.test(l)) words.push(l); }
    else if (at === 'old' && /^={5,9}[ \t]*$/.test(l)) at = 'now';
    else if (at === 'now' && /^>{5,9} ?NEW/.test(l)) { at = 'done'; show(); }
    else b[at].push(l);
  }
  if (b) show();
  said();
  return out;
}
// Changed files the way a commit shows them: the files at the side, and the one that is picked in full.
// files: [{ path, made, about, list: [{ title, blocks }] }]. key: where the picked file is remembered.
// Nothing in it scrolls up or down by itself, so the page never gets stuck on it. Long lists and long files are cut, and open with one click.
const FEW = 8, SHORT = 26;
// act(path, block, to): keeps or takes back a file or one block in it.
function commitView(files, key, act) {
  const box = el('div', 'commit' + (files.length === 1 ? ' one' : '')), side = el('div', 'names'), left = el('div', 'side'), view = el('div', 'view');
  const base = files.length > 1 ? shared(files.map(f => f.path.replaceAll('\\', '/').split('/').slice(0, -1))) : 0;
  const open = W.opened ||= new Set(), more = (text, name, then) => button(text, () => { open.add(name); then(); }, { cls: 'more' });
  // Folds it again. The place where it stood stays in sight.
  const less = (text, name, then) => button(text, () => { open.delete(name); then(); if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' }); }, { cls: 'more' });
  const show = f => {
    W.picked.set(key, f.path);
    for (const b of side.children) b.setAttribute('aria-selected', b.file === f);
    const head = el('header'), [plus, minus] = plusMinus(f.list); head.title = f.path;
    head.append(el('b', '', f.path.split(/[\\/]/).pop()), el('small', '', [f.made && 'new file', f.about].filter(Boolean).join(' · ')), el('span', 'plus', plus), el('span', 'minus', minus));
    const code = el('div', 'lines'), all = key + '\n' + f.path, one = f.list[0];
    const press = (pic, words, block, to) => { const b = button(words, async () => { b.disabled = true; try { await act(f.path, block, to); } catch (err) { view.querySelector('.bad')?.remove(); head.after(el('p', 'bad', clearError(err))); b.disabled = false; } }, { pic: pic, cls: 'small' }); b.setAttribute('aria-label', `${words}, ${block == null ? 'the whole file' : `line ${one.blocks[block].line}`}`); return b; };
    const marks = (x, block) => (x.undone ? [el('em', '', 'Undone'), press('retry', 'Put it back', block, 'back')] : x.kept ? [el('em', 'fine', 'Kept'), press('undo', 'Undo', block, 'undone')] : [press('check', 'Keep', block, 'kept'), press('undo', 'Undo', block, 'undone')]);
    const folds = f.list.reduce((n, x) => n + codeLines(x.blocks).children.length, 0) > SHORT * 1.4, shorter = folds && open.has(all) ? () => less('Show less', all, () => show(f)) : null;
    if (shorter) head.append(shorter()); // the header stays in sight while the code goes by
    if (act) { const box = el('span', 'marks'); box.append(...marks(one, null)); head.append(box); }
    code.append(...f.list.flatMap(x => [x.title && el('p', 'by', x.title), codeLines(x.blocks, act && x.blocks.length > 1 ? marks : null)].filter(Boolean)));
    const lines = [...code.querySelectorAll('pre > *')], cut = !open.has(all) && lines.length > SHORT * 1.4 ? lines.slice(SHORT) : []; for (const l of cut) l.hidden = true;
    if (cut.length) for (const p of code.querySelectorAll('pre')) if (![...p.children].some(l => !l.hidden)) { p.hidden = true; if (p.previousElementSibling?.className === 'by') p.previousElementSibling.hidden = true; }
    view.replaceChildren(head, code, ...cut.length ? [more(`Show all ${fmt.n(lines.length)} lines`, all, () => show(f))] : shorter ? [shorter()] : []);
  };
  for (const f of files) {
    const b = el('button'), parts = f.path.replaceAll('\\', '/').split('/'), words = el('span'), [plus, minus] = plusMinus(f.list);
    words.append(el('b', '', parts.at(-1)), el('small', '', parts.slice(base, -1).join('/') || (f.made ? 'new file' : '')));
    b.append(words, ...act && f.list[0].undone ? [el('small', '', 'Undone')] : act && f.list[0].kept ? [icon('check')] : [el('span', 'plus', plus), el('span', 'minus', minus)]); b.file = f; b.title = f.path; b.setAttribute('role', 'tab'); b.onclick = () => show(f);
    side.append(b);
  }
  side.setAttribute('role', 'tablist'); side.setAttribute('aria-label', 'Changed files');
  side.onkeydown = e => { const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...side.children].filter(b => !b.hidden), to = step && all[all.indexOf(document.activeElement) + step]; if (to) { e.preventDefault(); to.focus(); to.click(); } };
  const first = files.find(f => f.path === W.picked.get(key)) || files[0];
  left.append(side);
  const list = focus => {
    const all = open.has(key), rest = [...side.children].slice(FEW); left.querySelector('.more')?.remove(); for (const b of rest) b.hidden = !all && b.getAttribute('aria-selected') !== 'true';
    if (files.length > FEW + 1) { const b = all ? less('Show fewer files', key, () => list()) : more(`Show all ${files.length} files`, key, () => list(true)); b.append(icon('down')); b.setAttribute('aria-expanded', all); left.append(b); } if (focus) rest[0].focus();
  };
  box.append(...(files.length > 1 ? [left] : []), view);
  show(first); list();
  return box;
}
// How many folders at the start all files have in common.
const shared = lists => { let n = 0; while (lists.every(l => l.length > n && l[n] === lists[0][n])) n++; return n; };

// Every file the jobs of a thread changed, with what each job did to it.
function threadCode(jobs) {
  const files = new Map();
  for (const c of [...jobs].reverse()) if (!c.job.undone) for (const f of (c.job.changes || []).filter(f => !f.undone).map(f => ({ ...f, blocks: f.blocks.filter(b => !b.undone) }))) files.set(f.path, [...files.get(f.path) || [], { ...f, title: c.title }]);
  if (!files.size) return null;
  const box = el('section', 'changes');
  box.keep = JSON.stringify([S.place, S.thread, [...files]]);
  box.append(el('h3', '', `${plural(files.size, 'file')} changed in this thread ${plusMinus([...files.values()].flat()).join(' ')}`),
    commitView([...files].map(([path, list]) => ({ path, made: list[0].made, about: plural(list.length, 'job'), list })), S.place + S.thread));
  return box;
}
// What the job did to the files, line by line, and the way back.
function changesPart(j, undo, key, act) {
  const box = el('section', 'changes'), top = answers();
  if (!j.changes.length) { box.append(el('p', '', 'It looked at the files and changed nothing.')); return box; }
  top.append(el('b', '', j.undone ? `${plural(j.changes.length, 'file')} changed, then undone` : `${plural(j.changes.length, 'file')} changed ${plusMinus(j.changes).join(' ')}`));
  const open = j.undone ? 0 : j.changes.filter(f => !f.kept && !f.undone && !f.blocks.every(b => b.kept || b.undone)).length;
  if (act && !j.undone && open && j.changes.length > 1) { const b = button('Keep all', async () => { working(b, 'Keeping'); for (const f of j.changes) for (const k of f.blocks.some(b => b.undone) ? f.blocks.keys() : [null]) if (!(k == null ? f : f.blocks[k]).undone) await act(f.path, k, 'kept'); }, { pic: 'check' }); top.append(b); }
  if (act && !open && !j.undone) top.append(el('span', 'fine', 'You looked at all of it'));
  if (!j.undone && !j.changes.every(f => f.undone)) top.append(button('Undo these changes', async e => {
    working(e.currentTarget, 'Undoing');
    try { await undo(); } catch (err) { box.append(el('p', 'bad', clearError(err))); }
  }, { pic: 'retry' }));
  box.append(top, commitView(j.changes.map(f => ({ path: f.path, made: f.made, list: [f] })), key, j.undone ? null : act));
  return box;
}
function refreshJobCard() {
  const old = $('thread').querySelector('.jobcard'), fresh = S.chat && old && jobCard(S.chat);
  drawTalk();
  if (fresh && fresh.textContent !== old.textContent) old.replaceWith(fresh);
}
// From the page of a project it is about that project.
function newChat(project) { return open(null, project ?? (projectName(S.place) ? S.place : '')); }
$('home').onclick = () => go('work');
