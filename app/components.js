// The components: every part of the interface that is used more than once is built here, and only here.
// Their look is in components.css, put together from the tokens in tokens.css. npm run storybook shows all of
// them. Nothing here knows about chats, projects or models, so each one works by itself.
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const ICONS = {
  look: 'M3 13h4l3-8 4 14 3-6h4',
  copy: 'M10.5 8.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM5.5 15.5a1 1 0 0 1-1-1v-8a2 2 0 0 1 2-2h8a1 1 0 0 1 1 1',
  list: 'M10.5 6.5H20M10.5 12H20M10.5 17.5H20M4 6.5l1.2 1.2L7.5 5.3M4 12l1.2 1.2 2.3-2.4M4 17.5l1.2 1.2 2.3-2.4',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  spark: 'M10.5 4.5c.7 4.300 2.200 5.800 6.500 6.500-4.300.7-5.800 2.200-6.500 6.500-.7-4.300-2.200-5.800-6.500-6.500 4.300-.7 5.800-2.200 6.500-6.500zM18 15.500v4M16 17.500h4',
  chat: 'M20 11.500a7.500 7 0 0 1-7.500 7H5.500l1.300-2.600A7 7 0 0 1 5 11.500a7.500 7 0 0 1 15 0z',
  save: 'M12 4.500v10m0 0 4-4M12 14.500l-4-4M5 16.500v1a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1',
  out: 'M13.500 5H19v5.500M19 5l-8.500 8.500M10 6.500H7a2 2 0 0 0-2 2V17a2 2 0 0 0 2 2h8.500a2 2 0 0 0 2-2v-3',
  search: 'M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM16 16l4.5 4.5',
  globe: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16',
  plug: 'M9 3.5v4M15 3.5v4M6.5 7.5h11v4a5.5 5.5 0 0 1-11 0zM12 17v3.5',
  book: 'M5 5.5a2 2 0 0 1 2-2h12v17H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12M9 8h6',
  key: 'M11.5 12.5L20 4M16.500 7.5l2.500 2.500M12.500 16a4.250 4.250 0 1 1-8.500 0 4.250 4.250 0 0 1 8.500 0z',
  cpu: 'M8.5 6.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3',
  sliders: 'M4 8h8M16.500 8H20M4 16h3.500M12 16h8M16.500 8a2.250 2.250 0 1 1-4.500 0 2.250 2.250 0 0 1 4.500 0zM12 16a2.250 2.250 0 1 1-4.500 0 2.250 2.250 0 0 1 4.500 0z',
  folder: 'M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z',
  share: 'M8.5 13.5l7 4M15.5 6.5l-7 4M8.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  plus: 'M12 5v14M5 12h14',
  retry: 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5L4.5 8.8M4.5 4v4.8h4.8',
  more: 'M6 12v.01M12 12v.01M18 12v.01',
  down: 'm6 9.5 6 6 6-6',
  edit: 'M4.5 19.5l1-4.200L16 4.800a1.500 1.500 0 0 1 2.100 0l1.100 1.100a1.500 1.500 0 0 1 0 2.100L8.700 18.500zM14 7l3 3',
  before: 'm14.5 6-6 6 6 6',
  up: 'm6 14.5 6-6 6 6',
  first: 'M6 5h12M12 20V9.500M7 14l5-5 5 5',
  pause: 'M8.500 6v12M15.500 6v12',
  play: 'M8 5.500v13l10.500-6.500z',
  undo: 'M8.500 5 4.500 9l4 4M4.500 9H14a5 5 0 0 1 0 10h-4',
  tray: 'M4 13.500l2.500-7.500a2 2 0 0 1 1.900-1.400h7.200a2 2 0 0 1 1.900 1.400l2.500 7.500V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 13.500h4.500l1.500 2.500h4l1.500-2.500H20',
  after: 'm9.5 6 6 6-6 6',
  rename: 'M4.5 7.5V5h15v2.500M12 5v14M9 19h6',
  trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10.2 11v5M13.8 11v5'
};
const icon = name => {
  const t = el('template');
  t.innerHTML = `<svg class="i ${name === 'look' ? 'pulse' : name}" viewBox="0 0 24 24"${name === 'more' ? ' style="stroke-width:3.6"' : ''}><path d="${ICONS[name]}"/></svg>`;
  return t.content.firstChild;
};
const keys = text => { const k = el('kbd'); for (const part of text.split(' ')) k.append(el('span', '', part)); return k; };

/* ---------- Movement ---------- */
// Three dots with a wave through them, as if somebody is typing.
const alive = () => { const i = el('i', 'alive'); i.append(el('i'), el('i'), el('i')); i.setAttribute('aria-hidden', 'true'); return i; };
// A line that says what is going on.
const waitLine = (words, tag = 'p') => { const w = el(tag, 'wait'); w.append(alive(), el('span', '', words)); return w; };

/* ---------- What can be pressed ---------- */
// cls: 'btn primary', 'btn edged', 'btn plain', 'chip', 'link' or nothing. submit: it sends the form it stands in.
function button(text, fn, { cls = 'chip', pic, label, title, submit, disabled } = {}) {
  const b = el('button', cls); b.type = submit ? 'submit' : 'button'; if (pic) b.append(icon(pic)); b.append(text);
  if (label) b.setAttribute('aria-label', label); if (title) b.title = title; if (disabled) b.disabled = true; if (fn) b.onclick = fn; return b;
}
const primary = (text, fn, more) => button(text, fn, { cls: 'btn primary', ...more });
const edged = (text, fn, more) => button(text, fn, { cls: 'btn edged', ...more });
const link = (text, fn, more) => button(text, fn, { cls: 'link', ...more });
// act: what the press means, for the lists that listen for all their buttons at once. The drawing has the same name.
function iconButton(act, label, fn) {
  const b = el('button', 'icon'); b.type = 'button'; b.dataset.act = act; b.title = label; b.setAttribute('aria-label', label); b.append(icon(act)); if (fn) b.onclick = fn; return b;
}
// Asks once more before it does something that takes something away. The first press only changes the words.
function twice(b, fn, words = 'Remove?', title = '') {
  b.onclick = async e => {
    e.stopPropagation(); if (b.dataset.sure) return fn(e); b.dataset.sure = 1; if (title) b.title = title;
    if (b.classList.contains('icon')) { b.className = 'chip bad'; b.replaceChildren(words); } else b.lastChild.data = words;
  };
  return b;
}
const removeButton = (label, fn) => twice(iconButton('trash', label), fn);
// On or off. fn hears the new state.
function toggle(on, label, fn) {
  const b = el('button', 'switch'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', !!on); b.setAttribute('aria-label', label);
  b.onclick = () => { const now = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', now); return fn(now); };
  return b;
}
// A chip that stays pressed, for picking several things or one of a few.
function pressed(text, on, fn, title) { const b = button(text, fn, { title }); b.setAttribute('aria-pressed', !!on); return b; }
// One of two or three, side by side. options: [[id, words], ...]
function segment(label, options, now, pick) {
  const box = el('div', 'segment'); box.setAttribute('role', 'tablist'); box.setAttribute('aria-label', label);
  for (const [id, word] of options) { const b = button(word, () => pick(id), { cls: '' }); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', now === id); box.append(b); }
  return box;
}
// One line in a menu. on: true or false makes it a choice, with a tick on the one that holds.
function menuItem(text, fn, { pic, small, under, on, cls } = {}) {
  const b = el('button', cls), words = el('span', 'grow', text); b.type = 'button'; if (pic) b.append(icon(pic));
  if (small || under) words.append(under ? el('br') : ' ', el('small', '', small || under)); b.append(...(small || under || on != null ? [words] : [text]));
  if (on != null) { b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', on); if (on) { const t = icon('check'); t.classList.add('tick'); b.append(t); } }
  b.onclick = fn; return b;
}
// Where one is: the names of the pages above, and the last one, which is not pressed.
const here = text => { const s = el('span', '', text); s.setAttribute('aria-current', 'page'); return s; };
function crumbs(steps, last) { const p = el('div', 'path'); steps.forEach(([name, fn], i) => p.append(...(i ? ['›'] : []), link(name, fn))); if (last) p.append('›', here(last)); return p; }
const answers = (...buttons) => { const r = el('div', 'answers'); r.append(...buttons); return r; };
// A button that shows it is at work: the moving dots and what it is doing.
function working(b, words) { b.disabled = true; b.classList.add('working'); b.replaceChildren(alive(), words); }

/* ---------- What is filled in ---------- */
// rows: more than one line. raised: it stands on the background and not on a card. on hears every change of the text.
function textField(label, { value = '', place = '', rows, secret, raised, small, on } = {}) {
  const i = el(rows ? 'textarea' : 'input', 'input' + (raised ? ' raised' : '') + (small ? ' low' : '')); if (rows) i.rows = rows; if (secret) { i.type = 'password'; i.autocomplete = 'off'; }
  i.value = value; i.placeholder = place; i.spellcheck = !!rows; if (label) i.setAttribute('aria-label', label); if (on) i.oninput = () => on(i.value); return i;
}
// options: [[value, words, disabled], ...]
function dropdown(label, options, now, fn, cls = '') {
  const s = el('select', ('input low ' + cls).trim()); s.setAttribute('aria-label', label);
  for (const [value, words, off] of options) { const o = new Option(words, value); o.disabled = !!off; s.append(o); }
  s.value = now ?? ''; s.onchange = () => fn(s.value); return s;
}
// A name, a line about it, and what is filled in.
function labelled(name, about, input) { const l = el('label', 'labelled'); l.append(el('b', '', name), ...(about ? [el('small', '', about)] : []), input); return l; }
// looking: it is busy finding something.
function searchField(label, place, value, looking, on) {
  const box = el('label', 'field'), i = el('input'); i.type = 'text'; i.placeholder = place; i.value = value; i.spellcheck = false; i.setAttribute('aria-label', label); i.oninput = () => on(i.value, box);
  box.append(looking ? alive() : icon('search'), i); return box;
}
// A line to write in, with the button that adds it. Enter does the same.
function addLine(place, fn, { label = place, word = 'Add' } = {}) {
  const row = el('form', 'addline'), b = button(word, null, { pic: 'plus', submit: true, disabled: true }), text = textField(label, { place, small: true, on: v => { b.disabled = !v.trim(); } }); text.spellcheck = false;
  row.onsubmit = e => { e.preventDefault(); if (text.value.trim()) fn(text.value.trim()); }; row.append(text, b); return row;
}

/* ---------- What is shown ---------- */
const lines = about => [about].flat().filter(Boolean).map(a => (a instanceof Node ? a : el('small', '', a)));
const cut = (text, cls = 'cut') => { const s = el('small', cls, text); s.title = text; return s; }; // one line, or two with 'two', and all of it as a tooltip
// A name with lines below it, in a card, and what can be done with it at the end.
function entry(name, about, ...end) { const row = el('div', 'entry'), info = el('div'), b = name instanceof Node ? name : el('b', '', name); info.append(b, ...lines(about)); row.append(info, ...end); return row; }
// The same without a card of its own, for the lists of settings. small: the line about it, to change it later.
function settingRow(name, about, ...end) { const row = el('div', 'may'), words = el('div'), small = lines(about ?? ''); if (!small.length && about != null) small.push(el('small')); words.append(name instanceof Node ? name : el('b', '', name), ...small); row.append(words, ...end); row.small = small[0]; return row; }
// It asks for something, so it stands out.
function askNote(name, about, ...buttons) { const n = settingRow(name, about, ...buttons); n.classList.add('asked'); return n; }
// A setting that folds out. set hears it at the press already, because the page can be drawn anew before the browser says so.
function fold(name, about, open, set, ...inside) {
  const box = el('details', 'may rules'), label = el('summary'), inner = el('div', 'inner'), small = el('small', '', about); label.append(el('b', '', name), small); inner.append(...inside); box.append(label, inner);
  box.open = open; label.addEventListener('click', () => set(!box.open)); box.ontoggle = () => { if (box.isConnected) set(box.open); }; box.small = small; box.inner = inner; return box;
}
// tone: '' for grey, 'good', 'own' in the colour of the app, or 'fits-now' for what is under way.
function tag(text, tone = '', pic, about) { const t = el('span', ('tag ' + tone).trim()); if (pic) t.append(icon(pic)); t.append(text); if (about) t.title = about; return t; }
// How something went, as a small round sign. state: 'done', 'failed', 'running' or nothing for not begun.
function mark(state, pic = { done: 'check', failed: 'close' }[state]) { const m = el('i', ('mark ' + (state || '')).trim()); if (pic) m.append(icon(pic)); return m; }
function bar(label, value, max) { const p = el('progress'); if (max) { p.max = max; p.value = value; } p.setAttribute('aria-label', label); return p; }
// How much is used of what starts anew after a while. windows: [{ name, used, title }], used in percent. limit: a line at the most it may be.
function usage(windows, limit) {
  const all = el('div', 'uses');
  for (const w of windows) {
    const u = el('span', 'use'), way = el('i'), fill = el('i', limit && w.used >= limit ? 'full' : ''); fill.style.width = Math.min(100, w.used) + '%'; way.append(fill);
    if (limit) { const most = el('em'); most.style.left = limit + '%'; way.append(most); } u.append(el('span', '', w.name), way, el('b', '', w.used + '%')); if (w.title) u.title = w.title; all.append(u);
  }
  return all;
}
// Code as people read it, with a button to copy it. extra: more buttons before that one. html: the text with its colours.
function codeBox(name, text, html, ...extra) {
  const box = el('div', 'code'), head = el('header'), copy = button('Copy', null, { cls: '' }), pre = el('pre'), code = el('code', '', text); copy.dataset.act = 'copy-code'; if (html) code.innerHTML = html;
  if (text.split('\n').some(l => l.length > 300)) pre.className = 'wrap'; // squeezed code would be one endless line
  head.append(el('span', '', name), ...extra, copy); pre.append(code); box.append(head, pre); return box;
}
// Grey cards in the shape of what is coming, with a line that says what is going on.
function loadingCards(words, n = 4) {
  const box = el('div', 'loading'), line = waitLine(words); line.setAttribute('role', 'status'); box.append(line);
  for (let i = 0; i < n; i++) { const c = el('div', 'ghost'); c.style.animationDelay = `${i * 0.12}s`; c.append(el('i'), el('i'), el('i')); box.append(c); }
  return box;
}
// Nothing here, and what one can do about it. actions: [[label, icon, function], ...]
function emptyState(pic, title, words, actions = []) {
  const box = el('div', 'nothing'); box.setAttribute('role', 'status'); box.append(icon(pic), el('b', '', title), el('p', '', words));
  if (actions.length) box.append(answers(...actions.map(([label, p, fn]) => button(label, fn, { pic: p })))); return box;
}

/* ---------- Windows ---------- */
// The top of a window: its name, a line below it, and the way out.
function windowHead(box, name, about) {
  const head = el('header'), words = el('div'), close = iconButton('close', 'Close', () => box.close()); close.classList.add('glass');
  words.append(el('h2', '', name)); if (about) words.append(el('p', 'quiet', about)); head.append(words, close); return head;
}
// A press outside closes it. One that began on text and ended outside is no press outside.
function closesOutside(box) { let out = false; box.addEventListener('pointerdown', e => { out = e.target === box; }); box.addEventListener('click', e => { if (out && e.target === box) box.close(); }); return box; }
// rest: what stands in it. A part with the class scroll is the part that scrolls.
function openWindow(box, name, about, ...rest) { box.replaceChildren(windowHead(box, name, about), ...rest); if (!box.open) box.showModal(); return box; }
