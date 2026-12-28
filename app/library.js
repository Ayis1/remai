// The Browse and Make your own pages of the connectors and skills window.
const L = { kind: 'connectors', q: '', list: null, problem: '', turn: 0, sources: [], repo: 'anthropics/skills', skills: null, open: null, values: {}, busy: '', done: '' };
const K = { kind: 'connector', wish: '', url: '', key: '', draft: null, busy: false, problem: '', done: '' };
const said = e => clearError(e);
const keep = (input, name, get, set) => { input.dataset.keep = name; input.value = get(); input.oninput = () => set(input.value); return input; };
const segment = (label, options, now, pick) => {
  const box = el('div', 'segment'); box.setAttribute('role', 'tablist'); box.setAttribute('aria-label', label);
  for (const [id, word] of options) { const b = el('button', '', word); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', now === id); b.onclick = () => pick(id); box.append(b); }
  return box;
};

/* ---------- Browse ---------- */
let findWait;
async function findConnectors() {
  const turn = ++L.turn; L.problem = '';
  try { const l = await remai.findConnectors(L.q); if (turn !== L.turn) return; L.list = l; if (!l.length) L.problem = 'Nothing found.'; }
  catch { if (turn !== L.turn) return; L.list = []; L.problem = 'The library could not be reached. Check the internet connection.'; }
  drawExtras();
}
async function findSkills() {
  const turn = ++L.turn; L.problem = ''; L.skills = null; drawExtras();
  try { const l = await remai.findSkills(L.repo); if (turn !== L.turn) return; L.skills = l; if (!l.length) L.problem = 'There are no skills in that place.'; }
  catch (e) { if (turn !== L.turn) return; L.skills = []; L.problem = said(e); }
  drawExtras();
}
function browsePart(d) {
  const out = [segment('What to browse', [['connectors', 'Connectors'], ['skills', 'Skills']], L.kind, id => { L.kind = id; L.open = null; L.done = L.problem = ''; if (id === 'skills' && !L.skills) findSkills(); else drawExtras(); })];
  if (L.done) out.push(el('p', 'quiet good', L.done));
  if (L.kind === 'connectors') {
    if (!L.list && !L.problem) findConnectors();
    const field = el('label', 'field'), input = keep(el('input'), 'find', () => L.q, v => { L.q = v.trim(); clearTimeout(findWait); findWait = setTimeout(findConnectors, 350); });
    input.placeholder = 'Search, for example postgres or calendar'; input.setAttribute('aria-label', 'Search connectors'); input.spellcheck = false;
    field.append(icon('search'), input); out.push(field);
    out.push(el('p', 'quiet', L.q ? 'From the official MCP registry. Anyone can publish there, so look at who made it.' : 'Run by the services themselves. Search to find thousands more.'));
    if (!L.list) out.push(el('p', 'quiet', 'Looking.'));
    for (const e of L.list || []) out.push(foundConnector(e, d));
  } else {
    if (!L.skills && !L.problem) { L.skills = undefined; }
    const places = el('div', 'places');
    for (const s of L.sources) { const b = el('button', 'chip', s.repo.split('/')[0]); b.setAttribute('aria-pressed', L.repo === s.repo); b.title = `github.com/${s.repo}. ${s.about}`; b.onclick = () => { L.repo = s.repo; findSkills(); }; places.append(b); }
    const form = el('form', 'inline'), input = keep(el('input'), 'repo', () => L.typed || '', v => { L.typed = v; });
    input.placeholder = 'Or paste a GitHub address'; input.setAttribute('aria-label', 'GitHub address with skills'); input.spellcheck = false;
    form.append(input, el('button', 'chip', 'Look')); form.onsubmit = e => { e.preventDefault(); if (L.typed?.trim()) { L.repo = L.typed.trim(); findSkills(); } };
    out.push(places, form, el('p', 'quiet', (L.sources.find(s => s.repo === L.repo)?.about || `From ${L.repo}`) + '. RemAI reads the instructions and never runs scripts.'));
    if (L.skills === null) out.push(el('p', 'quiet', 'Looking.'));
    for (const s of L.skills || []) {
      const row = el('div', 'entry'), info = el('div'), about = el('small', 'two', s.about), have = d.skills.some(x => x.name === s.name); about.title = s.about;
      info.append(el('b', '', s.name), about);
      if (s.scripts) info.append(el('small', 'fit mid', 'Leans on scripts, so only the written part helps here'));
      const b = el('button', have ? 'btn plain' : 'btn primary', have ? 'Added' : L.busy === s.name ? 'Adding' : 'Add'); b.disabled = have || !!L.busy;
      b.onclick = async () => { L.busy = s.name; L.problem = L.done = ''; drawExtras(); try { await remai.fetchSkill(s.repo, s.dir); L.done = `${s.name} is ready. The model reads it when a task fits.`; } catch (e) { L.problem = said(e); } L.busy = ''; drawExtras(); };
      row.append(info, b); out.push(row);
    }
  }
  if (L.problem && !L.open) out.push(el('p', 'bad', L.problem));
  return out;
}
function foundConnector(e, d) {
  const have = d.connectors.some(c => c.where === e.url || c.where === e.command), open = L.open === e.id;
  const row = el('div', 'entry'), info = el('div'), name = el('b', '', e.title);
  if (e.known) name.append(el('span', 'role', 'Official'));
  info.append(name, el('small', 'two', e.about), el('small', '', [`by ${e.by}`, e.url ? 'online' : 'runs on this PC', e.sign && 'you sign in', e.needs.some(n => n.required) && 'needs a key or setting'].filter(Boolean).join(' · ')));
  const b = el('button', have || open ? 'btn plain' : 'btn primary', have ? 'Added' : open ? 'Cancel' : 'Add'); b.disabled = have;
  b.onclick = () => { L.open = open ? null : e.id; L.values = {}; L.problem = L.done = ''; drawExtras(); };
  row.append(info, b);
  if (!open || have) return row;
  const form = el('form', 'details');
  form.append(el('p', '', e.url ? 'This sends what the model asks for to this address:' : 'This downloads and runs a program on your PC with the same rights as you. It can read your files and use the internet. Only add it if you trust who made it:'), el('pre', '', e.url || e.command));
  const wanted = [...e.needs].sort((a, b) => b.required - a.required), shown = L.all ? wanted : wanted.filter(n => n.required || n.secret);
  for (const [i, n] of shown.entries()) {
    const line = el('label'), input = keep(el('input'), 'need' + i, () => L.values[n.name] ?? '', v => { L.values[n.name] = v; });
    if (n.secret) { input.type = 'password'; input.autocomplete = 'off'; } input.placeholder = n.preset || (n.required ? 'Needed' : 'Optional'); input.spellcheck = false;
    line.append(el('b', '', n.name), n.about ? el('small', '', n.about) : '', input); form.append(line);
  }
  if (e.needs.length) form.append(el('p', 'quiet', 'Saved encrypted on this PC.'));
  const line = el('div', 'answers'), add = el('button', 'btn primary', L.busy === e.id ? 'Connecting' : 'Add connector'); add.disabled = !!L.busy; line.append(add);
  if (shown.length < wanted.length) { const more = el('button', 'chip', plural(wanted.length - shown.length, 'more setting')); more.type = 'button'; more.onclick = () => { L.all = true; drawExtras(); }; line.append(more); }
  if (e.site) { const a = el('a', '', 'Read about it'); a.href = e.site; a.target = '_blank'; line.append(a); }
  form.append(line);
  if (L.problem) form.append(el('p', 'bad', L.problem));
  form.onsubmit = async ev => {
    ev.preventDefault(); L.busy = e.id; L.problem = ''; drawExtras();
    try { await remai.addFound(e, e.name, L.values); L.open = null; L.done = `${e.title} is added. How it connected stands under Yours.`; } catch (err) { L.problem = said(err); }
    L.busy = ''; L.values = {}; drawExtras();
  };
  row.append(form);
  return row;
}

/* ---------- Make your own ---------- */
function makePart() {
  const out = [segment('What to make', [['connector', 'Connector'], ['skill', 'Skill']], K.kind, id => { Object.assign(K, { kind: id, draft: null, problem: '', done: '' }); drawExtras(); })];
  if (K.done) out.push(el('p', 'quiet good', K.done));
  out.push(el('p', 'quiet', K.kind === 'skill' ? 'A skill is a set of instructions the model reads when a task calls for them. Say what it should be good at and a model on this PC writes a first version, or write it yourself.'
    : 'A connector lets the model use a service on the web. Say what you want to do with it and a model on this PC drafts the requests. You check them before anything is saved. It is a list of requests, never a program.'));
  if (K.draft) return [...out, K.kind === 'skill' ? skillForm() : connectorForm()];
  const form = el('form', 'add'), wish = keep(el('textarea'), 'wish', () => K.wish, v => { K.wish = v; });
  wish.rows = 3; wish.placeholder = K.kind === 'skill' ? 'For example: review Unreal C++ for null pointers and missing UPROPERTY' : 'For example: look up the weather for a place with open-meteo.com'; wish.setAttribute('aria-label', 'What should it do');
  form.append(wish);
  if (K.kind === 'connector') { const url = keep(el('input'), 'docs', () => K.url, v => { K.url = v; }); url.placeholder = 'Address of the documentation, for a much better draft'; url.setAttribute('aria-label', 'Address of the documentation'); url.spellcheck = false; form.append(url); }
  const line = el('div'), model = S.defaults.codeModel && S.models.some(m => m.name === S.defaults.codeModel) ? S.defaults.codeModel : S.model;
  const go = el('button', 'btn primary', K.busy ? 'Writing' : 'Write a draft'); go.disabled = K.busy || !model;
  const own = el('button', 'chip', K.busy ? 'Stop' : 'Start empty'); own.type = 'button';
  own.onclick = () => { if (K.busy) return remai.stopDraft(); K.draft = K.kind === 'skill' ? { name: '', description: '', instructions: '' } : { name: '', about: '', base: 'https://', keyIn: 'none', keyName: '', keyStart: '', tools: [{ name: '', about: '', method: 'GET', path: '/', inputs: [] }] }; K.problem = ''; drawExtras(); };
  line.append(go, own);
  if (K.busy) { const w = el('span', 'wait'); w.append(alive(), el('span', '', `${model} is writing`)); line.append(w); }
  form.append(line);
  form.onsubmit = async e => {
    e.preventDefault(); if (!K.wish.trim()) return;
    K.busy = true; K.problem = K.done = ''; drawExtras();
    try { K.draft = await remai.draft({ kind: K.kind, wish: K.wish, url: K.kind === 'connector' ? K.url.trim() : '', model }); } catch (err) { K.problem = /abort/i.test(err.message) ? '' : said(err); }
    K.busy = false; drawExtras();
  };
  out.push(form); if (K.problem) out.push(el('p', 'bad', K.problem));
  return out;
}
const field = (label, input) => { const l = el('label'); l.append(el('b', '', label), input); return l; };
const bind = (o, key, name, tag = 'input') => { const i = keep(el(tag), name, () => o[key] ?? '', v => { o[key] = v; }); i.spellcheck = tag === 'textarea'; return i; };
const choice = (o, key, options) => { const s = el('select'); s.append(...options.map(([v, t]) => new Option(t, v))); s.value = o[key]; s.onchange = () => { o[key] = s.value; drawExtras(); }; return s; };
function finish(form, word, save) {
  const line = el('div', 'answers'), back = el('button', 'chip', 'Back'); back.type = 'button'; back.onclick = () => { K.draft = null; K.problem = ''; drawExtras(); };
  const b = el('button', 'btn primary', word); line.append(b, back); form.append(line);
  if (K.problem) form.append(el('p', 'bad', K.problem));
  form.onsubmit = async e => { e.preventDefault(); b.disabled = true; K.problem = ''; try { K.done = await save(); Object.assign(K, { draft: null, wish: '', url: '', key: '' }); } catch (err) { K.problem = said(err); } drawExtras(); };
  return form;
}
function skillForm() {
  const d = K.draft, form = el('form', 'details entry'), text = bind(d, 'instructions', 'instructions', 'textarea'); text.rows = 14;
  const about = bind(d, 'description', 'description', 'textarea'); about.rows = 3;
  form.append(field('Name', bind(d, 'name', 'skillname')), field('When to use it', about), field('Instructions', text));
  return finish(form, 'Save skill', async () => `${await remai.makeSkill(d)} is saved and switched on.`);
}
function connectorForm() {
  const d = K.draft, form = el('form', 'details entry');
  let host = d.base; try { host = new URL(d.base).host; } catch { /* still being typed */ }
  form.append(el('p', 'quiet', 'A model can be wrong about how a service works, so compare this with its documentation.'), field('Name', bind(d, 'name', 'cname')), field('Address of the service', bind(d, 'base', 'cbase')),
    field('Key', choice(d, 'keyIn', [['none', 'It needs no key'], ['header', 'Sent in a header'], ['query', 'Sent in the address']])));
  if (d.keyIn !== 'none') {
    form.append(field('What the service calls the key', bind(d, 'keyName', 'ckey')));
    if (d.keyIn === 'header') form.append(field('What stands before the key', bind(d, 'keyStart', 'cstart')));
    const key = bind(K, 'key', 'csecret'); key.type = 'password'; key.autocomplete = 'off'; key.placeholder = 'Paste your key';
    form.append(field('Your key', key), el('p', 'quiet', `Saved encrypted on this PC and sent only to ${host}.`));
  }
  d.tools.forEach((t, i) => {
    const box = el('fieldset'), top = el('div', 'request'), gone = iconButton('trash', 'Leave this request out'); gone.type = 'button'; gone.onclick = () => { d.tools.splice(i, 1); drawExtras(); };
    const path = bind(t, 'path', `path${i}`), name = bind(t, 'name', `tool${i}`); path.setAttribute('aria-label', 'Path'); name.setAttribute('aria-label', 'Name of the request'); name.placeholder = 'Name, such as find_place';
    top.append(choice(t, 'method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => [m, m])), path, gone);
    const about = bind(t, 'about', `about${i}`); about.setAttribute('aria-label', 'What it does'); about.placeholder = 'What it does';
    const inputs = el('div', 'inputs');
    t.inputs.forEach((x, j) => { const line = el('div'), n = bind(x, 'name', `in${i}-${j}`), a = bind(x, 'about', `ia${i}-${j}`), drop = iconButton('close', 'Remove this input'); n.setAttribute('aria-label', 'Input'); a.setAttribute('aria-label', 'What the input is'); a.placeholder = 'What it is'; drop.type = 'button'; drop.onclick = () => { t.inputs.splice(j, 1); drawExtras(); }; line.append(n, choice(x, 'place', [['query', 'in the address'], ['path', 'in the path'], ['body', 'in the message']]), a, drop); inputs.append(line); });
    const more = el('button', 'chip', 'Add an input'); more.type = 'button'; more.onclick = () => { t.inputs.push({ name: '', about: '', type: 'string', place: 'query', required: false }); drawExtras(); };
    box.append(name, top, about, inputs, more); form.append(box);
  });
  const more = el('button', 'chip', 'Add a request'); more.type = 'button'; more.onclick = () => { d.tools.push({ name: '', about: '', method: 'GET', path: '/', inputs: [] }); drawExtras(); };
  form.append(more);
  return finish(form, 'Save connector', async () => { const name = d.name; await remai.makeConnector(d, K.key); return `${name} is saved. RemAI asks you before it uses it.`; });
}
remai.skillSources().then(l => { L.sources = l; });
