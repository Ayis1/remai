// The queue: what runs on the graphics card, what waits for it and in which
// order, and what did not work. Jobs of every Claude session stand in one line.
const Q = { paused: false, order: [], times: [] };
const loadQueue = async () => { const [q, times] = await Promise.all([remai.queue().catch(() => ({})), remai.times().catch(() => [])]); Object.assign(Q, q, { times }); $('paused').hidden = !Q.paused; };
$('queue').onclick = () => go('queue');

const pauseButton = cls => { const b = button(Q.paused ? 'Go on' : 'Pause', async () => { await remai.pauseQueue(!Q.paused); await refreshList(); }, { pic: Q.paused ? 'play' : 'pause', cls: cls }); b.dataset.k = 'pause'; return b; };
// Shown wherever jobs stand, because a line that does not move looks like a fault.
const pausedNote = () => { const n = askNote('Jobs are paused', 'What was running stops after its next step, and nothing new begins. Your own chats go on.', pauseButton('btn primary')); n.classList.add('standing'); n.keep = 'paused'; return n; };

function queuePage() {
  const jobs = S.list.filter(c => c.job), place = c => { const at = Q.order.indexOf(c.id); return at < 0 ? 1e9 : at; };
  const running = jobs.filter(c => c.job.state === 'running'), waiting = jobs.filter(c => c.job.state === 'waiting').sort((a, b) => place(a) - place(b) || a.job.startedAt - b.job.startedAt);
  const broken = jobs.filter(c => /failed|stopped|lost/.test(c.job.state) && !c.job.retried && Date.now() - c.updatedAt < 3 * 864e5).slice(0, 20), out = [];
  const head = el('header'), row = el('div', 'headline'); row.append(el('h2', '', 'Queue'), answers(...(Q.paused ? [] : [pauseButton('chip')]), button('Settings', openQueueSettings, { pic: 'sliders' }))); head.append(row, el('p', 'quiet', 'One job uses the graphics card at a time. Your own chats go before all of them.')); if (W.problem) head.append(el('p', 'bad', W.problem));
  head.keep = 'head' + Q.paused + W.problem; out.push(head); if (Q.paused) out.push(pausedNote());
  const part = (name, rows) => { const s = el('section', 'now'); s.append(el('h3', '', name), ...rows); s.keep = JSON.stringify([name, rows.map(r => r.keep)]); return s; };
  const act = async (b, fn) => { W.problem = ''; b.disabled = true; try { await fn(); } catch (e) { W.problem = clearError(e); } await refreshList(); };
  const line = (c, key, ...buttons) => { const r = el('div', 'queued'); r.append(jobRow(c, true), ...buttons); r.keep = JSON.stringify([c.id, c.title, key]); return r; };
  const small = (pic, words, c, fn) => { const b = iconButton(pic, `${words}: ${c.title}`, () => act(b, fn)); b.dataset.k = pic + c.id; return b; };
  const stop = c => small('close', 'Stop', c, () => remai.stop(c.id));
  if (running.length) out.push(part('Now', running.map(c => line(c, [c.job, Math.floor(Date.now() / 1000)], stop(c)))));
  if (waiting.length) out.push(part(`Waiting, ${plural(waiting.length, 'job')}`, waiting.map((c, i) => {
    const up = small('up', 'Do this earlier', c, () => remai.moveJob(c.id, waiting[i - 1].id)), down = small('down', 'Do this later', c, () => remai.moveJob(c.id, waiting[i + 2]?.id)), first = small('first', 'Do this first', c, () => remai.moveJob(c.id, waiting[0].id));
    up.disabled = !i; down.disabled = i === waiting.length - 1; first.disabled = !i; return line(c, [i, waiting.length, Q.paused], first, up, down, stop(c));
  })));
  if (!running.length && !waiting.length) out.push(Object.assign(emptyState('tray', 'Nothing is waiting', S.loaded ? 'Jobs from Claude and work you start in a project, one after another. You can change their order.' : 'Reading your work'), { keep: 'none' + S.loaded }));
  if (broken.length) out.push(part('Did not work', broken.map(c => { const b = button('Try again', () => act(b, () => remai.retryJob(c.id)), { pic: 'retry' }); b.dataset.k = 'again' + c.id; b.setAttribute('aria-label', `Try again: ${c.title}`); return line(c, c.job.state, b); })));
  if (Q.times.length) out.push(timesPart(part));
  return out;
}

/* ---------- Work at set times ---------- */
const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WEEK = [1, 2, 3, 4, 5, 6, 0];
const TIMED = { goal: ['Change something'], ask: ['Answer a question'], review: ['Review what is new'], claude: ['Get work from Claude'] };
// More than once a day, in minutes. See lib/times.js.
const OFTEN = [[0, 'Once a day'], [480, 'Every 8 hours'], [240, 'Every 4 hours'], [120, 'Every 2 hours'], [60, 'Every hour'], [30, 'Every 30 minutes']];
const timesOf = t => (t.every ? `${daysOf(t.days)}, ${OFTEN.find(([n]) => n === +t.every)[1].toLowerCase()} from ${t.at || '…'} to midnight` : `${daysOf(t.days)} at ${t.at || '…'}`);
const daysOf = d => (d.length === 7 ? 'Every day' : WEEK.slice(0, 5).every(x => d.includes(x)) && d.length === 5 ? 'Monday to Friday' : WEEK.filter(x => d.includes(x)).map(x => DAYNAMES[x]).join(', '));
// own: on the page of its project, which need not be named then.
function timeRow(t, own) {
  const l = t.last, project = W.projects.find(p => p.id === t.project), job = l?.job && S.list.find(c => c.id === l.job), end = el('span', 'end'); let last;
  if (l) { last = el('small', l.error ? 'bad' : '', l.error ? `Did not start ${when(l.at)}: ${l.error}` : l.nothing ? t.what === 'claude' ? `Claude had nothing ${when(l.at)}${l.why ? `: ${l.why}` : ''}` : `Nothing was new ${when(l.at)}` : `Last ${when(l.at)}`); if (job) last.append(': ', link(`${STATEWORD[job.job.state]}, look at it`, () => open(job.id))); }
  const now = button('Do it now', async () => { working(now, 'Starting'); try { await remai.runTime(t.id); } catch { /* the row says why */ } await refreshList(); W.drawn = null; drawPage(); });
  const row = entry(t.title, [[t.off && 'Off', timesOf(t), !own && (project?.name || 'a project that was removed'), TIMED[t.what][0], t.wake && 'wakes the PC'].filter(Boolean).join(' · '), last], end);
  const on = toggle(!t.off, `Run ${t.title} at its times`, async want => { try { await remai.turnTime(t.id, want); } catch (e) { on.setAttribute('aria-checked', !want); row.firstChild.append(el('small', 'bad', clearError(e))); return; } await refreshList(); W.drawn = null; drawPage(); });
  row.classList.toggle('off', !!t.off); end.append(on, now, iconButton('edit', `Change ${t.title}`, () => openGive(null, t)), removeButton(`Remove ${t.title}`, async () => { try { await remai.removeTime(t.id); } catch (e) { row.firstChild.append(el('small', 'bad', clearError(e))); return; } await refreshList(); }));
  row.keep = JSON.stringify([t, project?.name, job?.job.state, l && when(l.at)]); return row;
}
// Set up with Start or schedule work in a project. Here is what every project has, once there is any.
function timesPart(part) {
  const s = part('At set times', Q.times.map(t => timeRow(t))); s.classList.add('times'); s.firstChild.after(el('p', 'quiet', 'It runs without the app open, as long as you are signed in to Windows. Claude is told the next time you write to it in that project.')); return s;
}
/* ---------- Its settings: the messages of Windows ---------- */
const TELLS = [['asks', 'A job or chat waits for you', 'It has a question, or needs your yes.'], ['failed', 'Something did not work', 'A job that failed.'], ['done', 'Something long is done', 'Jobs of more than two minutes, together when the line is empty, and slow answers in your chats.']];
function openQueueSettings() {
  const body = el('div', 'scroll'), rows = el('div', 'settings'), on = S.defaults.tell || {};
  rows.append(...TELLS.map(([k, name, small]) => settingRow(name, small, toggle(on[k] !== false, name, now => { S.defaults.tell = { ...S.defaults.tell, [k]: now }; remai.settings({ tell: S.defaults.tell }); }))));
  body.append(el('h3', '', 'Messages from Windows'), el('p', 'quiet', 'While RemAI is open, but not in front.'), rows); openWindow($('queue-settings'), 'Settings', 'Queue', body);
}
