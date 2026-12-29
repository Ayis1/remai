// The panel on the right: what the model and the PC are doing.
// Reads S, el, icon and $ from app.js and never changes a chat.
const P = {
  views: {},           // where the stats are open, and on which page: a chat, a job or a thread each has its own
  get open() { return !!this.views[viewKey()]?.open; }, get tab() { return this.views[viewKey()]?.tab || 'stats'; },
  replyId: null,       // the reply being looked at
  trace: null,
  machine: null, details: null, totals: {}, pace: {},
  loading: null,       // { model, since } while a model loads
  drawnTokens: 0
};

const fmt = {
  n: v => (v == null ? '–' : Math.round(v).toLocaleString('en-US')),
  s: ms => (ms == null ? '–' : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} m ${Math.round(ms % 60000 / 1000)} s`),
  speed: v => (v == null ? '–' : v >= 10 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1)),
  gb: b => (b == null ? '–' : (b / 1024 ** 3).toFixed(1)),
  pct: v => (v == null ? '–' : `${v >= 0.9995 ? 100 : (v * 100).toFixed(v < 0.1 ? 1 : 0)}%`)
};
const isLive = () => P.trace && live?.message.id === P.trace.id;

async function inspect(message) {
  P.replyId = message?.id || null;
  if (P.trace?.id !== P.replyId) P.trace = null;
  if (message?.id) {
    const id = message.id;
    const t = await remai.trace(id);
    if (P.replyId !== id) return;
    P.trace = t;
  }
  markInspected();
  drawPanel(true);
  if (modelShown() !== P.detailsOf) loadDetails();
}
// The model behind the reply being looked at. What is picked for the next message says nothing about it.
const modelShown = () => P.trace?.model || S.chat?.messages.find(m => m.id && m.id === P.replyId)?.model || S.chat && S.list.find(c => c.id === S.id)?.job?.model || null;
// Stats belong to a chat, a job or a thread. Other pages have none.
const panelOf = () => (S.chat ? 'chat' : S.place && S.thread ? 'thread' : '');
const viewKey = () => (S.chat ? S.id : S.place && S.thread ? `${S.place}/${S.thread}` : '');
function keepView(change) {
  const key = viewKey(); if (!key) return;
  const { [key]: was, ...rest } = P.views; P.views = Object.fromEntries([...Object.entries(rest).slice(-300), [key, { ...was, ...change }]]);
  remai.settings({ views: P.views });
}
function fitPanel() {
  const on = P.open && !!panelOf();
  document.body.classList.toggle('no-panel', !on);
  $('peek').hidden = !panelOf();
  $('peek').setAttribute('aria-pressed', on);
  $('tabs').hidden = panelOf() === 'thread'; // tokens and requests belong to one reply
  if (P.watching !== on) remai.watch(P.watching = on);
}
function markInspected() {
  for (const n of document.querySelectorAll('.reply')) n.classList.toggle('seen', P.open && !!P.replyId && n.message?.id === P.replyId);
}

function showPanel(on) {
  keepView({ open: on });
  fitPanel();
  markInspected();
  if (on) { loadDetails(); drawPanel(true); }
}

// The speeds in the lists of models are drawn again when they changed.
async function loadPace() {
  const { all, pace } = await remai.totals(), was = JSON.stringify(P.pace); P.totals = all; P.pace = pace;
  if (was !== JSON.stringify(pace)) { if (!$('models').hidden) drawModels(); if (shop.open) drawShop(); }
}
async function loadDetails() {
  await loadPace();
  const name = P.detailsOf = modelShown();
  const d = name ? await remai.details(name).catch(() => null) : null;
  if (P.detailsOf !== name) return; // another reply is looked at by now
  P.details = d;
  if (P.tab === 'stats') drawPanel();
}

/* ---------- Building blocks ---------- */
function section(title, ...children) {
  const s = el('section');
  s.append(el('h3', '', title), ...children.filter(Boolean));
  return s;
}
function rows(list) {
  const dl = el('dl');
  for (const [name, value, hint] of list) {
    if (value == null) continue;
    const dt = el('dt', '', name);
    if (hint) dt.title = hint;
    dl.append(dt, el('dd', '', value));
  }
  return dl;
}
function meter(name, value, max, text) {
  const m = el('div', 'meter');
  const bar = el('div', 'track');
  const fill = el('i');
  fill.style.width = max ? `${Math.min(100, (value / max) * 100)}%` : '0';
  bar.append(fill);
  m.append(el('span', '', name), el('span', 'val', text), bar);
  return m;
}

/* ---------- Stats ---------- */
function speedChart(points, average) {
  const W = 300, H = 64;
  const box = el('div', 'spark');
  if (points.length < 2) { box.append(el('p', 'quiet', 'The speed curve appears after about two seconds of writing.')); return box; }
  const top = Math.max(...points.map(p => p[1])) * 1.1 || 1;
  const end = points.at(-1)[0], start = points[0][0];
  const x = t => ((t - start) / (end - start)) * W, y = v => H - (v / top) * H;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('');
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Tokens per second over the reply">
    <path class="area" d="${path}L${W} ${H}L0 ${H}Z"/><path class="line" d="${path}"/><line class="cross" y1="0" y2="${H}" hidden/></svg>`;
  const tip = el('div', 'tip'); tip.hidden = true;
  const cross = box.querySelector('.cross');
  box.onmousemove = e => {
    const r = box.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (points.length - 1));
    const p = points[Math.max(0, Math.min(points.length - 1, i))];
    tip.hidden = false; cross.removeAttribute('hidden');
    cross.setAttribute('x1', x(p[0])); cross.setAttribute('x2', x(p[0]));
    tip.textContent = `${p[1]} tokens/s at ${fmt.s(p[0])}`;
    tip.style.left = Math.min(r.width - 150, Math.max(0, e.clientX - r.left - 70)) + 'px';
  };
  box.onmouseleave = () => { tip.hidden = true; cross.setAttribute('hidden', ''); };
  box.append(tip);
  return box;
}

function timeline(m) {
  const wait = Math.max(0, (m.firstMs || 0) - (m.loadMs || 0) - (m.promptMs || 0));
  const parts = m.loadMs == null
    ? [['Loading and reading', m.firstMs, 'read'], ['Thinking', m.thinkMs, 'think'], ['Using tools', m.toolMs, 'use'], ['Answering', m.answerMs, 'answer']]
    : [['Loading the model', m.loadMs, 'load'], ['Reading your message', m.promptMs + wait, 'read'], ['Thinking', m.thinkMs, 'think'], ['Using tools', m.toolMs, 'use'], ['Answering', m.answerMs, 'answer']];
  const box = el('div');
  const bar = el('div', 'phases');
  const key = el('ul', 'key');
  for (const [name, time, cls] of parts) {
    if (!time) continue;
    const seg = el('i', cls);
    seg.style.flexGrow = time; seg.title = `${name}: ${fmt.s(time)}`;
    bar.append(seg);
    const li = el('li'); li.append(el('i', cls), el('span', '', name), el('b', '', fmt.s(time)));
    key.append(li);
  }
  box.append(bar, key);
  return box;
}

function drawStats() {
  const body = $('panel-body');
  const out = [];
  const msg = S.chat?.messages.find(m => m.id && m.id === P.replyId);
  const now = isLive() ? Date.now() - P.trace.startedAt : undefined;
  const m = P.trace ? measure(P.trace, now) : null;

  const model = modelShown(), job = S.list.find(c => c.id === S.id)?.job;
  if (model) out.push(section(model, el('p', 'quiet', isLive() ? 'Is writing this reply now.' : job && active(job) ? msg ? 'Is working on this job.' : 'Will do this job. It is waiting for its turn.' : 'Wrote this reply.')));
  if (P.loading && P.loading.model === model) out.push(section('Loading', el('p', 'quiet', `${P.loading.model} is moving into memory: ${fmt.s(Date.now() - P.loading.since)}`)));

  if (m) {
    const current = isLive() ? (m.speeds.at(-1)?.[1] ?? m.perSecond) : m.perSecond;
    const big = el('div', 'big');
    for (const [value, unit] of [[fmt.speed(current), 'tokens per second'], [fmt.n(current && current * 60), 'tokens per minute']]) {
      const d = el('div'); d.append(el('strong', '', value), el('span', '', unit)); big.append(d);
    }
    out.push(section(isLive() ? 'Speed right now' : 'Speed of this reply', big, speedChart(m.speeds),
      rows([['Average', `${fmt.speed(m.perSecond)} tokens/s`], ['Fastest second', m.peak == null ? null : `${fmt.speed(m.peak)} tokens/s`]])));
    out.push(section('Where the time went', timeline(m), rows([
      ['Until the first token', fmt.s(m.firstMs)], ['Total', fmt.s(m.totalMs)]])));
    out.push(section('Tokens', rows([
      ['Read by the model', m.promptTokens == null ? 'known when it finishes' : fmt.n(m.promptTokens), 'The whole chat so far is read again with every message'],
      ['Reused from last time', m.cached ? fmt.n(m.cached) : null, 'Already in memory, so it cost no time'],
      ['Reading speed', m.promptMs && m.promptTokens ? `${fmt.n((m.promptTokens - (m.cached || 0)) / (m.promptMs / 1000))} tokens/s` : null],
      ['Written', fmt.n(m.tokens)],
      ['Thinking', fmt.n(m.thinking)], ['Answer', fmt.n(m.answer)],
      ['Asking for tools', m.asking ? fmt.n(m.asking) : null, 'What the model wrote to call a tool. The Tokens tab shows it.'],
      ['Rounds', m.rounds > 1 ? fmt.n(m.rounds) : null, 'The model runs again after each tool, and reads everything again'],
      ['Hidden control tokens', fmt.n(m.control), 'Markers such as the end of thinking. The Tokens tab shows them.'],
      ['Average certainty', m.sure == null ? null : fmt.pct(m.sure), 'The average chance the model gave to the token it picked']])));
    const net = NET.replies.find(r => r.reply === P.replyId);
    if (net) out.push(section('Network', netRows(netTotals(net.list))));
    const room = P.trace.request?.options?.num_ctx || P.details?.context; // a job can have more room than a chat
    if (room) {
      const used = m.context ?? (m.promptTokens || 0) + m.tokens;
      out.push(section('Chat memory', meter('Context used', used, room, `${fmt.n(used)} of ${fmt.n(room)}`)));
    }
  } else {
    out.push(section('This reply', el('p', 'quiet', msg ? 'There are no stats for this reply.' : 'Its numbers show up live when the model starts.')));
  }

  const g = pcPart();
  if (g) out.push(g);

  const d = P.detailsOf === model && P.details;
  if (d) {
    const info = S.models.find(x => x.name === model);
    const left = info?.expires ? new Date(info.expires) - Date.now() : 0;
    out.push(section('About this model', rows([
      ['Name', model],
      ['Parameters', d.parameters ? `${(d.parameters / 1e9).toFixed(2)} billion` : d.size],
      ['Compression', d.quant, 'How far the weights were rounded to save memory'],
      ['Family', d.family], ['Layers', d.layers && fmt.n(d.layers)], ['Vector width', d.width && fmt.n(d.width)],
      ['Longest context', d.maxContext && `${fmt.n(d.maxContext)} tokens`],
      ...d.sampling.split('\n').filter(Boolean).map(l => l.trim().split(/\s+/)).map(([k, ...v]) => [k.replace(/_/g, ' '), v.join(' ')]),
      ['In memory', left > 0 ? `for ${fmt.s(left)} more` : info?.loaded ? 'yes' : 'no']])));
  }

  const chatReplies = S.chat?.messages.filter(x => x.stats) || [];
  if (chatReplies.length) {
    const sum = k => chatReplies.reduce((n, x) => n + (x.stats[k] || 0), 0);
    out.push(section(job ? 'This job' : 'This chat', rows([['Replies', fmt.n(chatReplies.length)], ['Tokens written', fmt.n(sum('tokens'))],
      ['Of which thinking', fmt.n(sum('thinking'))], ['Time writing', fmt.s(sum('writeMs'))]])));
  }
  // Redrawing under the pointer would close the chart's readout.
  const spark = body.querySelector('.spark:hover');
  if (spark && !isLive()) return;
  const y = body.scrollTop;
  body.replaceChildren(...out);
  body.scrollTop = y;
}

function pcPart() {
  const g = P.machine;
  return g && section('This PC',
    g.gpuLoad == null ? null : meter('Graphics card', g.gpuLoad, 100, `${g.gpuLoad}%`),
    g.vramUsed == null ? null : meter('Graphics memory', g.vramUsed, g.vramTotal, `${(g.vramUsed / 1024).toFixed(1)} of ${(g.vramTotal / 1024).toFixed(1)} GB`),
    g.gpuPower == null ? null : meter('Power', g.gpuPower, g.gpuPowerMax, `${Math.round(g.gpuPower)} of ${Math.round(g.gpuPowerMax)} W`),
    g.cpuLoad == null ? null : meter('Processor', g.cpuLoad, 100, `${Math.round(g.cpuLoad)}%`),
    meter('Memory', g.ramUsed, g.ramTotal, `${fmt.gb(g.ramUsed)} of ${fmt.gb(g.ramTotal)} GB`),
    rows([['Card temperature', g.gpuTemp == null ? null : `${g.gpuTemp} °C`], ['Card clock', g.gpuClock == null ? null : `${fmt.n(g.gpuClock)} MHz`]]),
    el('p', 'quiet', 'Counts everything on the PC, such as Unreal, not only the model.'));
}

// A thread: what works on it now, and what its jobs took together.
function drawThreadStats() {
  const jobs = S.list.filter(c => c.job?.project === S.place && c.job.thread === S.thread), sum = (list, k) => list.reduce((n, c) => n + (c.job[k] || 0), 0);
  const out = jobs.filter(c => c.job.state === 'running').map(c => section('Working now', rows([['Job', c.title], ['Model', c.job.model], ['For', fmt.s(Math.max(0, Date.now() - c.job.startedAt))]])));
  const waiting = jobs.filter(c => c.job.state === 'waiting').length, table = el('table'), body = el('tbody'), top = el('tr');
  out.push(section('This thread', rows([['Jobs', fmt.n(jobs.length)], ['Waiting for their turn', waiting ? fmt.n(waiting) : null], ['Tokens read', fmt.n(sum(jobs, 'read'))], ['Tokens written', fmt.n(sum(jobs, 'wrote'))], ['Time the model worked', fmt.s(sum(jobs, 'ms'))]])));
  top.append(...['Model', 'Jobs', 'Written', 'Time'].map(t => el('th', '', t))); const head = el('thead'); head.append(top); table.append(head, body);
  for (const name of new Set(jobs.map(c => c.job.model).filter(Boolean))) {
    const its = jobs.filter(c => c.job.model === name), tr = el('tr');
    tr.append(...[name, fmt.n(its.length), fmt.n(sum(its, 'wrote')), fmt.s(sum(its, 'ms'))].map(v => el('td', '', v))); body.append(tr);
  }
  if (body.children.length) out.push(section('Models in this thread', table));
  const pc = pcPart(); if (pc) out.push(pc);
  const box = $('panel-body'), y = box.scrollTop;
  box.replaceChildren(...out); box.scrollTop = y;
}

/* ---------- Tokens ---------- */
const PHASE = { t: 'Thinking', a: 'Answer', u: 'Asking for a tool', c: 'Control' };

function tokenSpan(t, i) {
  const [text, phase, , p] = t;
  const s = el('span', 'tok ' + phase);
  s.dataset.i = i;
  s.textContent = phase === 'c' ? (text.trim() || '¶') : text;
  if (p != null) s.style.setProperty('--doubt', (1 - p).toFixed(3));
  return s;
}

// Jobs leave the odds out unless the user wants to see them.
function oddsSwitch() {
  const b = pressed('', false), show = on => { b.textContent = on ? 'Recorded from the next job on. Stop that' : 'Record it from the next job on'; b.setAttribute('aria-pressed', !!on); b.onclick = async () => { await remai.settings({ jobOdds: !on }); show(!on); }; };
  remai.settings({}).then(s => show(s.jobOdds)); return b;
}

function drawTokens(reset) {
  const body = $('panel-body');
  let flow = body.querySelector('.flow');
  if (!P.trace?.tokens.length) {
    body.replaceChildren(el('p', 'quiet', P.trace ? 'Waiting for the first token.' : 'Send a message to see every token the model writes.'));
    return;
  }
  if (reset || !flow) {
    P.drawnTokens = 0; P.lastPhase = null;
    flow = el('div', 'flow');
    const detail = el('div', 'odds');
    detail.append(el('p', 'quiet', 'Point at a token to see how sure the model was, and what else it considered.'));
    const bare = P.trace.request && !P.trace.request.logprobs, few = !bare && P.trace.request && !P.trace.request.top_logprobs;
    body.replaceChildren(el('p', 'quiet', bare ? 'Every piece in the order it was written. How sure the model was is not recorded for work from Claude, because that takes time and space.' : `Every token in the order it was written. The stronger the colour, the less sure the model was.${few ? ' What else it considered is only recorded while this page is open, because it makes the model slower.' : ''}`), ...(bare ? [oddsSwitch()] : []), flow, ...(bare ? [] : [detail]));
  }
  const atEnd = flow.scrollHeight - flow.scrollTop - flow.clientHeight < 40;
  const frag = document.createDocumentFragment();
  for (; P.drawnTokens < P.trace.tokens.length; P.drawnTokens++) {
    const i = P.drawnTokens, t = P.trace.tokens[i];
    if (t[1] !== 'c' && t[1] !== P.lastPhase) frag.append(el('h3', '', PHASE[P.lastPhase = t[1]]));
    frag.append(tokenSpan(t, i));
  }
  flow.append(frag);
  if (atEnd && isLive()) flow.scrollTop = flow.scrollHeight;
}

function showOdds(i) {
  const t = P.trace?.tokens[i];
  const box = $('panel-body').querySelector('.odds');
  if (!t || !box) return;
  const [text, phase, ms, p, alts] = t;
  const show = s => (s ? JSON.stringify(s).slice(1, -1).replace(/ /g, '␣') : '(control)');
  const list = el('ol');
  const options = alts.some(a => a[0] === text) || p == null ? alts : [[text, p], ...alts];
  for (const [alt, q] of options) {
    const li = el('li', alt === text ? 'picked' : '');
    const bar = el('i'); bar.style.width = `${q * 100}%`;
    li.append(el('code', '', show(alt)), el('span', 'track'), el('b', '', q < 0.001 ? '<0.1%' : fmt.pct(q)));
    li.children[1].append(bar);
    list.append(li);
  }
  box.replaceChildren(el('p', '', `Token ${fmt.n(i + 1)} · ${PHASE[phase].toLowerCase()} · ${fmt.s(ms)}${p == null ? '' : ` · ${fmt.pct(p)} sure`}`), list);
}
$('panel-body').addEventListener('mouseover', e => { const s = e.target.closest('.tok'); if (s) showOdds(+s.dataset.i); });

/* ---------- Raw ---------- */
function drawRaw() {
  const block = (title, about, data) => {
    const text = JSON.stringify(data, null, 2);
    const copy = link('Copy', () => copied(copy, text));
    const s = section(title, el('p', 'quiet', about), el('pre', '', text));
    s.firstChild.append(copy);
    return s;
  };
  if (!P.trace?.request) { $('panel-body').replaceChildren(el('p', 'quiet', 'Send a message to see the exact request.')); return; }
  $('panel-body').replaceChildren(
    block('Sent to the model', 'The exact last request, with the whole chat so far. RemAI adds the system message and the tools only when tools are on.', P.trace.request),
    P.trace.final ? block('Reported back', 'The last message from Ollama. Durations are in nanoseconds.', P.trace.final)
      : el('p', 'quiet', isLive() ? 'The closing report arrives when the reply is done.' : 'The reply ended without a closing report.'));
}

function drawPanel(reset) {
  fitPanel();
  if (!P.open || !panelOf()) return;
  if (panelOf() === 'thread') { $('panel').dataset.tab = 'stats'; return drawThreadStats(); }
  for (const b of $('tabs').children) b.setAttribute('aria-selected', b.dataset.tab === P.tab);
  $('panel').dataset.tab = P.tab;
  if (P.tab === 'stats') drawStats();
  else if (P.tab === 'tokens') drawTokens(reset);
  else if (P.tab === 'network') drawNetwork();
  else if (reset) drawRaw();
}
$('tabs').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  keepView({ tab: b.dataset.tab });
  $('panel-body').replaceChildren();
  drawPanel(true);
};

/* ---------- Events from the main process ---------- */
let panelQueued = false;
function panelEvent(e) {
  if (e.type === 'machine') {
    P.machine = e;
    if (P.tab === 'stats' || panelOf() === 'thread') drawPanel();
    if (P.open && Date.now() - (P.checked || 0) > 5000) { P.checked = Date.now(); refreshModels(); }
    return;
  }
  if (!P.trace || e.reply !== P.trace.id && e.reply?.id !== P.trace.id) return;
  if (e.type === 'request') { P.trace.request = e.request; P.trace.toolMs = e.toolMs; (P.trace.rounds ||= [])[e.start ? P.trace.rounds.length : 0] = e.start; drawPanel(P.tab === 'raw'); }
  if (e.type === 'delta') {
    P.trace.tokens.push(...e.tokens);
    if (!panelQueued) { panelQueued = true; setTimeout(() => { panelQueued = false; drawPanel(); }, 120); }
  }
  if (e.type === 'done') { P.trace.final = e.final; P.trace.endedMs = e.endedMs; P.trace.toolMs = e.toolMs; drawPanel(P.tab === 'raw'); }
}
