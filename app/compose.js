// What stands around the message box: files and pictures for the model, saved
// prompts that open with a slash, and the way back to an earlier point.

/* ---------- Files and pictures ---------- */
const attached = () => S.held.get(S.id) || [];
const setHeld = (id, list) => { if (list.length) S.held.set(id, list); else S.held.delete(id); if (id === S.id) { drawHeld(); controls(); } };
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }
async function attach(files) {
  const id = S.id, wrong = []; notice('');
  for (const f of files) {
    const mark = { name: f.name || 'Picture', reading: true }; setHeld(id, [...S.held.get(id) || [], mark]);
    const swap = to => setHeld(id, (S.held.get(id) || []).flatMap(x => (x === mark ? to : [x])));
    try {
      if ((S.held.get(id) || []).filter(x => x.data).length >= 6 && /^image\//.test(f.type)) throw new Error('A message can have 6 pictures.');
      if (f.size > 40e6) throw new Error(`${mark.name} is too big.`);
      swap([await remai.attach(mark.name, new Uint8Array(await f.arrayBuffer()))]);
    } catch (e) { swap([]); wrong.push(e.name === 'NotFoundError' || e.name === 'NotReadableError' ? `${mark.name} is a folder or cannot be opened.` : clearError(e)); }
  }
  if (wrong.length) notice([...new Set(wrong)].join(' '));
}
function drawHeld() {
  const list = attached(), blind = list.some(x => x.data) && S.model && S.models.find(m => m.name === S.model)?.sees === false;
  $('held').hidden = !list.length;
  $('held').replaceChildren(...list.map(x => {
    const n = el('span', 'one' + (x.data ? ' picture' : '')); if (x.reading) n.append(alive()); else if (x.data) { const i = el('img'); i.alt = x.name; i.src = 'data:image/jpeg;base64,' + x.data; n.append(i); }
    n.append(el('b', '', x.name)); if (x.text) n.append(el('small', '', `about ${fmt.n(Math.round(x.text.length / 3.2))} tokens`)); n.title = x.name;
    const off = iconButton('close', `Take out ${x.name}`); delete off.dataset.act; off.onclick = () => { setHeld(S.id, attached().filter(y => y !== x)); $('input').focus(); }; n.append(off); return n;
  }), ...(blind ? [el('small', 'bad', `${S.model} cannot see pictures. Pick a model that can.`)] : []));
}
$('attach').onclick = () => $('files').click();
$('files').onchange = async () => { const list = [...$('files').files]; await attach(list); $('files').value = ''; $('input').focus(); };
$('input').addEventListener('paste', e => { const files = [...e.clipboardData.files]; if (!files.length || e.clipboardData.getData('text/plain')) return; e.preventDefault(); attach(files.map(f => (/^image\.png$/.test(f.name) ? new File([f], `Pasted ${clock(Date.now()).replace(/:/g, '.')}.png`, { type: f.type }) : f))); });
{ // Dropped anywhere on the window
  const has = e => e.dataTransfer?.types.includes('Files'), able = () => !$('dock').hidden && !document.querySelector('dialog[open]'); let deep = 0; const off = () => { deep = 0; $('composer').classList.remove('drop'); };
  addEventListener('dragenter', e => { if (has(e)) { deep++; if (able()) $('composer').classList.add('drop'); } }); addEventListener('dragleave', e => { if (has(e) && --deep <= 0) off(); });
  addEventListener('dragover', e => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = able() ? 'copy' : 'none'; } }); addEventListener('drop', e => { if (!has(e)) return; e.preventDefault(); off(); if (able()) { attach([...e.dataTransfer.files]); $('input').focus(); } });
}

/* ---------- Your own shortcuts: /name puts a saved prompt in ---------- */
const STARTERS = [
  { name: 'explain', text: 'Explain this in plain words, for somebody who knows programming but not this code. Start with what it is for, then how it works, then what is easy to get wrong.\n\n{details}' },
  { name: 'review', text: 'Look for real faults in this: wrong results, crashes, forgotten cases. For each one say where it is, when it goes wrong, and how to fix it. Leave out matters of taste. When you find nothing, say so.\n\n{details}' },
  { name: 'shorter', text: 'Write this shorter and plainer, without losing a fact. Keep my way of writing.\n\n{details}' }
];
const prompts = () => S.prompts || STARTERS;
// The message as the model gets it. Details go where {details} stands, or behind the text.
function filled(text) {
  const m = /^\/(\S+)\s*([^]*)$/.exec(text.trim()), p = m && prompts().find(p => p.name === m[1].toLowerCase()); if (!p) return text;
  return (p.text.includes('{details}') ? p.text.split('{details}').join(m[2]) : `${p.text}\n\n${m[2]}`).trim();
}
function drawSlash() {
  const menu = $('slash'), m = /^\/(\S*)$/.exec($('input').value), list = m ? prompts().filter(p => p.name.startsWith(m[1].toLowerCase())) : [];
  menu.hidden = !m || (!list.length && !!m[1]); if (menu.hidden) return;
  const row = (words, small, fn) => { const b = el('button'), s = el('span'); s.append(el('b', '', words), el('small', '', small)); b.append(s); b.onmousedown = e => e.preventDefault(); b.onclick = e => { e.stopPropagation(); fn(); }; return b; };
  menu.replaceChildren(...list.map(p => row('/' + p.name, p.text.replace(/\s+/g, ' ').replace('{details}', '…'), () => { $('input').value = `/${p.name} `; menu.hidden = true; grow(); controls(); $('input').focus(); })), el('hr'), row('Change your shortcuts', 'Add, change or remove one', () => { menu.hidden = true; $('input').value = ''; controls(); openPrompts(); }));
  menu.querySelector('button').classList.add('at');
}
$('input').addEventListener('input', drawSlash); $('input').addEventListener('blur', () => { $('slash').hidden = true; });
$('input').addEventListener('keydown', e => {
  const menu = $('slash'); if (menu.hidden) return; const all = [...menu.querySelectorAll('button')], at = all.findIndex(b => b.classList.contains('at'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { all[at].classList.remove('at'); const next = all.at((at + (e.key === 'ArrowDown' ? 1 : -1)) % all.length); next.classList.add('at'); next.scrollIntoView({ block: 'nearest' }); }
  else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') all[at].click(); else if (e.key === 'Escape') menu.hidden = true; else return;
  e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
}, true);

const book = $('prompts'); book.onclick = e => { if (e.target === book) book.close(); }; book.onclose = () => $('input').focus();
function openPrompts() { book.showModal(); drawPrompts(null); }
// at: the one that is being changed, or -1 for a new one.
function drawPrompts(at) {
  const head = el('header'), close = el('button', 'icon glass'), body = el('div', 'scroll'), list = prompts(); close.append(icon('close')); close.setAttribute('aria-label', 'Close'); close.onclick = () => book.close(); head.append(el('h2', '', 'Your shortcuts'), close);
  const store = async next => { S.prompts = next; await remai.settings({ prompts: next }); drawPrompts(null); };
  const form = (p, i) => {
    const f = el('form', 'details entry'), name = el('input'), text = el('textarea'), row = el('div', 'answers'), wrong = el('p', 'bad'), label = (t, small, n) => { const l = el('label'); l.append(el('span', '', t), ...(small ? [el('small', '', small)] : []), n); return l; };
    name.value = p.name; name.placeholder = 'explain'; name.spellcheck = false; text.value = p.text; text.rows = 6; text.placeholder = 'Explain this in plain words:\n\n{details}';
    const save = el('button', 'btn primary', 'Save'), no = el('button', 'btn edged', 'Cancel'); no.type = 'button'; no.onclick = () => drawPrompts(null); row.append(save, no);
    f.append(label('Name', '', name), label('What it says', '{details} is where the rest of your message goes. Without it, that comes last.', text), wrong, row);
    f.onsubmit = e => { e.preventDefault(); const n = name.value.trim().replace(/^\//, '').toLowerCase().replace(/\s+/g, '-'); wrong.textContent = !n ? 'Give it a name.' : !text.value.trim() ? 'Write what it says.' : list.some((x, k) => x.name === n && k !== i) ? `There is already one called /${n}.` : ''; if (!wrong.textContent) store(i < 0 ? [...list, { name: n, text: text.value.trim() }] : list.map((x, k) => (k === i ? { name: n, text: text.value.trim() } : x))); };
    setTimeout(() => name.focus()); return f;
  };
  body.append(el('p', 'quiet', 'Write / in a message to use one. What the model gets is the whole text, and you see it in the chat.'));
  for (const [i, p] of list.entries()) {
    if (at === i) { body.append(form(p, i)); continue; }
    const row = el('div', 'entry'), info = el('div'), edit = el('button', 'chip', 'Change'), off = iconButton('trash', `Remove /${p.name}`); info.append(el('b', '', '/' + p.name), el('small', 'cut', p.text.replace(/\s+/g, ' ')));
    edit.onclick = () => drawPrompts(i); off.onclick = () => { if (!off.dataset.sure) { off.dataset.sure = 1; off.className = 'chip bad'; off.replaceChildren('Remove?'); return; } store(list.filter(x => x !== p)); }; row.append(info, edit, off); body.append(row);
  }
  if (at === -1) body.append(form({ name: '', text: '' }, -1)); else { const add = el('button', 'chip', 'New shortcut'); add.onclick = () => drawPrompts(-1); body.append(add); }
  book.replaceChildren(head, body);
}

/* ---------- Going back ---------- */
const changedIn = messages => [...new Set(messages.flatMap(m => m.parts || []).filter(p => p.changes && !p.undone).flatMap(p => p.changes.filter(f => !f.undone).map(f => f.path)))];
const stayed = list => { if (list?.length) notice(`${list.map(f => f.split(/[\\/]/).pop()).join(', ')} ${list.length > 1 ? 'were' : 'was'} changed by somebody else since, so ${list.length > 1 ? 'they stay as they are' : 'it stays as it is'}.`); };
async function goBack(i, m, row, anchor) {
  if (S.busy.has(S.id)) return; const files = changedIn(S.chat.messages.slice(i)), id = S.id;
  const go = async too => { $('ctx').hidden = true; const c = await remai.back({ id, index: i, files: too }); if (!c || S.id !== id) return; S.chat = c; notice(''); if (!$('input').value.trim()) $('input').value = m.content; showChat(); grow(); stayed(c.left.stay); $('input').focus(); };
  if (!files.length) return go(false);
  const both = el('button'), only = el('button'); both.append(icon('undo'), `Chat and ${plural(files.length, 'file')}`); both.title = files.join('\n'); both.onclick = () => go(true); only.append(icon('before'), 'Only the chat'); only.onclick = () => go(false); showMenu(row, anchor, both, only);
}
// Stands where the rest of the chat was, until the next message.
function leftNode(left) {
  const n = el('div', 'leftover'), b = el('button', 'chip'), done = left.messages.flatMap(m => m.parts || []).filter(p => p.kind === 'tool' && p.type === 'connector' && p.status === 'done'); b.append(icon('retry'), 'Put it back');
  const files = new Set(left.files.map(f => f.path)).size; n.append(el('span', '', `You went back. ${plural(left.messages.length, 'message')}${files ? ` and ${plural(files, 'file')}` : ''} taken back.${done.length ? ' What connectors did stays done.' : ''}`), b);
  b.onclick = async () => { const c = await remai.forward({ id: S.id }); if (!c) return; S.chat = c; notice(''); showChat(); stayed(c.stay); }; return n;
}

/* ---------- Saving a chat or a job as a file ---------- */
$('save').onclick = e => {
  e.stopPropagation(); if (!$('ctx').hidden) { $('ctx').hidden = true; return; }
  const one = (kind, words, small) => { const b = el('button'), s = el('span'); s.append(el('span', '', words), el('br'), el('small', '', small)); b.append(s); b.onclick = async () => { $('ctx').hidden = true; try { if (await remai.save(S.id, kind)) { const old = [...$('save').childNodes]; $('save').replaceChildren(icon('check')); setTimeout(() => $('save').replaceChildren(...old), 1500); } } catch (err) { notice(clearError(err)); } }; return b; };
  showMenu($('save'), $('save'), one('md', 'Save as Markdown', 'To read, or to paste'), one('json', 'Save as JSON', 'With everything in it'));
};
