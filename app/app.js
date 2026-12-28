const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const icon = d => { const t = el('template'); t.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return t.content.firstChild; };
const ICONS = {
  look: '<path d="M3 13h4l3-8 4 14 3-6h4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.500"/><path d="M5 15H4V6a2 2 0 0 1 2-2h9v1"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  retry: '<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.800"/>'
};

const S = {
  id: null,            // conversation on screen, null for a new one
  chat: null,
  list: [],
  models: [],
  model: null,
  think: true,
  showThought: true,
  busy: new Set(),     // conversations that are answering
  drafts: new Map(),
  pull: null
};
let live = null;       // the reply element being written to

/* ---------- Rendering replies ---------- */
marked.use({ gfm: true, breaks: true });

function markdown(target, text) {
  target.innerHTML = DOMPurify.sanitize(marked.parse(text), { FORBID_TAGS: ['style', 'form', 'input', 'button'], FORBID_ATTR: ['style', 'class', 'id'], ADD_ATTR: ['data-lang'] });
  for (const code of target.querySelectorAll('pre > code')) {
    const lang = code.dataset.lang || '';
    if (hljs.getLanguage(lang)) code.innerHTML = hljs.highlight(code.textContent, { language: lang }).value;
    const box = el('div', 'code');
    const head = el('header');
    const copy = el('button', '', 'Copy');
    copy.dataset.act = 'copy-code';
    head.append(el('span', '', lang), copy);
    code.parentNode.replaceWith(box);
    const pre = el('pre');
    pre.append(code);
    box.append(head, pre);
  }
}
const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
marked.use({ renderer: {
  code: ({ text, lang }) => `<pre><code data-lang="${escapeHtml((lang || '').split(/\s/)[0])}">${escapeHtml(text)}</code></pre>`,
  html: ({ text }) => escapeHtml(text)   // show tags the model writes instead of swallowing them
} });

function iconButton(act, label) {
  const b = el('button', 'icon');
  b.dataset.act = act; b.title = label; b.setAttribute('aria-label', label);
  b.append(icon(ICONS[act]));
  return b;
}

function replyNode(m, writing) {
  const node = el('div', 'reply');
  const thought = el('details', 'thought');
  thought.append(el('summary'), el('div', 'md'));
  thought.open = S.showThought;
  thought.firstChild.onclick = () => { S.showThought = !thought.open; nook.settings({ showThought: S.showThought }); };
  const actions = el('div', 'actions');
  actions.append(iconButton('copy', 'Copy'), iconButton('retry', 'Answer again with the chosen model'), iconButton('look', 'Look behind this reply'), el('span'));
  node.append(thought, el('div', 'wait'), el('div', 'md'), el('div', 'note'), actions);
  updateReply(node, m, writing);
  return node;
}

function updateReply(node, m, writing) {
  const [thought, wait, body, note, actions] = node.children;
  node.classList.toggle('live', !!writing);
  thought.hidden = !m.thinking;
  const st = m.stats;
  thought.firstChild.textContent = writing && !m.content ? 'Thinking'
    : st?.thinking ? `Thought for ${fmt.s(st.thinkMs)} · ${fmt.n(st.thinking)} tokens` : 'Thought process';
  if (m.thinking && node.thought !== m.thinking) { markdown(thought.lastChild, m.thinking); node.thought = m.thinking; }
  wait.hidden = !writing || !!m.content || !!m.thinking;
  wait.textContent = S.models.find(x => x.name === m.model)?.loaded ? 'Reading' : `Loading ${m.model}`;
  if (node.shown !== m.content) { markdown(body, m.content); node.shown = m.content; }
  note.className = 'note' + (m.error ? ' bad' : '');
  note.textContent = writing ? '' : m.error || (m.stopped ? 'Stopped.' : m.cut ? 'The reply reached its length limit.' : !m.content ? 'The model gave no answer.' : '');
  note.hidden = !note.textContent;
  const speed = st?.perSecond ?? (m.seconds ? m.tokens / m.seconds : null);
  actions.lastChild.textContent = [m.model, speed && `${fmt.speed(speed)} tokens/s`, st && `${fmt.n(st.tokens)} tokens`, st && fmt.s(st.totalMs)].filter(Boolean).join(' · ');
}

function showChat() {
  const c = S.chat;
  document.body.classList.toggle('empty', !c);
  $('title').textContent = c ? c.title : '';
  document.title = c ? `${c.title} - Nook` : 'Nook';
  const nodes = [];
  live = null;
  let previous = null;
  c?.messages.forEach((m, i) => {
    if (m.role === 'assistant') {
      if (previous && previous !== m.model) nodes.push(el('div', 'switched', `Switched to ${m.model}`));
      previous = m.model;
    }
    if (m.role === 'user') {
      const row = el('div', 'user'); row.append(el('div', '', m.content)); nodes.push(row);
    } else {
      const writing = S.busy.has(c.id) && i === c.messages.length - 1;
      const node = replyNode(m, writing);
      node.message = m;
      if (writing) live = node;
      nodes.push(node);
    }
  });
  $('thread').replaceChildren(...nodes);
  toBottom();
  controls();
  inspect(c?.messages.findLast(m => m.role === 'assistant'));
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
async function open(id) {
  S.drafts.set(S.id, $('input').value);
  S.id = id;
  live = null; // text for the chat being left must not land in the next one
  const chat = id ? await nook.open(id) : null;
  if (S.id !== id) return; // another chat was picked meanwhile
  S.chat = chat;
  $('input').value = S.drafts.get(id) || '';
  grow(); showChat(); drawList();
  $('input').focus();
}

async function submit() {
  if (S.busy.has(S.id)) return nook.stop(S.id);
  const text = $('input').value;
  if (!text.trim()) return;
  if (!S.model) return openModels();
  $('input').value = ''; grow();
  begin(await nook.send({ id: S.id, text, model: S.model, think: S.think }));
}
function begin(chat) {
  if (!chat) return;
  S.drafts.delete(S.id);
  S.id = chat.id; S.chat = chat;
  S.busy.add(chat.id);
  showChat(); refreshList();
}

nook.onEvent(e => {
  if (e.type === 'pull') { S.pull = e; drawModels(); return; }
  if (e.type === 'loading') {
    P.loading = e.on ? { model: e.model, since: Date.now() } : P.loading?.model === e.model ? null : P.loading;
    if (e.problem) { $('notice').textContent = `${e.model} could not be loaded. ${e.problem}`; $('notice').hidden = false; }
    refreshModels();
    return;
  }
  panelEvent(e);
  if (e.type === 'delta') {
    if (S.id !== e.id || !S.chat || !live) return;
    live.message.content += e.text;
    live.message.thinking += e.thinking;
    paint();
  } else if (e.type === 'done') {
    S.busy.delete(e.id);
    if (S.id === e.id && S.chat) {
      const keep = follow;
      S.chat.messages[S.chat.messages.length - 1] = e.reply;
      if (live) { live.message = e.reply; updateReply(live, e.reply, false); live = null; }
      if (keep) toBottom();
      controls();
    }
    refreshList(); refreshModels(); loadDetails();
  }
});

async function refreshList() { S.list = await nook.list(); drawList(); }

function group(time) {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const age = (day - time) / 864e5;
  return age <= 0 ? 'Today' : age <= 1 ? 'Yesterday' : age <= 7 ? 'Last 7 days' : 'Older';
}

function drawList() {
  if ($('list').querySelector('.item input')) return; // a rename is being typed
  const q = $('search').value.trim().toLowerCase();
  const items = S.list.filter(c => c.title.toLowerCase().includes(q));
  const out = [];
  let last;
  for (const c of items) {
    const g = group(c.updatedAt);
    if (g !== last) out.push(el('h3', '', last = g));
    const row = el('div', 'item' + (c.id === S.id ? ' on' : '') + (S.busy.has(c.id) ? ' busy' : ''));
    const b = el('button', '', c.title);
    b.title = c.title;
    b.onclick = () => open(c.id);
    const more = iconButton('more', 'Rename or delete');
    more.classList.add('more');
    more.onclick = e => { e.stopPropagation(); chatMenu(c, row, more); };
    row.oncontextmenu = e => { e.preventDefault(); chatMenu(c, row, more); };
    row.append(b, more);
    out.push(row);
  }
  if (!items.length) out.push(el('p', '', q ? 'No chats match.' : 'Your chats will show up here.'));
  $('list').replaceChildren(...out);
}

function chatMenu(c, row, anchor) {
  const menu = $('ctx');
  const rename = el('button', '', 'Rename');
  const del = el('button', 'bad', 'Delete');
  rename.onclick = () => {
    menu.hidden = true;
    const input = el('input');
    input.value = c.title;
    row.replaceChildren(input);
    input.focus(); input.select();
    let done = false;
    const finish = async save => {
      if (done) return;
      done = true;
      if (save) await nook.rename(c.id, input.value);
      input.remove();
      await refreshList();
      if (S.id === c.id) { S.chat.title = S.list.find(x => x.id === c.id).title; $('title').textContent = S.chat.title; }
    };
    input.onblur = () => finish(true);
    input.onkeydown = e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
  };
  del.onclick = async e => {
    e.stopPropagation();
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Delete for good?'; return; }
    menu.hidden = true;
    await nook.delete(c.id);
    S.busy.delete(c.id);
    S.drafts.delete(c.id);
    if (S.id === c.id) { S.id = null; await open(null); }
    refreshList();
  };
  menu.replaceChildren(rename, del);
  menu.hidden = false;
  const r = (anchor.offsetParent ? anchor : row).getBoundingClientRect();
  menu.style.width = '160px';
  menu.style.left = Math.min(r.left, innerWidth - 170) + 'px';
  menu.style.top = Math.min(r.bottom + 4, innerHeight - 90) + 'px';
}

/* ---------- Models ---------- */
const speedOf = name => { const t = P.totals[name]; return t?.writeMs ? ` · ${fmt.speed(t.tokens / (t.writeMs / 1000))} tokens/s here` : ''; };
const gb = n => (n / 1e9).toFixed(1) + ' GB';

async function refreshModels() {
  try { S.models = await nook.models(); } catch { S.models = []; }
  if (!S.models.some(m => m.name === S.model)) S.model = S.models[0]?.name || null;
  controls(); drawModels();
}

function pick(name) {
  $('models').hidden = true;
  $('input').focus();
  if (name !== S.model || !S.models.find(m => m.name === name)?.loaded) nook.prepare(name);
  S.model = name;
  nook.settings({ model: name });
  $('notice').hidden = true;
  controls(); loadDetails();
}

function openModels() {
  $('models').hidden = false;
  loadDetails(); controls(); drawModels(); refreshModels();
  $('models').querySelector('button')?.focus();
}

function drawModels() {
  const menu = $('models');
  if (menu.hidden) return;
  const typed = menu.querySelector('input')?.value || '';
  const typing = document.activeElement === menu.querySelector('input');
  const focused = [...menu.children].indexOf(document.activeElement);
  const out = S.models.map((m, i) => {
    const b = el('button');
    const label = el('span');
    label.append(el('b', '', m.name), document.createElement('br'),
      el('small', '', `${gb(m.size)}${m.params ? ' · ' + m.params : ''}${speedOf(m.name)}${m.loaded ? ' · in memory' : ''}`));
    b.append(label);
    if (i < 9) b.append(el('kbd', '', `Ctrl ${i + 1}`));
    if (m.name === S.model) { const t = icon(ICONS.check); t.classList.add('tick'); b.append(t); }
    b.onclick = () => pick(m.name);
    return b;
  });
  if (!S.models.length) out.push(el('p', '', 'No models yet. Download one below, for example qwen3.5:9b.'));
  if (S.models.some(m => m.loaded)) {
    const free = el('button');
    const label = el('span');
    label.append(el('span', '', 'Free the graphics memory'), document.createElement('br'), el('small', '', 'The next message loads the model again.'));
    free.append(label);
    free.onclick = async e => { e.stopPropagation(); await nook.unload(); setTimeout(refreshModels, 400); };
    out.push(el('hr'), free);
  }
  out.push(el('hr'));
  if (S.pull && !S.pull.finished) {
    const bar = el('progress');
    if (S.pull.total) { bar.max = S.pull.total; bar.value = S.pull.completed; }
    const stop = el('button', '', 'Stop download');
    stop.onclick = e => { e.stopPropagation(); nook.cancelPull(); };
    out.push(el('p', '', `Downloading ${S.pull.name}${S.pull.total ? `: ${gb(S.pull.completed)} of ${gb(S.pull.total)}` : ''}`), bar, stop);
  } else {
    const form = el('form');
    const input = el('input');
    input.placeholder = 'Download a model by name'; input.value = typed; input.spellcheck = false;
    form.append(input, el('button', '', 'Get'));
    form.onsubmit = e => { e.preventDefault(); if (input.value.trim()) download(input.value.trim()); };
    out.push(form, el('p', '', S.pull?.message || 'Names are listed on ollama.com/library.'));
  }
  menu.replaceChildren(...out);
  if (typing) menu.querySelector('input')?.focus();
  else if (focused >= 0) menu.children[focused]?.focus();
}

async function download(name) {
  S.pull = { name, total: 0, completed: 0 };
  drawModels();
  const problem = await nook.pull(name);
  S.pull = { finished: true, message: problem || `${name} is ready.` };
  await refreshModels();
}

/* ---------- Composer ---------- */
function controls() {
  const busy = S.busy.has(S.id);
  $('send').classList.toggle('stop', busy);
  $('send').disabled = !busy && !$('input').value.trim();
  $('send').setAttribute('aria-label', busy ? 'Stop' : 'Send');
  $('model-name').textContent = S.model || 'Choose a model';
  $('ready').className = P.loading?.model === S.model ? 'loading' : S.models.find(m => m.name === S.model)?.loaded ? 'on' : '';
  $('ready').title = { loading: 'Loading into memory', on: 'In memory, ready' }[$('ready').className] || 'Loads with your next message';
  $('model').setAttribute('aria-expanded', !$('models').hidden);
  $('think').hidden = !S.models.find(m => m.name === S.model)?.thinking;
  $('think').setAttribute('aria-pressed', S.think);
}
function grow() { const i = $('input'); i.style.height = 'auto'; i.style.height = i.scrollHeight + 'px'; }

$('input').oninput = () => { grow(); controls(); };
$('input').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!S.busy.has(S.id)) submit(); }
};
$('send').onclick = submit;
$('new').onclick = () => open(null);
$('search').oninput = drawList;
$('think').onclick = () => { S.think = !S.think; nook.settings({ think: S.think }); controls(); };
$('model').onclick = e => { e.stopPropagation(); if ($('models').hidden) openModels(); else { $('models').hidden = true; controls(); } };
const toggleSide = () => nook.settings({ side: !document.body.classList.toggle('no-side') });
$('toggle').onclick = toggleSide;
const togglePanel = () => { showPanel(!P.open); nook.settings({ panel: P.open }); };
$('peek').onclick = togglePanel;
$('models').onkeydown = e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...$('models').querySelectorAll('button, input')];
  items.at((items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)) % items.length).focus();
};

async function copied(button, text) {
  await navigator.clipboard.writeText(text);
  const old = [...button.childNodes];
  button.replaceChildren(button.classList.contains('icon') ? icon(ICONS.check) : 'Copied');
  setTimeout(() => button.replaceChildren(...old), 1200);
}
$('thread').onclick = async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const node = b.closest('.reply');
  if (b.dataset.act === 'copy-code') copied(b, b.closest('.code').querySelector('code').textContent);
  if (b.dataset.act === 'copy') copied(b, node.message.content);
  if (b.dataset.act === 'look') { showPanel(true); nook.settings({ panel: true }); inspect(node.message); }
  if (b.dataset.act === 'retry' && S.model) begin(await nook.retry({ id: S.id, model: S.model, think: S.think }));
};

document.addEventListener('click', e => {
  if (!$('models').hidden && !$('models').contains(e.target)) { $('models').hidden = true; controls(); }
  if (!$('ctx').contains(e.target)) $('ctx').hidden = true;
});
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (e.key === 'Escape') {
    if (!$('models').hidden || !$('ctx').hidden) { $('models').hidden = $('ctx').hidden = true; controls(); }
    else if (S.busy.has(S.id)) nook.stop(S.id);
  } else if (e.ctrlKey && k === 'n') { e.preventDefault(); open(null); }
  else if (e.ctrlKey && k === 'i') { e.preventDefault(); togglePanel(); }
  else if (e.ctrlKey && k === 'm') { e.preventDefault(); if ($('models').hidden) openModels(); else { $('models').hidden = true; controls(); $('input').focus(); } }
  else if (e.ctrlKey && k >= '1' && k <= '9') { const m = S.models[k - 1]; if (m) { e.preventDefault(); pick(m.name); } }
  else if (e.ctrlKey && k === 'b') { e.preventDefault(); toggleSide(); }
  else if (e.ctrlKey && k === 'k') { e.preventDefault(); document.body.classList.remove('no-side'); $('search').focus(); }
});

/* ---------- Connecting to Ollama ---------- */
async function connect() {
  const n = $('notice');
  const slow = setTimeout(() => { n.textContent = 'Starting Ollama.'; n.hidden = false; }, 700);
  const state = await nook.status();
  clearTimeout(slow);
  n.hidden = state === 'ready';
  if (state !== 'ready') {
    const again = el('button', 'chip', 'Try again');
    again.onclick = connect;
    n.replaceChildren(state === 'missing'
      ? 'Ollama, the program that runs the models, is not installed. Get it from ollama.com.'
      : 'Ollama did not start. Open it from the Start menu.', again);
  }
  await refreshModels();
}
