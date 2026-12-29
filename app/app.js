const $ = id => document.getElementById(id);
const S = {
  id: null,            // conversation on screen, null for a new one
  chat: null,
  list: [],
  models: [],
  model: null,
  think: true, levels: {},
  project: '',         // what the chat is about: the id of a project, true for all shared folders
  plan: false,         // look and propose first, for the next message
  held: new Map(),     // files and pictures for the next message, chat by chat
  prompts: null,       // your shortcuts, null for the ones it starts with
  place: 'work',       // the page on screen when there is no chat: 'work' or a project
  thread: null,        // the thread of that project, when only its work is shown
  peek: new Map(),     // projects folded or unfolded by hand in the sidebar, until the next one is entered
  asking: new Set(),   // conversations waiting for a yes or no
  openThought: false, openCode: false,
  defaults: {},        // the model for each kind of work
  busy: new Set(),     // conversations that are answering
  drafts: new Map(),
  pull: null
};
let live = null;       // the reply element being written to

/* ---------- Rendering replies ---------- */
marked.use({ gfm: true, breaks: true });

function markdown(target, text) {
  // Blocks that change files (lib/edits.js) are shown as the code they change, not read as headings and quotes.
  if (/^<{5,9} ?OLD/m.test(text)) { target.replaceChildren(...codeWritten(text)); return; }
  target.innerHTML = DOMPurify.sanitize(marked.parse(text).trim(), { FORBID_TAGS: ['style', 'form', 'input', 'button'], FORBID_ATTR: ['style', 'class', 'id'], ADD_ATTR: ['data-lang'] });
  for (const code of target.querySelectorAll('pre > code')) {
    const lang = code.dataset.lang || '';
    let run; if (target.classList.contains('text') && canRun(lang, code.textContent)) { run = button('Run', null, { cls: '', title: 'Runs next to the chat, without internet and closed off from your files' }); run.dataset.act = 'run-code'; run.dataset.run = ''; run.dataset.lang = lang; }
    code.parentNode.replaceWith(codeBox(lang, code.textContent, hljs.getLanguage(lang) && hljs.highlight(code.textContent, { language: lang }).value, ...(run ? [run] : [])));
  }
}
const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
marked.use({ renderer: {
  code: ({ text, lang }) => `<pre><code data-lang="${escapeHtml((lang || '').split(/\s/)[0])}">${escapeHtml(text)}</code></pre>`,
  html: ({ text }) => escapeHtml(text)   // show tags the model writes instead of swallowing them
} });

const fromClaude = () => S.chat?.from === 'claude'; // work from Claude is steered from Claude, so it is only watched here
function replyNode(m, writing) {
  const node = el('div', 'reply');
  const actions = el('div', 'actions');
  actions.append(iconButton('copy', 'Copy'), ...(fromClaude() ? [] : [iconButton('retry', 'Answer again with the chosen model')]), iconButton('look', 'Look behind this reply'), el('span'));
  const wait = waitLine('', 'div'); wait.append(el('time'));
  const ahead = el('div', 'ahead'); ahead.append(primary('Go ahead', () => { S.plan = false; send('Go ahead with the plan.'); }), el('small', '', 'Nothing was changed yet. Or write below what should be different.'));
  node.append(el('div', 'parts'), wait, el('div', 'note'), ahead, actions);
  updateReply(node, m, writing);
  return node;
}

const namesOf = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
function updateReply(node, m, writing) {
  const [parts, wait, note, ahead, actions] = node.children;
  ahead.hidden = writing || !m.plan || !m.content || m.error || m.stopped || m !== S.chat?.messages.at(-1) || !!S.chat.left;
  node.classList.toggle('live', !!writing);
  const st = m.stats;
  const list = writing ? [...partsOf(m), ...beingWritten(m)] : partsOf(m);
  drawParts(parts, list, m, writing);
  const last = list.at(-1);
  // Thinking and running tools show their own light, and a question waits for the reader.
  wait.hidden = !writing || /^(thinking|writing)$/.test(last?.kind) || last?.kind === 'tool' && /asking|running/.test(last.status);
  wait.children[1].textContent = m.waiting ? 'Waiting for a job from Claude to finish' : last?.kind === 'text' ? '' : `${S.models.find(x => x.name === m.model)?.loaded ? 'Reading' : `Loading ${m.model}`}${m.crowd ? `. It is slow, because ${namesOf(m.crowd.names)} ${m.crowd.names.length > 1 ? 'hold' : 'holds'} ${m.crowd.gb} GB of the graphics card` : ''}`;
  wait.lastChild.textContent = last?.kind === 'text' ? '' : running(m);
  note.className = 'note' + (m.error ? ' bad' : '');
  note.textContent = writing ? '' : m.error || (m.stopped ? 'Stopped.' : m.cut ? 'The reply reached its length limit.' : m.enough && m.content ? 'It reached its limit for thinking, and answered from its thoughts so far.' : !m.content ? 'The model gave no answer.' : m.left ? `${m.left} connector tools were left out, because they do not fit in its memory. Switch off a connector you do not need.` : '');
  note.hidden = !note.textContent;
  const speed = st?.perSecond ?? (m.seconds ? m.tokens / m.seconds : null);
  actions.lastChild.textContent = [m.model, speed && `${fmt.speed(speed)} tokens/s`, st?.tokens != null && `${fmt.n(st.tokens)} tokens`, st && fmt.s(st.totalMs)].filter(Boolean).join(' · ');
}

// Claude can answer in a chat like a model of this PC. It is the user's own Claude Code, see lib/claude.js.
const CLAUDE = 'Claude', asksClaude = () => S.model === CLAUDE;
// A conversation the user has in Claude Code can take the message instead of a model: 'claude:' and its number. See lib/talks.js
const atProject = () => W.projects.find(p => p.id === (S.chat ? S.chat.project : S.project)), talkId = () => (/^claude:/.test(S.model || '') ? S.model.slice(7) : ''), talkOf = id => W.projects.flatMap(p => p.talks || []).find(t => t.id === id);
const modelName = () => (talkId() ? talkOf(talkId())?.title || CLAUDE : S.model);
// The one that is picked next to the send button. How much Claude thinks is its own matter, until the user picks a level.
const CLOUD = { name: CLAUDE, thinking: true, levels: ['low', 'medium', 'high', 'xhigh', 'max'] }, thinker = () => (asksClaude() ? CLOUD : S.models.find(m => m.name === S.model));
// Where a chat stands with Claude Code: only what really happened, see lib/feed.js. Returns what it says, its tone and what that means.
function standing(c) {
  if (!c?.shared || c.job) return null; const p = W.projects.find(p => p.id === c.project), s = c.claude || {}, at = s.at ? when(s.at) : '';
  if (s.state === 'answered') return ['Claude answered', 'good', `Claude answered here, ${at}.`];
  if (p && !p.linked) return ['Claude is not connected', 'soon', 'Claude Code does not hear of this chat. Connect it on the page of the project, or choose Claude next to the send button to ask it now.'];
  if (s.to && s.state === 'waiting') { const t = talkOf(s.to); return ['Waiting for Claude', 'soon', `“${t?.title || 'The conversation'}” gets it ${!t?.open ? 'when you open it in Claude again' : t.busy ? 'when it is done with what it does now' : 'in a moment'}.`]; }
  if (s.state === 'read') return ['Claude read it', 'own', `Claude read this chat, ${at}${s.asked ? ', and has not answered yet' : ''}.`];
  if (s.state === 'told') return [s.asked ? 'Claude got your message' : 'Claude was told', 'own', `A session of Claude Code got this, ${at}${s.asked ? ', and has not answered yet' : ''}.`];
  if (s.asked) return ['Waiting for Claude', 'soon', p?.hears ? 'No session of Claude Code took it yet. One that is open in this project wakes up by itself. Otherwise the next one you start gets it first.' : 'Claude Code hears of it when it next starts in this project.'];
  return ['Shared with Claude', 'own', 'Claude Code can read this chat. Write its name in a message when you want an answer from it.'];
}
function drawStanding() {
  $('in-claude').hidden = !S.chat?.claude?.session;
  const c = S.chat, tag = $('shared'), s = c && (c.from === 'claude' ? [c.job?.mine ? 'Started by you' : 'Job from Claude', 'own', ''] : standing(S.list.find(x => x.id === c.id && x.shared === !!c.shared) || c));
  { const n = document.querySelector('#thread .sent span'), last = c?.messages.at(-1); if (n && last?.to && s) n.textContent = s[1] === 'soon' ? s[2] : `${s[2]} The answer comes into this chat by itself.`; }
  tag.hidden = !c?.shared || !s; if (!s) return; tag.className = 'tag ' + s[1]; tag.textContent = s[0]; tag.title = s[2];
}
function showChat() {
  const c = S.chat;
  document.body.classList.toggle('empty', !c && !S.place);
  drawTalk();
  $('page').hidden = !!c || !S.place; $('scroll').hidden = !c; $('dock').hidden = c ? fromClaude() : !!S.place;
  $('title').textContent = c ? c.title : '';
  drawStanding();
  document.title = c ? `${c.title} - RemAI` : 'RemAI';
  drawBegin();
  const nodes = [c && jobCard(c)].filter(Boolean);
  let asked;
  live = null;
  let previous = null;
  c?.messages.forEach((m, i) => {
    if (m.role === 'assistant') {
      if (previous && previous !== m.model) nodes.push(el('div', 'switched', `Switched to ${m.model}`));
      previous = m.model;
    }
    if (m.role === 'user') {
      const row = el('div', 'user'); const bubble = el('div');
      if (m.files?.length) { const f = el('span', 'files'); f.append(...m.files.map(x => { const n = el('small', '', (x.label || x.path).split(/[\\/]/).pop()); n.title = x.label || x.path; return n; })); bubble.append(f); }
      if (m.pictures?.length) bubble.append(shownPictures(m.pictures));
      // A job in parts asks the same for each part, so it is written out once.
      if (m.alone) { row.classList.add('claude'); if (m.content !== asked) { bubble.prepend(el('small', 'who', m.alone === true ? c.job?.mine ? 'You' : 'Claude' : m.alone === 'check' ? 'RemAI, to check a finding' : 'RemAI, to join the parts')); bubble.append(m.content); } asked = m.content; } else bubble.append(m.content);
      row.append(bubble, mineActions(m, i, row)); nodes.push(row);
    } else {
      const writing = S.busy.has(c.id) && i === c.messages.length - 1;
      const node = replyNode(m, writing);
      node.message = m;
      if (writing) live = node;
      nodes.push(node);
    }
  });
  if (c?.left) nodes.push(leftNode(c.left));
  { const last = c?.messages.at(-1), s = last?.to && standing(S.list.find(x => x.id === c.id) || c); if (s) { const n = el('div', 'leftover sent', ''); n.append(el('span', '', s[1] === 'soon' ? s[2] : `${s[2]} The answer comes into this chat by itself.`)); nodes.push(n); } }
  $('thread').replaceChildren(...nodes); $('save').hidden = !c; drawHeld();
  toBottom();
  controls();
  inspect(c?.messages.findLast(m => m.role === 'assistant'));
  loadNetwork();
}

/* ---------- Your own messages: copy, change and send again ---------- */
function mineActions(m, i, row) {
  const box = el('span', 'mine'), edit = iconButton('edit', 'Edit and send again'), copy = iconButton('copy', 'Copy', () => copied(copy, m.content));
  edit.onclick = () => editMessage(m, i, row);
  if (m.versions) {
    const go = to => async () => { const c = await remai.version({ id: S.id, index: i, to }); if (c) { S.chat = c; showChat(); } };
    const back = iconButton('before', 'Earlier version'), next = iconButton('after', 'Later version');
    back.disabled = !m.version; next.disabled = m.version === m.versions.length - 1;
    back.onclick = go(m.version - 1); next.onclick = go(m.version + 1);
    box.append(back, el('span', '', `${m.version + 1} / ${m.versions.length}`), next);
  }
  const back = iconButton('undo', 'Go back to before this message'); back.onclick = e => { e.stopPropagation(); goBack(i, m, row, back); };
  box.append(copy, ...(fromClaude() ? [] : [edit, back]));
  return box;
}
function editMessage(m, i, row) {
  if (S.busy.has(S.id)) return;
  const form = el('form', 'rewrite'), text = el('textarea'), line = el('span'), send = primary('Send', null, { submit: true }), cancel = edged('Cancel');
  const old = [...row.childNodes], fit = () => { text.style.height = 'auto'; text.style.height = text.scrollHeight + 'px'; send.disabled = !text.value.trim(); };
  const undo = () => { row.classList.remove('editing'); row.replaceChildren(...old); };
  text.value = m.content; text.setAttribute('aria-label', 'Edit your message'); text.oninput = fit;
  cancel.onclick = undo;
  const files = changedIn(S.chat.messages.slice(i)), too = el('input'), ask = el('label'); too.type = 'checkbox'; too.checked = true; ask.append(too, `Put back ${plural(files.length, 'file')} changed after it`); ask.title = files.join('\n');
  line.append(files.length ? ask : el('small', '', 'What came after it is kept as an earlier version.'), cancel, send);
  form.append(text, line);
  form.onsubmit = async e => {
    e.preventDefault();
    if (!text.value.trim() || !S.model) return;
    const c = await remai.edit({ ...options(), id: S.id, index: i, text: text.value, files: files.length > 0 && too.checked }); notice(''); begin(c); stayed(c?.stay);
  };
  text.onkeydown = e => {
    if (e.key === 'Escape') { e.stopPropagation(); undo(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  };
  row.classList.add('editing'); row.replaceChildren(form); fit(); text.focus();
}

/* ---------- Scrolling: follow the text unless the reader moved up ---------- */
const scroller = $('scroll');
let follow = true;
const toBottom = () => { follow = true; scroller.scrollTop = scroller.scrollHeight; $('down').hidden = true; };
scroller.addEventListener('scroll', () => {
  follow = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
  $('down').hidden = follow || !S.chat;
});
$('down').onclick = toBottom;

let queued = false;
function paint() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (live) { updateReply(live, live.message, true); if (follow) toBottom(); }
  });
}

/* ---------- Chats ---------- */
async function open(id, project = '') {
  S.drafts.set(S.id, $('input').value);
  S.id = id; S.place = S.thread = null;
  live = null; // text for the chat being left must not land in the next one
  const chat = id ? await remai.open(id) : null;
  if (S.id !== id) return; // another chat was picked meanwhile
  S.chat = chat; S.project = chat ? chat.project || !!chat.all : project;
  { const to = chat?.messages.findLast(m => m.role === 'user')?.to; if (to && talkOf(to)) pickTalk(to); else if (talkId()) S.model = S.own || S.models[0]?.name || null; }
  stageFor(id); $('input').value = S.drafts.get(id) || '';
  showChat(); grow(); drawList();
  if (chat?.job?.changes) { follow = false; scroller.scrollTop = 0; } // what changed stands at the top
  $('input').focus();
}

async function submit() {
  if (S.busy.has(S.id)) return remai.stop(S.id);
  const text = $('input').value;
  if (!text.trim()) return;
  if (!S.model) return openModels(); if (attached().some(x => x.reading)) return;
  $('input').value = ''; grow(); await send(text);
}
// How the next reply is made, as the buttons under the message say.
// How much a model thinks: what was picked for it here, else what its settings say, else what it does by itself.
const LEVEL = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high', max: 'Maximum' }, levelName = l => LEVEL[l] || l;
const nearest = (m, want) => (m.levels.includes(want) ? want : want === 'low' ? m.levels[0] : want === 'high' ? m.levels.at(-1) : m.usual);
// A model that only knows on and off gets its levels from RemAI: after so many tokens it has to answer from its thoughts so far.
const MOST = { low: 1000, medium: 4000, high: 0 }, itself = m => !!m?.levels?.length;
const levelOf = m => { const picked = S.levels[m?.name]; return m === CLOUD ? picked || '' : !m?.thinking ? '' : !S.think ? (m.always ? m.levels[0] : '') : itself(m) ? nearest(m, picked || S.defaults.tuning?.[m.name]?.think) : picked in MOST ? picked : 'high'; };
const options = () => { const m = thinker(), level = levelOf(m); return { model: S.model, think: m === CLOUD ? level : S.think && (itself(m) ? level : true), ...(level && !itself(m) && MOST[level] ? { limit: MOST[level] } : {}), web: true, project: S.project, plan: S.plan }; };
async function send(text) {
  const id = S.id, held = attached(); if (!S.model || S.busy.has(id)) return; setHeld(id, []); notice(''); let sent;
  try { const c = await remai.send({ ...options(), id, text: filled(text), title: text, files: held.filter(x => x.text), images: held.filter(x => x.data) }); if (!c) throw new Error('This chat is still being worked on. Send your message when that is done.'); sent = c; }
  catch (e) { S.held.set(id, held); if (S.id !== id) { S.drafts.set(id, text); return; } $('input').value = text; notice(clearError(e)); drawHeld(); grow(); controls(); return; }
  if (S.id === id) begin(sent);
}
function begin(chat) {
  if (!chat) return;
  S.drafts.delete(S.id); T.chat = chat.id; // what the split screen shows stays with it
  S.id = chat.id; S.chat = chat; S.place = S.thread = null;
  if (!chat.messages.at(-1)?.to) S.busy.add(chat.id); // sent to a conversation in Claude, no model answers
  showChat(); refreshList();
}

remai.onEvent(e => {
  if (e.type === 'show') { if (S.id !== e.id) open(e.id); return; }
  if (e.type === 'told') return;
  if (e.type === 'heard') { refreshList(); return; }
  if (e.type === 'stage' || e.type === 'servers') return stageEvent(e);
  if (e.type === 'advice') { if (W.settings === e.id) loadAdvice(e.id); return; }
  if (e.type === 'fit') { lookAtFits(); return; }
  if (e.type === 'probed') { lookAtProbes(); return; }
  if (e.type === 'pull') { S.pull = e; drawModels(); drawShop(); drawBegin(); return; }
  if (e.type === 'loading') {
    P.loading = e.on ? { model: e.model, since: Date.now() } : P.loading?.model === e.model ? null : P.loading;
    if (e.problem) { $('notice').textContent = `${e.model} could not be loaded. ${e.problem}`; $('notice').hidden = false; }
    refreshModels();
    return;
  }
  if (e.type === 'connectors') return drawExtras();
  if (e.type === 'step') { S.asking[e.part.status === 'asking' ? 'add' : 'delete'](e.id); drawList(); }
  if (e.type === 'net') return netEvent(e);
  if (e.type === 'line') { if (S.id === e.id && S.chat && live) { live.message.waiting = e.waiting; if (!e.waiting) live.message.at = Date.now(); updateReply(live, live.message, true); } return; }
  if (e.type === 'crowd') { if (S.id === e.id && live) { live.message.crowd = e.crowd; updateReply(live, live.message, true); } return; }
  if (e.type === 'search') { if (X.data) X.data.search = e.status; controls(); return; }
  if (e.type === 'outside') return outsideChange(e);
  panelEvent(e);
  if (e.type === 'delta') {
    if (S.id !== e.id || !S.chat || !live) return;
    if (e.thinking) writePart(live.message, 'thinking', e.thinking, e.count, e.at);
    if (e.text) writePart(live.message, 'text', e.text, e.count, e.at);
    if (e.call) live.message.writing = (live.message.writing || '') + e.call;
    paint();
  } else if (e.type === 'step') {
    if (S.id !== e.id || !S.chat || !live) return;
    live.message.parts[e.index] = e.part; delete live.message.writing;
    paint();
  } else if (e.type === 'done') {
    S.busy.delete(e.id); S.asking.delete(e.id);
    if (S.id === e.id && S.chat) {
      const keep = follow;
      S.chat.messages[S.chat.messages.length - 1] = e.reply; if (e.claude) { S.chat.claude = e.claude; drawStanding(); }
      if (live) { live.message = e.reply; updateReply(live, e.reply, false); live = null; }
      if (keep) toBottom();
      controls();
    }
    refreshList(); refreshModels(); loadDetails();
  }
});

// Claude's connector wrote to a chat while this window was open.
const theirs = new Set(); // chats the connector is writing in
function outsideChange(e) {
  for (const set of [S.busy, theirs]) set[e.working ? 'add' : 'delete'](e.chat.id);
  if (S.id === e.chat.id && S.chat) {
    const same = live && e.chat.messages.length === S.chat.messages.length, last = e.chat.messages.at(-1);
    S.chat = e.chat;
    if (same) { // only the reply grew: keep its elements, so its movement does not restart
      live.message = last; updateReply(live, last, e.working);
      if (!e.working) live = null;
      if (follow) toBottom();
      controls(); refreshList(); if (!P.replyId || P.replyId === last.id) inspect(last); loadNetwork();
      return;
    }
    const keep = follow, y = scroller.scrollTop;
    showChat();
    if (!keep) { follow = false; scroller.scrollTop = y; }
  }
  refreshList();
}
// A connector that was closed halfway says nothing any more, so its silence has to be noticed here.
setInterval(() => { if (theirs.size || (S.place === 'queue' && !document.hidden)) refreshList(); }, 3000);
async function refreshList() {
  [S.list] = await Promise.all([remai.list(), loadQueue()]); S.loaded = true;
  for (const c of S.list) if (theirs.has(c.id) && !c.working) {
    theirs.delete(c.id); S.busy.delete(c.id);
    if (S.id === c.id && S.chat) { live = null; showChat(); }
  }
  if (S.list.some(c => c.job && c.project && !W.projects.some(p => p.id === c.project))) W.projects = await remai.projects(); // Claude opened a new one
  drawList(); drawPage(); refreshJobCard(); drawStanding(); if (!$('models').hidden || shop.open) loadPace();
  if (!S.chat && S.thread) drawPanel();
  const n = S.list.filter(c => c.job && active(c.job)).length;
  $('count').textContent = n; $('count').hidden = !n;
}

function group(time) {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const age = (day - time) / 864e5;
  return age <= 0 ? 'Today' : age <= 1 ? 'Yesterday' : age <= 7 ? 'Last 7 days' : 'Older';
}

// A press counts only when the same button is still there at its end. So nothing is drawn again while the pointer is down.
let pressing = false; const waits = new Set();
const later = draw => { if (pressing) waits.add(draw); return pressing; };
addEventListener('pointerdown', () => { pressing = true; }, true);
addEventListener('click', () => { pressing = false; }, true); // what the press does is drawn at once
for (const what of ['pointerup', 'pointercancel', 'pointermove', 'blur']) addEventListener(what, e => { if (pressing && (what === 'blur' ? e.target === window : what !== 'pointermove' || !e.buttons)) setTimeout(() => { pressing = false; const all = [...waits]; waits.clear(); for (const draw of all) draw(); }); }, true);

function drawList() {
  if (later(drawList)) return;
  if ($('list').querySelector('.item input')) return; // a rename is being typed
  const q = $('search').value.trim().toLowerCase();
  $('home').classList.toggle('on', S.place === 'work'); $('queue').classList.toggle('on', S.place === 'queue');
  // Jobs live in their projects. A search finds everything.
  const items = S.list.filter(c => (q ? `${c.title} ${c.job?.thread || ''} ${c.job?.was || ''}`.toLowerCase().includes(q) : !c.job && !projectName(c.project)));
  const out = [];
  if (!q) {
    const add = iconButton('plus', 'Add a project', addProjects); add.id = 'add-project';
    out.push(listHead('Projects', W.projects.length, add), ...projectRows());
    if (!W.projects.length) out.push(el('p', '', 'Add a folder you or Claude work in.'));
    if (items.length) out.push(listHead('Your chats', items.length));
  }
  out.push(...items.map(c => chatRow(c)));
  if (!items.length && q) out.push(emptyState('search', 'Nothing found', `No work or chat has “${$('search').value.trim()}” in its name.`));
  $('list').replaceChildren(...out); listEdges();
}
// The names of both parts stay in sight while the list moves below them, and a press goes there.
function listHead(name, n, ...more) {
  const h = el('h3', 'part'), b = button(name, () => { const list = $('list'), before = h.previousElementSibling; list.scrollTo({ top: before ? before.offsetTop + before.offsetHeight - list.firstElementChild.offsetHeight : 0, behavior: 'smooth' }); }, { cls: '' });
  b.append(el('span', '', fmt.n(n))); h.append(b, ...more); return h;
}
// A shade says that there is more above, below the names that stay, or below.
function listEdges() {
  const list = $('list'), chats = [...list.querySelectorAll('.part')][1], more = list.scrollHeight - list.scrollTop - list.clientHeight > 4;
  const top = list.getBoundingClientRect().top, parts = [...list.querySelectorAll('.part')], stuck = list.scrollTop > 4 ? parts.findLast((p, i) => p.getBoundingClientRect().top <= top + i * p.offsetHeight + 2) : null; for (const p of parts) p.classList.toggle('under', p === stuck); $('below').classList.toggle('more', more && !(chats && chats.getBoundingClientRect().bottom > list.getBoundingClientRect().bottom - 2));
}
$('list').addEventListener('scroll', listEdges, { passive: true }); new ResizeObserver(listEdges).observe($('list'));
// One chat of the user in the sidebar, by itself or under its project.
function chatRow(c, under) {
    const row = inStep(el('div', 'item' + (c.id === S.id ? ' on' : '') + (S.busy.has(c.id) ? ' busy' : '') + (S.asking.has(c.id) ? ' asks' : '') + (under ? ' sub' : '')));
    const b = el('button', '', c.title);
    if (under) { const i = icon('chat'); i.classList.add('mark'); b.prepend(i); } else if (c.shared && !c.job) { const i = icon('share'); i.classList.add('mark'); b.prepend(i); }
    b.title = S.asking.has(c.id) ? `${c.title} (waiting for your answer)` : c.title;
    b.onclick = () => open(c.id);
    const more = iconButton('more', 'Rename or delete');
    more.classList.add('more');
    more.onclick = e => { e.stopPropagation(); chatMenu(c, row, more); };
    row.oncontextmenu = e => { e.preventDefault(); chatMenu(c, row, more); };
    row.append(b, el('time', '', when(c.updatedAt)), more);
    return row;
}

function chatMenu(c, row, anchor) {
  const menu = $('ctx');
  const rename = menuItem('Rename', () => {
    menu.hidden = true;
    const input = el('input');
    input.value = c.title;
    row.replaceChildren(input);
    input.focus(); input.select();
    let done = false;
    const finish = async save => {
      if (done) return;
      done = true;
      if (save) await remai.rename(c.id, input.value);
      input.remove();
      await refreshList();
      if (S.id === c.id) { S.chat.title = S.list.find(x => x.id === c.id).title; $('title').textContent = S.chat.title; }
    };
    input.onblur = () => finish(true);
    input.onkeydown = e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
  }, { pic: 'rename' });
  const del = twice(menuItem('Delete', null, { pic: 'trash', cls: 'bad' }), async () => {
    menu.hidden = true;
    await remai.delete(c.id);
    S.busy.delete(c.id);
    S.drafts.delete(c.id);
    if (S.id === c.id) { S.id = null; await go('work'); }
    refreshList();
  }, 'Delete for good?');
  const share = menuItem(c.shared ? 'Stop sharing' : 'Share with Claude', async () => { menu.hidden = true; await remai.share(c.id, !c.shared); await refreshList(); if (S.id === c.id) { S.chat.shared = !c.shared; drawStanding(); controls(); } }, { pic: 'share' });
  share.title = c.shared ? '' : 'Claude can then read this chat. What Claude reads leaves this PC.';
  showMenu(row, anchor, rename, share, del);
}
// The small menu of a row in the sidebar.
// It opens under what was clicked, or above it when there is no room.
function showMenu(row, anchor, ...buttons) {
  const menu = $('ctx');
  menu.replaceChildren(...buttons);
  menu.hidden = false;
  const r = (anchor.offsetParent ? anchor : row).getBoundingClientRect(), high = menu.offsetHeight, wide = Math.max(menu.offsetWidth, 240); // a question may be longer than the button it replaces
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - wide - 10)) + 'px';
  menu.style.top = (r.bottom + 4 + high > innerHeight - 8 ? Math.max(8, r.top - high - 8) : r.bottom + 4) + 'px';
}

/* ---------- Models ---------- */
// Of its last answers, and only of those since it was fitted. See pace in lib/store.js
const speedOf = name => (P.pace[name] ? ` · ${fmt.speed(P.pace[name])} tokens/s here` : '');
const gb = n => (n / 1e9).toFixed(1) + ' GB';

async function refreshModels() {
  try { S.models = await remai.models(); } catch { S.models = []; }
  if (!asksClaude() && !talkId() && !S.models.some(m => m.name === S.model)) S.model = S.models[0]?.name || null;
  controls(); drawModels(); drawPage(); drawHeld();
}

// Claude is asked only when it is picked, and that is never kept as the usual model.
async function pickClaude() {
  const was = S.model; S.model = CLAUDE; $('models').hidden = true; $('notice').hidden = true; $('input').focus(); controls(); drawHeld();
  await lookForClaude(true); if (CL.state === 'ready' || !asksClaude()) return;
  S.model = was === CLAUDE ? S.models[0]?.name || null : was; controls(); drawHeld(); openShop(); shop.querySelector('.claude-card')?.scrollIntoView({ block: 'center' }); // what is missing stands there, with a button
}
function pickTalk(id) { if (!talkId() && !asksClaude()) S.own = S.model; S.model = 'claude:' + id; $('models').hidden = true; $('notice').hidden = true; $('input').focus(); controls(); drawHeld(); }
function pick(name) {
  $('models').hidden = true;
  $('input').focus();
  if (name !== S.model || !S.models.find(m => m.name === name)?.loaded) remai.prepare(name);
  S.model = name;
  remai.settings({ model: name });
  $('notice').hidden = true;
  controls(); drawPanel(); drawHeld();
}

function openModels() {
  lookForClaude();
  $('models').hidden = false;
  loadDetails(); controls(); drawModels(); refreshModels(); remai.fits().then(f => { M.fits = f; drawModels(); });
  ($('models').querySelector('[aria-current]') || $('models').querySelector('button'))?.focus();
}

function drawModels() {
  const menu = $('models');
  if (menu.hidden) return;
  const buttons = () => [...menu.querySelectorAll('button')], focused = buttons().indexOf(document.activeElement);
  const out = S.models.map(m => {
    // A click anywhere picks it, and green is the one in use.
    const on = m.name === S.model, row = el('div', 'pickrow' + (on ? ' used' : '')), b = el('button', 'pick'), label = el('span', 'who'), name = el('span', 'name'), fits = fitMark(m);
    name.append(el('b', '', m.name), ...(fits ? [fits] : [])); if (on) b.setAttribute('aria-current', 'true');
    label.append(name, el('small', '', `${gb(m.size)}${m.params ? ' · ' + m.params : ''}${speedOf(m.name)}${m.loaded ? ` · loaded${m.onCard != null && m.onCard < 0.995 ? `, ${fmt.pct(m.onCard)} on the card` : ''}` : ''}`));
    b.append(label);
    row.onclick = () => pick(m.name); // the name is inside it, for the keyboard
    const set = iconButton('sliders', `Settings of ${m.name}`, e => { e.stopPropagation(); openShop(m.name); }); set.classList.add('tuning');
    const words = el('div', 'words'), link = fitLink(m, () => openShop(m.name, false, true)); words.append(b, ...(link ? [link] : [])); row.append(words, set);
    return row;
  });
  { const row = el('div', 'pickrow' + (asksClaude() ? ' used' : '')), b = el('button', 'pick'), label = el('span', 'who'), name = el('span', 'name'), words = el('div', 'words'); if (asksClaude()) b.setAttribute('aria-current', 'true');
    name.append(el('b', '', CLAUDE)); label.append(name, el('small', '', CL.state && CL.state !== 'ready' ? 'Set it up first' : 'Your own Claude Code, on your Claude plan')); b.append(label); words.append(b); row.append(words); row.onclick = pickClaude; out.push(row); }
  { const p = atProject(); for (const t of (p?.hears && p.talks || []).filter(t => t.open && t.hears || t.id === p.talk).slice(0, 4)) {
    const on = talkId() === t.id, row = el('div', 'pickrow talkrow' + (on ? ' used' : '')), b = el('button', 'pick'), label = el('span', 'who'), name = el('span', 'name'), words = el('div', 'words'); if (on) b.setAttribute('aria-current', 'true');
    name.append(el('b', '', t.title)); label.append(name, el('small', '', `Your conversation in Claude, ${t.open ? t.busy ? 'at work now' : 'open now' : 'not open now'}`)); b.append(label); words.append(b); row.append(words); row.onclick = () => pickTalk(t.id); out.push(row); } }
  if (S.models.some(m => m.loaded)) {
    out.push(el('hr'), menuItem('Free the graphics memory', async e => { e.stopPropagation(); await remai.unload(); setTimeout(refreshModels, 400); }, { under: 'The next message loads the model again.' }));
  }
  out.push(menuItem(S.pull && !S.pull.finished ? `Downloading ${S.pull.name}${S.pull.total ? `, ${Math.round(S.pull.completed / S.pull.total * 100)}%` : ''}` : S.models.length ? 'Add models' : 'Get your first model',
    e => { e.stopPropagation(); openShop(null, !(S.pull && !S.pull.finished)); }, { pic: 'plus', cls: 'stay' })); // in view, however many models there are
  const at = menu.scrollTop; menu.replaceChildren(...out); fitModels(); menu.scrollTop = at;
  if (focused >= 0) buttons()[focused]?.focus({ preventScroll: true });
}

async function download(name) {
  S.pull = { name, total: 0, completed: 0 };
  drawModels(); drawShop(); drawBegin();
  const problem = await remai.pull(name);
  S.pull = { finished: true, message: problem || `${name} is ready.` };
  await refreshModels(); drawShop(); drawBegin();
}

/* ---------- Composer ---------- */
const callsClaude = text => /\bclaude\b/i.test(text);
// Who hears a message that names Claude, said before it is sent.
function heardBy(id) { const p = W.projects.find(p => p.id === id); return passes(p) ? `Claude gets it too, and passes it on to the main chat of ${p.leads.name}. To have Claude answer here now, choose it next to the send button.` : p?.linked ? `Claude Code gets it too${p.hears ? '' : ' when it next starts in this project'}. To have Claude answer here now, choose it next to the send button.` : 'To ask Claude, choose it next to the send button.'; }
function controls() {
  const busy = S.busy.has(S.id);
  $('send').classList.toggle('stop', busy);
  $('send').disabled = !busy && (!$('input').value.trim() || attached().some(x => x.reading));
  $('input').placeholder = attached().length ? 'What should the model do with it?' : 'Write a message, or / for a shortcut';
  $('send').setAttribute('aria-label', busy ? 'Stop' : 'Send');
  if (talkId() && W.projects.length && !atProject()?.talks?.some(t => t.id === talkId())) S.model = S.own || S.models[0]?.name || null; // that conversation belongs to another project
  $('model-name').textContent = modelName() || 'Choose a model';
  $('ready').className = P.loading?.model === S.model ? 'loading' : S.models.find(m => m.name === S.model)?.loaded ? 'on' : '';
  $('ready').hidden = asksClaude() || !!talkId(); $('ready').title = { loading: 'Loading into memory', on: 'In memory, ready' }[$('ready').className] || 'Loads with your next message';
  $('model').setAttribute('aria-expanded', !$('models').hidden);
  $('think').hidden = !thinker()?.thinking;
  const level = levelOf(thinker());
  $('think').setAttribute('aria-pressed', !!level); $('think-level').textContent = level ? levelName(level) : asksClaude() ? 'Usual' : 'Off';
  const tools = S.models.find(m => m.name === S.model)?.tools;
  const at = projectName(S.project); if (S.project && S.project !== true && !at && W.projects.length) S.project = '';
  $('project').setAttribute('aria-pressed', !!S.project); $('project-name').textContent = at || (S.project ? 'All shared folders' : 'Project');
  $('plan').setAttribute('aria-pressed', S.plan); const online = tools && !S.defaults.noWeb;
  const still = busy && live?.message.model; // a reply stays with the model it was sent to
  offerStage();
  if (talkId()) { const t = talkOf(talkId()); $('foot').textContent = `This goes to “${modelName()}” in Claude${t?.open ? t.busy ? ', which reads it when it is done with what it does now' : ', which reads it at once' : ', which reads it when you open it again'}. Its answer comes back here.`; } else if (asksClaude()) $('foot').textContent = `Claude answers here, on your Claude plan. ${at ? `It can look into ${at}, and what it reads leaves this PC.` : 'This chat goes to Claude and leaves this PC.'}`; else
  $('foot').textContent = [still && still !== S.model ? `${still} finishes this reply. ${S.model} takes your next message.` : '', S.model && callsClaude($('input').value) ? `This goes to ${S.model}. ${heardBy(S.chat ? S.chat.project : S.project)}` : W.projects.find(p => p.id === (S.chat ? S.chat.project : S.project))?.linked ? 'Name Claude in a message, and Claude Code gets it.' : '', at && !tools ? `${S.model} cannot use tools, so it cannot look into ${at}.` : '', online ? (X.data?.search.until ? `Web search is out until ${clock(X.data.search.until)}. The model answers from what it knows.` : 'The model runs on this PC, and searches the web when a question needs it.') : '',
    tools && S.connected ? 'Connectors can send what they need to their own service.' : ''].filter(Boolean).join(' ') || 'Runs on this PC. Nothing you type leaves it.';
}
const clock = t => new Date(t).toLocaleString([], { ...(t - Date.now() > 12 * 3600e3 ? { weekday: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
function grow() { const i = $('input'); i.style.height = 'auto'; if (i.scrollHeight) i.style.height = i.scrollHeight + 'px'; } // hidden, it has no height to take over

$('input').oninput = () => { grow(); controls(); };
// Nothing moves for its own sake while you are in another program.
addEventListener('blur', () => document.body.classList.add('away')); addEventListener('focus', () => document.body.classList.remove('away'));
$('input').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!S.busy.has(S.id)) submit(); }
};
$('send').onclick = submit;
$('new').onclick = () => newChat();
$('search').oninput = drawList;
$('think').onclick = e => {
  const m = thinker(), own = m === CLOUD, set = (on, level) => { if (!own) S.think = on; if (level || own) S.levels = { ...S.levels, [m.name]: level }; $('ctx').hidden = true; remai.settings({ think: S.think, levels: S.levels }); controls(); };
  if (!m) return;
  e.stopPropagation(); $('models').hidden = true; if (!$('ctx').hidden) { $('ctx').hidden = true; return; }
  const now = levelOf(m), pick = (text, on, small, fn) => menuItem(text, fn, { small, on });
  showMenu(null, $('think'), ...own ? [pick('Usual', !now, 'as Claude decides', () => set(true, ''))] : m.always ? [] : [pick('Off', !now, '', () => set(false))], ...(itself(m) ? m.levels : Object.keys(MOST)).map(l => pick(levelName(l), l === now, itself(m) ? l === m.usual ? 'usual' : '' : MOST[l] ? `up to ${fmt.n(MOST[l])} tokens` : 'as long as it needs', () => set(true, l))));
  $('think').setAttribute('aria-expanded', 'true'); ($('ctx').querySelector('[aria-checked=true]') || $('ctx').firstChild).focus();
};
new MutationObserver(() => { if ($('ctx').hidden) $('think').setAttribute('aria-expanded', 'false'); }).observe($('ctx'), { attributeFilter: ['hidden'] });
new MutationObserver(() => $('model').setAttribute('aria-expanded', !$('models').hidden)).observe($('models'), { attributeFilter: ['hidden'] });
$('ctx').onkeydown = e => { const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...$('ctx').querySelectorAll('button')]; if (step) { e.preventDefault(); all.at((all.indexOf(document.activeElement) + step) % all.length).focus(); } };
$('plan').onclick = () => { S.plan = !S.plan; controls(); };
// The project a chat is about. It decides what the model sees, and where the chat is kept.
$('project').onclick = e => {
  e.stopPropagation(); $('models').hidden = true; if (!$('ctx').hidden) { $('ctx').hidden = true; return; }
  const set = id => { S.project = id; $('ctx').hidden = true; controls(); drawList(); $('input').focus(); }, loose = X.data?.folders.some(f => !W.projects.some(p => p.folder.toLowerCase() === f.toLowerCase()));
  const pick = (text, id, under) => menuItem(text, () => set(id), { under, on: S.project === id });
  const add = menuItem('Add a project', () => { $('ctx').hidden = true; addProjects(); }, { pic: 'plus' });
  showMenu(null, $('project'), pick('No project', ''), ...W.projects.map(p => pick(p.name, p.id)), ...loose ? [pick('All shared folders', true, 'Every project and folder you shared')] : [], el('hr'), add);
  $('project').setAttribute('aria-expanded', 'true'); ($('ctx').querySelector('[aria-checked=true]') || $('ctx').firstChild).focus();
};
new MutationObserver(() => { if ($('ctx').hidden) $('project').setAttribute('aria-expanded', 'false'); }).observe($('ctx'), { attributeFilter: ['hidden'] });
// The list opens to the side with more room, and scrolls when even that is too little.
function fitModels() {
  const menu = $('models'); if (menu.hidden) return;
  const box = $('composer').getBoundingClientRect(), above = box.top - 10 - 60, below = innerHeight - box.bottom - 10 - 12, under = below > above && menu.scrollHeight + 2 > above; // 60 is the bar at the top
  menu.classList.toggle('opens-down', under); menu.style.maxHeight = `${Math.max(120, Math.min(560, under ? below : above))}px`;
}
addEventListener('resize', fitModels);
$('model').onclick = e => { e.stopPropagation(); if ($('models').hidden) { openModels(); loadProjects().then(drawModels); } else { $('models').hidden = true; controls(); } };
const toggleSide = () => remai.settings({ side: !document.body.classList.toggle('no-side') });
$('toggle').onclick = toggleSide;
const togglePanel = () => { if (!panelOf()) return; if (T.open && !P.open) showStage(false); showPanel(!P.open); };
$('peek').onclick = togglePanel;
$('models').onkeydown = e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...$('models').querySelectorAll('.pick, .menu > button')];
  items.at((items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)) % items.length).focus();
};

async function copied(button, text) {
  await navigator.clipboard.writeText(text);
  const old = [...button.childNodes];
  button.replaceChildren(button.classList.contains('icon') ? icon('check') : 'Copied');
  setTimeout(() => button.replaceChildren(...old), 1200);
}
$('thread').onclick = async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const node = b.closest('.reply');
  if (b.dataset.act === 'copy-code') copied(b, b.closest('.code').querySelector('code').textContent);
  if (b.dataset.act === 'run-code') runCode(b.dataset.lang, b.closest('.code').querySelector('code').textContent);
  if (b.dataset.act === 'copy') copied(b, node.message.content);
  if (b.dataset.act === 'look') { showPanel(true); inspect(node.message); }
  if (b.dataset.act === 'retry' && S.model) begin(await remai.retry({ ...options(), id: S.id, ...(node.message.plan ? { plan: true } : {}) }));
  if (b.dataset.answer) { b.closest('.ask').inert = true; remai.decide(b.dataset.step, b.dataset.answer); }
};

document.addEventListener('click', e => {
  if (!$('models').hidden && !$('models').contains(e.target)) { $('models').hidden = true; controls(); }
  if (!$('ctx').contains(e.target)) $('ctx').hidden = true;
});
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (e.key === 'Escape') {
    if (document.querySelector('dialog[open]')) return;
    if (!$('models').hidden || !$('ctx').hidden) { $('models').hidden = $('ctx').hidden = true; controls(); }
    else if (S.busy.has(S.id) && !fromClaude()) remai.stop(S.id);
  } else if (e.ctrlKey && k === 'n') { e.preventDefault(); newChat(); }
  else if (e.ctrlKey && k === 'i') { e.preventDefault(); togglePanel(); }
  else if (e.ctrlKey && k === 'j') { e.preventDefault(); toggleStage(); }
  else if (e.ctrlKey && k === 'b') { e.preventDefault(); toggleSide(); }
  else if (e.ctrlKey && k === 'k') { e.preventDefault(); document.body.classList.remove('no-side'); $('search').focus(); }
});

/* ---------- Connecting to Ollama ---------- */
async function connect() {
  const n = $('notice');
  const slow = setTimeout(() => { n.textContent = 'Starting Ollama.'; n.hidden = false; }, 700);
  const state = await remai.status();
  clearTimeout(slow);
  B.state = state; n.hidden = state === 'ready';
  if (state !== 'ready') {
    n.replaceChildren(state === 'missing'
      ? 'Ollama, the program that runs the models, is not installed. Get it from ollama.com.'
      : 'Ollama did not start. Open it from the Start menu.', button('Try again', connect));
  }
  await refreshModels(); const first = !B.counted; B.counted = true;
  if (first && beginning() && !S.id) newChat(); else drawBegin(); // the first steps stand on the start page
}
