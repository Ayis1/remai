// The window for connectors, skills and what is always allowed.
const box = $('extras');
$('open-extras').onclick = () => { X.found = null; X.tab = 'yours'; L.done = K.done = ''; box.showModal(); drawExtras(); };
box.onclick = e => { if (e.target === box) box.close(); };
const X = { tab: 'yours', data: null, name: '', text: '', found: null, problem: '', skillProblem: '', busy: false };

// Shows at once what is known, and again when the app has answered with something new.
async function drawExtras() {
  paintExtras();
  const turn = X.turn = (X.turn || 0) + 1, fresh = await remai.extras();
  if (turn !== X.turn) return;
  const news = JSON.stringify(fresh) !== JSON.stringify(X.data);
  X.data = fresh; S.connected = fresh.connectors.some(c => c.on); controls();
  if (news) paintExtras();
}
function paintExtras() {
  const d = X.data;
  if (!box.open) return;
  const typing = document.activeElement?.dataset.keep, caret = typing ? document.activeElement.selectionStart : null;
  const top = box.querySelector('.scroll')?.scrollTop || 0;
  const head = el('header');
  const close = el('button', 'icon glass'); close.append(icon('close')); close.setAttribute('aria-label', 'Close'); close.onclick = () => box.close();
  head.append(el('h2', '', 'Connectors and skills'), close);
  const body = el('div', 'scroll');
  const tabs = segment('Pages', [['yours', 'Yours'], ['browse', 'Browse'], ['make', 'Make your own']], X.tab, id => { X.tab = id; X.moved = true; drawExtras(); }); tabs.classList.add('pages');
  body.append(...(!d ? [loadingCards('Reading your connectors')] : X.tab === 'browse' ? browsePart(d) : X.tab === 'make' ? makePart() : [...connectorsPart(d), ...skillsPart(d), ...foldersPart(d), ...searchPart(d), ...allowedPart(d)]));
  box.replaceChildren(head, tabs, body);
  body.scrollTop = X.moved ? 0 : top; X.moved = false;
  const again = typing && box.querySelector(`[data-keep="${typing}"]`);
  if (again) { again.focus(); if (caret != null) again.setSelectionRange(caret, caret); }
}
const act = (text, fn, cls = 'chip') => { const b = el('button', cls, text); b.onclick = async () => { working(b, DOING[text] || text); try { await fn(); } finally { drawExtras(); } }; return b; };
const DOING = { 'Sign in': 'Waiting for your browser', 'Try again': 'Connecting', 'Try now': 'Trying', Add: 'Adding' };
function toggle(on, label, fn) {
  const b = el('button', 'switch'); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); b.setAttribute('aria-label', label);
  b.onclick = async () => { b.setAttribute('aria-checked', !on); await fn(!on); drawExtras(); };
  return b;
}
function removeButton(label, fn) {
  const b = iconButton('trash', label);
  b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.className = 'chip bad'; b.replaceChildren('Remove?'); return; } await fn(); drawExtras(); };
  return b;
}
const clearError = e => e.message.replace(/^Error invoking remote method '\w+': (\w*Error: )?/, '');

const STATE = { idle: 'Connects when it is needed', connecting: 'Connecting', 'sign-in': 'Needs you to sign in', off: 'Off' };
function connectorsPart(d) {
  const out = [el('h3', '', 'Connectors'), el('p', 'quiet', 'Give the model tools from other apps and services. These are MCP servers, the same kind Claude uses. RemAI asks you before it uses one, except the Unreal one that comes with it.')];
  for (const c of d.connectors) {
    const row = el('div', 'entry');
    const info = el('div');
    info.append(el('b', '', c.name), el('small', '', c.where));
    const state = el('small', c.state === 'failed' ? 'bad' : '', c.state === 'failed' ? `Did not connect: ${c.problem}` : c.state === 'ready' ? '' : STATE[c.state]);
    if (c.state === 'ready') {
      const t = el('details'); t.append(el('summary', '', `Connected, ${c.tools.length} ${c.tools.length === 1 ? 'tool' : 'tools'}`), el('small', '', c.tools.map(x => x.title).join(', ')));
      info.append(t);
    } else { if (c.state === 'connecting') { state.className = 'wait'; state.replaceChildren(alive(), el('span', '', 'Connecting')); } info.append(state); }
    row.append(info);
    if (c.state === 'sign-in') row.append(act('Sign in', () => remai.connect(c.name)));
    if (c.state === 'failed') row.append(act('Try again', () => remai.connect(c.name)));
    row.append(removeButton(`Remove ${c.name}`, () => remai.removeConnector(c.name)), toggle(c.on, c.name, on => remai.toggleConnector(c.name, on)));
    out.push(row);
  }
  if (!d.connectors.length) out.push(emptyState('plug', 'No connectors yet', 'Pick one from the library, or paste a setup below.', [['Browse connectors', 'search', () => browse('connectors')]]));
  out.push(X.found ? reviewCard() : addForm());
  return out;
}
const browse = kind => { X.tab = 'browse'; L.kind = kind; X.moved = true; drawExtras(); };
function addForm() {
  const form = el('form', 'add');
  const text = el('textarea'); text.dataset.keep = 'text'; text.rows = 2; text.spellcheck = false; text.value = X.text;
  text.placeholder = 'Paste an https address, a command, or a connector setup made for Claude'; text.setAttribute('aria-label', 'Connector');
  text.oninput = () => { X.text = text.value; };
  const name = el('input'); name.dataset.keep = 'name'; name.placeholder = 'Name (optional)'; name.value = X.name; name.oninput = () => { X.name = name.value; };
  const line = el('div'); line.append(name, el('button', 'btn primary', 'Check'));
  form.append(text, line);
  if (X.problem) form.append(el('p', 'bad', X.problem));
  form.onsubmit = async e => {
    e.preventDefault();
    X.problem = '';
    try { X.found = await remai.readConnector(X.name, X.text); if (!X.found.length) throw new Error('There is no connector in that.'); }
    catch (err) { X.found = null; X.problem = clearError(err); }
    drawExtras();
  };
  return form;
}
function reviewCard() {
  const card = el('div', 'ask');
  card.append(el('h4', '', `Add ${X.found.map(f => f.name).join(', ')}?`));
  for (const f of X.found) {
    card.append(el('p', '', f.command ? 'This runs a program on your PC with the same rights as you. It can read your files and use the internet. Only add it if you trust who made it:' : 'This sends what the model asks for to this address:'), el('pre', '', f.command || f.url));
    if (f.secrets.length) card.append(el('p', '', `It gets these settings from you: ${f.secrets.join(', ')}. They are saved encrypted on this PC.`));
  }
  const row = el('div', 'answers');
  row.append(act(X.busy ? 'Adding' : 'Add', async () => {
    X.busy = true;
    try { await remai.addConnector(X.name, X.text); X.name = X.text = ''; } catch (e) { X.problem = clearError(e); }
    X.found = null; X.busy = false;
  }, 'btn primary'), act('Cancel', async () => { X.found = null; }));
  if (X.busy) for (const b of row.children) b.disabled = true;
  card.append(row);
  return card;
}

function skillsPart(d) {
  const out = [el('h3', '', 'Skills'), el('p', 'quiet', 'Instructions the model reads when a task calls for them, in the same format as Claude skills. RemAI reads the text and never runs scripts that come with a skill.')];
  for (const s of [...d.skills].sort((a, b) => !!a.own - !!b.own)) {
    const row = el('div', 'entry'), info = el('div');
    const about = el('small', 'two', s.description); about.title = s.description;
    info.append(el('b', '', s.name), about);
    if (s.own) { info.append(el('small', '', 'Part of RemAI, always on')); }
    else if (d.projects.length) {
      const where = el('select', 'where'); where.setAttribute('aria-label', `Where ${s.name} is used`);
      where.append(new Option('In every chat', ''), ...d.projects.map(p => new Option(`Only in chats about ${p.name}`, p.id))); where.value = s.home;
      where.onchange = async () => { await remai.skillHome(s.name, where.value); drawExtras(); };
      info.append(where);
    }
    row.append(info, ...s.own ? [] : [removeButton(`Remove ${s.name}`, () => remai.removeSkill(s.name))], ...s.own ? [] : [toggle(s.on, s.name, on => remai.toggleSkill(s.name, on))]);
    out.push(row);
  }
  if (!d.skills.length) out.push(emptyState('book', 'No skills yet', 'Pick one from the library, or write one with a model on this PC.', [['Browse skills', 'search', () => browse('skills')]]));
  const line = el('div', 'answers');
  line.append(act('Add a skill folder', async () => { X.skillProblem = ''; try { await remai.addSkill(); } catch (e) { X.skillProblem = clearError(e); } }), act('Open the skills folder', () => remai.openSkills()));
  out.push(line);
  if (X.skillProblem) out.push(el('p', 'bad', X.skillProblem));
  return out;
}

function foldersPart(d) {
  const out = [el('h3', '', 'Shared with Claude'), el('p', 'quiet', 'RemAI and Claude can both read these folders, except files that can hold passwords or keys. In your projects, jobs from Claude and your own chats can also change files without asking, unless you switch that off on the page of the project. You can undo every change. Pick a project under the message box, and your model works in it too.')];
  for (const f of d.folders) {
    const row = el('div', 'entry'), info = el('div');
    info.append(el('b', '', f.split(/[\\/]/).pop()), el('small', '', f));
    row.append(info, removeButton(`Stop sharing ${f}`, () => remai.removeFolder(f)));
    out.push(row);
  }
  const line = el('div', 'answers');
  line.append(act('Add a folder', () => remai.addFolder()), act('Open notes from Claude', () => remai.openNotes()));
  out.push(line);
  return out;
}

// One card, a line per service. The key field only opens when it is asked for.
const KEY_PAGE = { exa: 'https://dashboard.exa.ai/api-keys', tavily: 'https://app.tavily.com' };
function searchPart(d) {
  const may = el('div', 'entry'), words = el('div'); words.append(el('b', '', 'Chats may search the web'), el('small', '', 'The model decides by itself when a question needs it. Under each search you can unfold who found it.'));
  may.append(words, toggle(!S.defaults.noWeb, 'Chats may search the web', async on => { S.defaults.noWeb = !on; await remai.settings({ noWeb: !on }); controls(); }));
  const card = el('div', 'services');
  for (const [i, s] of d.search.services.entries()) {
    const row = el('div', 'service'), info = el('div'), name = el('b', '', s.name), open = X.editing === s.id;
    row.dataset.state = !d.search.backup && i ? 'off' : s.until ? 'rest' : s.key || !s.needsKey ? 'ready' : 'off';
    name.append(el('span', 'role', i ? 'Backup' : 'First')); const own = s.id === 'own', off = !own && !d.search.backup;
    info.append(name, el('small', '', off ? 'Switched off' : s.until ? `Paused until ${clock(s.until)}, ${s.why}` : own ? 'Ready. It needs no key or account' : s.key ? 'Ready' : s.needsKey ? 'Not set up' : 'Ready, with a small limit'));
    row.append(el('i', 'light'), info);
    if (s.until && !open) row.append(act('Try now', () => remai.searchAgain(s.id)));
    const edit = el('button', s.key || open ? 'btn plain' : 'btn primary', open ? 'Cancel' : s.key ? 'Change key' : 'Add key');
    edit.onclick = async () => { X.editing = open ? '' : s.id; X.key = ''; await drawExtras(); box.querySelector('.keyline input')?.focus(); };
    if (own) { const b = el('button', 'btn plain', d.search.backup ? 'Switch the backup off' : 'Switch the backup on'); b.onclick = async () => { await remai.searchBackup(!d.search.backup); drawExtras(); }; row.append(b); } else row.append(edit);
    if (open) row.append(keyForm(s));
    card.append(row);
  }
  return [el('h3', '', 'Web search'), el('p', 'quiet', 'RemAI searches and reads pages in a hidden browser of its own, without your logins. When that finds nothing useful, the backup is asked. If all are out, the model answers from what it knows.'), may, card];
}
function keyForm(s) {
  const form = el('form', 'keyform'), line = el('div', 'keyline'), key = el('input'), save = el('button', 'btn primary', 'Save'), under = el('div', 'under');
  key.type = 'password'; key.autocomplete = 'off'; key.spellcheck = false; key.dataset.keep = 'key'; key.setAttribute('aria-label', `${s.name} key`);
  key.placeholder = s.key ? 'Paste the new key' : `Paste your ${s.name} key`; key.value = X.key || '';
  save.disabled = !key.value.trim();
  key.oninput = () => { X.key = key.value; save.disabled = !key.value.trim(); };
  form.onsubmit = async e => { e.preventDefault(); if (!key.value.trim()) return; await remai.searchKey(s.id, key.value); X.key = X.editing = ''; drawExtras(); };
  line.append(icon('key'), key, save);
  const get = el('a', '', 'Get a free key'); get.href = KEY_PAGE[s.id]; get.target = '_blank';
  under.append(el('span', '', 'Saved encrypted on this PC.'), get);
  if (s.key) { const gone = el('button', 'drop', 'Remove key'); gone.type = 'button'; gone.onclick = async () => { await remai.searchKey(s.id, ''); X.editing = ''; drawExtras(); }; under.append(gone); }
  form.append(line, under);
  return form;
}

function allowedPart(d) {
  if (!d.allowed.length) return [];
  return [el('h3', '', 'Always allowed'), ...d.allowed.map(key => {
    const [server, tool] = key.split('/');
    const row = el('div', 'entry'), info = el('div');
    info.append(el('b', '', tool), el('small', '', server));
    row.append(info, act('Ask again', () => remai.forget(key)));
    return row;
  })];
}
