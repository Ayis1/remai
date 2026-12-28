// The queue: what runs on the graphics card, what waits for it and in which
// order, and what did not work. Jobs of every Claude session stand in one line.
const Q = { paused: false, order: [], times: [], form: null };
const loadQueue = async () => { const [q, times] = await Promise.all([remai.queue().catch(() => ({})), remai.times().catch(() => [])]); Object.assign(Q, q, { times }); $('paused').hidden = !Q.paused; };
$('queue').onclick = () => go('queue');

const pauseButton = cls => { const b = pageButton(Q.paused ? 'Go on' : 'Pause', Q.paused ? 'play' : 'pause', async () => { await remai.pauseQueue(!Q.paused); await refreshList(); }, cls); b.dataset.k = 'pause'; return b; };
// Shown wherever jobs stand, because a line that does not move looks like a fault.
const pausedNote = () => { const n = el('div', 'may asked standing'), words = el('div'); words.append(el('b', '', 'Jobs are paused'), el('small', '', 'What was running stops after its next step, and nothing new begins. Your own chats go on.')); n.append(words, pauseButton('btn primary')); n.keep = 'paused'; return n; };

function queuePage() {
  const jobs = S.list.filter(c => c.job), place = c => { const at = Q.order.indexOf(c.id); return at < 0 ? 1e9 : at; };
  const running = jobs.filter(c => c.job.state === 'running'), waiting = jobs.filter(c => c.job.state === 'waiting').sort((a, b) => place(a) - place(b) || a.job.startedAt - b.job.startedAt);
  const broken = jobs.filter(c => /failed|stopped|lost/.test(c.job.state) && !c.job.retried && Date.now() - c.updatedAt < 3 * 864e5).slice(0, 20), out = [];
  const head = el('header'), row = el('div', 'headline'); row.append(el('h2', '', 'Queue')); if (!Q.paused) row.append(pauseButton('chip')); head.append(row, el('p', 'quiet', 'One job uses the graphics card at a time. Your own chats go before all of them.')); if (W.problem) head.append(el('p', 'bad', W.problem));
  head.keep = 'head' + Q.paused + W.problem; out.push(head); if (Q.paused) out.push(pausedNote());
  const part = (name, rows) => { const s = el('section', 'now'); s.append(el('h3', '', name), ...rows); s.keep = JSON.stringify([name, rows.map(r => r.keep)]); return s; };
  const act = async (b, fn) => { W.problem = ''; b.disabled = true; try { await fn(); } catch (e) { W.problem = clearError(e); } await refreshList(); };
  const line = (c, key, ...buttons) => { const r = el('div', 'queued'); r.append(jobRow(c, true), ...buttons); r.keep = JSON.stringify([c.id, c.title, key]); return r; };
  const small = (pic, words, c, fn) => { const b = iconButton(pic, `${words}: ${c.title}`); delete b.dataset.act; b.dataset.k = pic + c.id; b.onclick = () => act(b, fn); return b; };
  const stop = c => small('close', 'Stop', c, () => remai.stop(c.id));
  if (running.length) out.push(part('Now', running.map(c => line(c, [c.job, Math.floor(Date.now() / 1000)], stop(c)))));
  if (waiting.length) out.push(part(`Waiting, ${plural(waiting.length, 'job')}`, waiting.map((c, i) => {
    const up = small('up', 'Do this earlier', c, () => remai.moveJob(c.id, waiting[i - 1].id)), down = small('down', 'Do this later', c, () => remai.moveJob(c.id, waiting[i + 2]?.id)), first = small('first', 'Do this first', c, () => remai.moveJob(c.id, waiting[0].id));
    up.disabled = !i; down.disabled = i === waiting.length - 1; first.disabled = !i; return line(c, [i, waiting.length, Q.paused], first, up, down, stop(c));
  })));
  if (!running.length && !waiting.length) out.push(Object.assign(emptyState('tray', 'Nothing is waiting', S.loaded ? 'Jobs from Claude stand here in line, and you can change their order.' : 'Reading your work'), { keep: 'none' + S.loaded }));
  if (broken.length) out.push(part('Did not work', broken.map(c => { const b = pageButton('Try again', 'retry', () => act(b, () => remai.retryJob(c.id))); b.dataset.k = 'again' + c.id; b.setAttribute('aria-label', `Try again: ${c.title}`); return line(c, c.job.state, b); })));
  out.push(timesPart(part), tellPart());
  return out;
}

/* ---------- Work at set times ---------- */
const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WEEK = [1, 2, 3, 4, 5, 6, 0];
const TIMED = { review: ['Review what is new', 'Looks for mistakes in what was committed since the last time.'], ask: ['Answer a question', 'Searches the project and answers with files and lines.'], goal: ['Work on a goal', 'Changes files until the goal is reached. You see every change and can undo it.'] };
const daysOf = d => (d.length === 7 ? 'Every day' : WEEK.slice(0, 5).every(x => d.includes(x)) && d.length === 5 ? 'Monday to Friday' : WEEK.filter(x => d.includes(x)).map(x => DAYNAMES[x]).join(', '));
function timesPart(part) {
  const rows = Q.times.map(t => {
    if (Q.form === t.id) return timeForm(t);
    const row = el('div', 'entry'), info = el('div'), l = t.last, project = W.projects.find(p => p.id === t.project), job = l?.job && S.list.find(c => c.id === l.job), buttons = el('span', 'end');
    info.append(el('b', '', t.title), el('small', '', `${daysOf(t.days)} at ${t.at} · ${project?.name || 'a project that was removed'} · ${TIMED[t.what][0]}${t.wake ? ' · wakes the PC' : ''}`));
    if (l) { const s = el('small', l.error ? 'bad' : '', l.error ? `Did not start ${when(l.at)}: ${l.error}` : l.nothing ? `Nothing was new ${when(l.at)}` : `Last ${when(l.at)}`); if (job) { const b = el('button', 'linked', `${STATEWORD[job.job.state]}, look at it`); b.onclick = () => open(job.id); s.append(': ', b); } info.append(s); }
    const now = el('button', 'chip', 'Do it now'), edit = iconButton('edit', `Change ${t.title}`), off = iconButton('trash', `Remove ${t.title}`); delete edit.dataset.act; delete off.dataset.act;
    now.onclick = async () => { working(now, 'Starting'); try { await remai.runTime(t.id); } catch { /* the row says why */ } await refreshList(); W.drawn = null; drawPage(); };
    edit.onclick = () => { Q.form = t.id; drawPage(); }; off.onclick = async () => { if (!off.dataset.sure) { off.dataset.sure = 1; off.className = 'chip bad'; off.replaceChildren('Remove?'); return; } try { await remai.removeTime(t.id); } catch (e) { info.append(el('small', 'bad', clearError(e))); return; } await refreshList(); };
    buttons.append(now, edit, off); row.append(info, buttons); row.keep = JSON.stringify([t, project?.name, job?.job.state, l && when(l.at)]); return row;
  });
  if (Q.form === 'new') rows.push(timeForm(null));
  else { const add = pageButton('Add', 'plus', () => { Q.form = 'new'; drawPage(); }); add.keep = 'add'; if (W.projects.length) rows.push(add); }
  const s = part('At set times', rows); s.classList.add('times'); s.firstChild.after(el('p', 'quiet', Q.times.length ? 'It runs without the app open, as long as you are signed in to Windows. Claude hears about it the next time it works in that project.' : 'Work for the night, such as a review of the day. It is ready for you and Claude in the morning.')); return s;
}
function timeForm(t) {
  const f = el('form', 'details entry'), o = { what: 'review', project: W.projects[0]?.id, at: '03:00', days: [0, 1, 2, 3, 4, 5, 6], task: '', title: '', ...t }, named = (text, n, small) => { const l = el('label'); l.append(el('span', '', text), ...(small ? [el('small', '', small)] : []), n); return l; };
  const field = (tag, value, more = {}) => { const n = Object.assign(el(tag), more); n.value = value; return n; }, options = (n, list, value) => { for (const [v, text] of list) { const x = el('option', '', text); x.value = v; n.append(x); } n.value = value; return n; };
  const what = options(el('select'), Object.entries(TIMED).map(([k, [name]]) => [k, name]), o.what), project = options(el('select'), W.projects.map(p => [p.id, p.name]), o.project), task = field('textarea', o.task, { rows: 3 }), title = field('input', o.title, { maxLength: 60, placeholder: 'Nightly review' }), at = field('input', o.at, { type: 'time', required: true }), check = el('select'), about = el('small'), wrong = el('p', 'bad'), wake = el('input'), wakes = el('label', 'tick'), days = el('div', 'places');
  const text = named('', task), checks = named('The check that says it is reached', check), chosen = new Set(o.days);
  for (const d of WEEK) { const b = el('button', 'chip', DAYNAMES[d]); b.type = 'button'; b.setAttribute('aria-pressed', chosen.has(d)); b.onclick = () => { chosen[chosen.has(d) ? 'delete' : 'add'](d); b.setAttribute('aria-pressed', chosen.has(d)); }; days.append(b); }
  const fit = () => { about.textContent = TIMED[what.value][1]; text.firstChild.textContent = { review: 'Look at this especially (may be empty)', ask: 'The question', goal: 'What has to be reached' }[what.value]; checks.hidden = what.value !== 'goal'; const yes = (W.projects.find(p => p.id === project.value)?.checks || []).filter(c => c.state === 'yes').map(c => c.command), had = check.value || o.check || ''; check.replaceChildren(); options(check, [['', yes.length ? 'None' : 'None. Allow one under Settings of the project'], ...yes.map(c => [c, c])], yes.includes(had) ? had : ''); };
  what.onchange = project.onchange = fit; fit(); wake.type = 'checkbox'; wake.checked = !!o.wake; wakes.append(wake, 'Wake the PC for it when it sleeps');
  const row = el('div', 'answers'), save = el('button', 'btn primary', 'Save'), no = el('button', 'chip', 'Cancel'); no.type = 'button'; no.onclick = () => { Q.form = null; drawPage(); }; row.append(save, no);
  const two = el('div', 'pairs'); two.append(named('What', what), named('Project', project)); const also = el('div', 'pairs'); also.append(named('Name', title), named('Time', at)); f.append(two, about, text, checks, also, days, wakes, wrong, row);
  f.onsubmit = async e => { e.preventDefault(); save.disabled = true; wrong.textContent = ''; try { await remai.saveTime({ id: t?.id, what: what.value, project: project.value, task: task.value, title: title.value, at: at.value, check: check.value, days: [...chosen], wake: wake.checked }); Q.form = null; await refreshList(); } catch (err) { wrong.textContent = clearError(err); save.disabled = false; } };
  f.keep = 'form' + (t?.id || 'new'); return f;
}

/* ---------- Windows messages ---------- */
function tellPart() {
  const s = el('section', 'settings tell'), on = S.defaults.tell || {}; s.append(...[['asks', 'A job or chat waits for you', 'It has a question, or needs your yes.'], ['failed', 'Something did not work', 'A job that failed.'], ['done', 'Something long is done', 'Jobs of more than two minutes, together when the line is empty, and slow answers in your chats.']].map(([k, name, small]) => {
    const r = el('div', 'may'), words = el('div'), b = el('button', 'switch'); words.append(el('b', '', name), el('small', '', small)); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on[k] !== false); b.setAttribute('aria-label', name); b.dataset.k = 'tell' + k;
    b.onclick = async () => { S.defaults.tell = { ...S.defaults.tell, [k]: on[k] === false }; await remai.settings({ tell: S.defaults.tell }); drawPage(); }; r.append(words, b); return r;
  })); const box = el('section', 'now'); box.append(el('h3', '', 'Messages from Windows'), el('p', 'quiet', 'While RemAI is open, but not in front.'), s); box.keep = 'tell' + JSON.stringify(on); return box;
}
