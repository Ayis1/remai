// The queue: what runs on the graphics card, what waits for it and in which
// order, and what did not work. Jobs of every Claude session stand in one line.
const Q = { paused: false, order: [] };
const loadQueue = async () => { Object.assign(Q, await remai.queue().catch(() => ({}))); $('paused').hidden = !Q.paused; };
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
  out.push(...(typeof timesPart === 'function' ? timesPart() : []));
  return out;
}
