// The window for connectors with what they may do, and skills.
const box = closesOutside($('extras'));
$('open-extras').onclick = () => { X.found = null; X.tab = 'yours'; L.done = K.done = ''; box.showModal(); drawExtras(); };
const X = { open: new Set(), tab: 'yours', data: null, name: '', text: '', found: null, problem: '', skillProblem: '', busy: false };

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
  const body = el('div', 'scroll');
  const tabs = segment('Pages', [['yours', 'Yours'], ['browse', 'Browse'], ['make', 'Make your own']], X.tab, id => { X.tab = id; X.moved = true; drawExtras(); }); tabs.classList.add('pages');
  body.append(...(!d ? [loadingCards('Reading your connectors')] : X.tab === 'browse' ? browsePart(d) : X.tab === 'make' ? makePart() : [...connectorsPart(d), ...skillsPart(d), ...foldersPart(d), ...searchPart(d)]));
  openWindow(box, 'Connectors and skills', '', tabs, body);
  body.scrollTop = X.moved ? 0 : top; X.moved = false;
  const again = typing && box.querySelector(`[data-keep="${typing}"]`);
  if (again) { again.focus(); if (caret != null) again.setSelectionRange(caret, caret); }
}
// After each of these the window is drawn again, so it shows what came of it.
const redo = fn => async (...a) => { try { await fn(...a); } finally { drawExtras(); } };
const act = (text, fn, cls = 'chip') => { const b = button(text, null, { cls }); b.onclick = () => { working(b, DOING[text] || text); redo(fn)(); }; return b; };
const DOING = { 'Sign in': 'Waiting for your browser', 'Try again': 'Connecting', 'Try now': 'Trying', Add: 'Adding' };
const clearError = e => e.message.replace(/^Error invoking remote method '\w+': (\w*Error: )?/, '');

const STATE = { idle: 'Connects when it is needed', connecting: 'Connecting', 'sign-in': 'Needs you to sign in', off: 'Off' };
// Which tools of a connector RemAI need not ask about. Those of one that is not connected now are known only when they are allowed.
function permissions(c, allowed) {
  const yes = allowed.filter(k => k.startsWith(c.name + '/')), all = [...c.tools.map(t => [t.title, t.key, t.readOnly]), ...yes.filter(k => !c.tools.some(t => t.key === k)).map(k => [k.slice(c.name.length + 1).split('/')[0], k])]; if (c.own || !all.length) return null;
  const box = el('details', 'permissions'), rows = el('div', 'settings'); box.open = X.open.has(c.name); box.ontoggle = () => { if (box.isConnected) X.open[box.open ? 'add' : 'delete'](c.name); };
  rows.append(...all.map(([name, key, reads]) => settingRow(name, reads ? 'It says it only reads' : null, dropdown(`${c.name}, ${name}`, [['', 'Ask me first'], ['yes', 'Always allow']], yes.includes(key) ? 'yes' : '', redo(v => remai.allowTool(key, !!v))))));
  box.append(el('summary', '', yes.length ? `Permissions, ${fmt.n(yes.length)} always allowed` : 'Permissions, it asks first'), rows); return box;
}
function connectorsPart(d) {
  const out = [el('h3', '', 'Connectors'), el('p', 'quiet', 'Give the model tools from other apps and services. These are MCP servers, the same kind Claude uses. RemAI asks you before it uses one, except the Unreal one that comes with it.')];
  for (const c of d.connectors) {
    let state = el('small', c.state === 'failed' ? 'bad' : '', c.state === 'failed' ? `Did not connect: ${c.problem}` : c.state === 'ready' ? '' : STATE[c.state]);
    if (c.state === 'ready') state = el('small', '', `Connected, ${plural(c.tools.length, 'tool')}`);
    else if (c.state === 'connecting') state = waitLine('Connecting', 'small');
    const row = entry(c.name, [c.where, state]);
    if (c.state === 'sign-in') row.append(act('Sign in', () => remai.connect(c.name)));
    if (c.state === 'failed') row.append(act('Try again', () => remai.connect(c.name)));
    row.append(removeButton(`Remove ${c.name}`, redo(() => remai.removeConnector(c.name))), toggle(c.on, c.name, redo(on => remai.toggleConnector(c.name, on)))); const may = permissions(c, d.allowed); if (may) row.append(may);
    out.push(row);
  }
  if (!d.connectors.length) out.push(emptyState('plug', 'No connectors yet', 'Pick one from the library, or paste a setup below.', [['Browse connectors', 'search', () => browse('connectors')]]));
  out.push(X.found ? reviewCard() : addForm());
  return out;
}
const browse = kind => { X.tab = 'browse'; L.kind = kind; X.moved = true; drawExtras(); };
function addForm() {
  const form = el('form', 'add');
  const text = textField('Connector', { value: X.text, rows: 2, raised: true, place: 'Paste an https address, a command, or a connector setup made for Claude', on: v => { X.text = v; } }); text.dataset.keep = 'text'; text.spellcheck = false;
  const name = textField('Name', { value: X.name, raised: true, place: 'Name (optional)', on: v => { X.name = v; } }); name.dataset.keep = 'name';
  const line = el('div'); line.append(name, primary('Check', null, { submit: true }));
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
  const row = answers(act(X.busy ? 'Adding' : 'Add', async () => {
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
    const about = [cut(s.description, 'two')];
    if (s.own) about.push('Part of RemAI, always on');
    else if (d.projects.length) about.push(dropdown(`Where ${s.name} is used`, [['', 'In every chat'], ...d.projects.map(p => [p.id, `Only in chats about ${p.name}`])], s.home, redo(id => remai.skillHome(s.name, id)), 'where'));
    const row = entry(s.name, about, ...s.own ? [] : [removeButton(`Remove ${s.name}`, redo(() => remai.removeSkill(s.name))), toggle(s.on, s.name, redo(on => remai.toggleSkill(s.name, on)))]);
    out.push(row);
  }
  if (!d.skills.length) out.push(emptyState('book', 'No skills yet', 'Pick one from the library, or write one with a model on this PC.', [['Browse skills', 'search', () => browse('skills')]]));
  out.push(answers(act('Add a skill folder', async () => { X.skillProblem = ''; try { await remai.addSkill(); } catch (e) { X.skillProblem = clearError(e); } }), act('Open the skills folder', () => remai.openSkills())));
  if (X.skillProblem) out.push(el('p', 'bad', X.skillProblem));
  return out;
}

function foldersPart(d) {
  const out = [el('h3', '', 'Shared with Claude'), el('p', 'quiet', 'RemAI and Claude can both read these folders, except files that can hold passwords or keys. In your projects, jobs from Claude and your own chats can also change files without asking, unless you switch that off on the page of the project. You can undo every change. Pick a project under the message box, and your model works in it too.')];
  if (d.desktop?.there) out.push(entry('The Chat tab of Claude Desktop', d.desktop.on ? 'Connected. Name the project in the chat, such as "look in RemAI for MMO". It reads your messages when it next uses RemAI. It cannot be woken up from here.' : 'Its chats can then hand work to your models and read and answer your chats here. Close Claude Desktop completely and open it again after that.', d.desktop.on ? button('Disconnect', redo(() => remai.linkDesktop(false))) : edged('Connect', redo(() => remai.linkDesktop(true)))));
  for (const f of d.folders) out.push(entry(f.split(/[\\/]/).pop(), f, removeButton(`Stop sharing ${f}`, redo(() => remai.removeFolder(f)))));
  out.push(answers(act('Add a folder', () => remai.addFolder()), act('Open notes from Claude', () => remai.openNotes())));
  return out;
}

// One card, a line per service. The key field only opens when it is asked for.
const KEY_PAGE = { exa: 'https://dashboard.exa.ai/api-keys', tavily: 'https://app.tavily.com' };
function searchPart(d) {
  const may = entry('Chats may search the web', 'The model decides by itself when a question needs it. Under each search you can unfold who found it.',
    toggle(!S.defaults.noWeb, 'Chats may search the web', redo(async on => { S.defaults.noWeb = !on; await remai.settings({ noWeb: !on }); controls(); })));
  const card = el('div', 'services');
  for (const [i, s] of d.search.services.entries()) {
    const row = el('div', 'service'), info = el('div'), name = el('b', '', s.name), open = X.editing === s.id;
    row.dataset.state = !d.search.backup && i ? 'off' : s.until ? 'rest' : s.key || !s.needsKey ? 'ready' : 'off';
    name.append(tag(i ? 'Backup' : 'First')); const own = s.id === 'own', off = !own && !d.search.backup;
    info.append(name, el('small', '', off ? 'Switched off' : s.until ? `Paused until ${clock(s.until)}, ${s.why}` : own ? 'Ready. It needs no key or account' : s.key ? 'Ready' : s.needsKey ? 'Not set up' : 'Ready, with a small limit'));
    row.append(el('i', 'light'), info);
    if (s.until && !open) row.append(act('Try now', () => remai.searchAgain(s.id)));
    row.append(own ? button(d.search.backup ? 'Switch the backup off' : 'Switch the backup on', redo(() => remai.searchBackup(!d.search.backup)), { cls: 'btn plain' })
      : button(open ? 'Cancel' : s.key ? 'Change key' : 'Add key', async () => { X.editing = open ? '' : s.id; X.key = ''; await drawExtras(); box.querySelector('.keyform input')?.focus(); }, { cls: s.key || open ? 'btn plain' : 'btn primary' }));
    if (open) row.append(keyForm(s));
    card.append(row);
  }
  return [el('h3', '', 'Web search'), el('p', 'quiet', 'RemAI searches and reads pages in a hidden browser of its own, without your logins. When that finds nothing useful, the backup is asked. If all are out, the model answers from what it knows.'), may, card];
}
function keyForm(s) {
  const form = el('form', 'keyform'), save = primary('Save', null, { submit: true, disabled: !X.key?.trim() }), under = el('div', 'under');
  const key = textField(`${s.name} key`, { value: X.key || '', secret: true, place: s.key ? 'Paste the new key' : `Paste your ${s.name} key`, on: v => { X.key = v; save.disabled = !v.trim(); } }); key.dataset.keep = 'key';
  const line = el('div', 'keyline'); line.append(key, save);
  form.onsubmit = redo(async e => { e.preventDefault(); if (!key.value.trim()) return; await remai.searchKey(s.id, key.value); X.key = X.editing = ''; });
  const get = el('a', '', 'Get a free key'); get.href = KEY_PAGE[s.id]; get.target = '_blank';
  under.append(el('span', '', 'Saved encrypted on this PC.'), get);
  if (s.key) under.append(link('Remove key', redo(async () => { await remai.searchKey(s.id, ''); X.editing = ''; }), { cls: 'link drop' }));
  form.append(line, under);
  return form;
}

