// The Browse and Make your own pages of the connectors and skills window.
const L = { kind: 'connectors', q: '', sq: '', list: null, problem: '', down: '', looking: false, turn: 0, sources: [], repo: 'all', skills: null, repos: [], open: null, values: {}, busy: '', done: '' };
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
const reach = 'Check the internet connection and try again.';
async function findConnectors() {
  const turn = ++L.turn; L.problem = ''; L.looking = true; drawExtras();
  try { const l = await remai.findConnectors(L.q); if (turn !== L.turn) return; L.list = l; L.down = ''; }
  catch { if (turn !== L.turn) return; L.list = []; L.down = reach; }
  L.looking = false; drawExtras();
}
// One place, or all known places together when `repo` is 'all'.
async function findSkills() {
  const turn = ++L.turn; L.problem = L.down = ''; L.skills = null; L.looking = true; drawExtras();
  const from = L.repo === 'all' ? L.sources.map(s => s.repo) : [L.repo];
  const got = await Promise.allSettled(from.map(r => remai.findSkills(r)));
  if (turn !== L.turn) return;
  L.skills = got.flatMap(g => g.value || []); L.looking = false;
  if (got.every(g => g.reason)) L.down = said(got[0].reason);
  drawExtras();
}
async function findRepos() { // more places on GitHub, for what the known ones do not have
  const turn = L.repoTurn = (L.repoTurn || 0) + 1, q = L.sq; L.repos = null; L.reposDown = '';
  if (q.length < 3) { L.repos = []; return drawExtras(); }
  drawExtras();
  let l = []; try { l = await remai.findSkillRepos(q); } catch (e) { L.reposDown = said(e); }
  if (turn === L.repoTurn) { L.repos = l; drawExtras(); }
}
const lookIn = repo => { Object.assign(L, { repo, sq: '', repos: [] }); findSkills(); };
function browsePart(d) {
  const out = [segment('What to browse', [['connectors', 'Connectors'], ['skills', 'Skills']], L.kind, id => { L.kind = id; L.open = null; L.done = L.problem = ''; L.looking = false; L.turn++; drawExtras(); })];
  if (L.done) out.push(el('p', 'quiet good', L.done));
  if (L.kind === 'connectors') {
    if (!L.list && !L.looking) { L.looking = true; setTimeout(findConnectors); }
    if (!L.near) { L.near = { unreal: [], claude: [] }; remai.nearby().then(n => { L.near = n; paintExtras(); }); }
    const field = el('label', 'field' + (L.looking ? ' looking' : '')), input = keep(el('input'), 'find', () => L.q, v => { L.q = v.trim(); L.looking = true; L.turn++; clearTimeout(findWait); findWait = setTimeout(findConnectors, 350); paintExtras(); });
    input.placeholder = 'Search, for example postgres or calendar'; input.setAttribute('aria-label', 'Search connectors'); input.spellcheck = false;
    field.append(L.looking ? alive() : icon('search'), input); out.push(field, ...nearbyPart(d));
    if (L.looking) out.push(loadingCards(L.q ? `Looking for ${L.q} in the MCP registry` : 'Fetching the list'));
    else if (L.down) out.push(emptyState('globe', 'The library could not be reached', L.down, [['Try again', 'retry', findConnectors]]));
    else if (!L.list?.length) out.push(emptyState('search', `No connector found for “${L.q}”`, 'Try a shorter or different word. It may also exist as a skill, or you can make a connector yourself.', [
      ['Look in skills', 'book', () => { L.kind = 'skills'; L.sq = L.q; L.repo = 'all'; findSkills(); findRepos(); }], ['Make your own', 'plus', () => { X.tab = 'make'; K.kind = 'connector'; K.wish = L.q; X.moved = true; drawExtras(); }]]));
    else { out.push(el('p', 'quiet', L.q ? 'From the official MCP registry. Anyone can publish there, so look at who made it.' : 'Run by the services themselves. Search to find thousands more.'), ...L.list.map(e => foundConnector(e, d))); }
  } else {
    if (!L.skills && !L.looking) { L.looking = true; setTimeout(findSkills); }
    const look = v => /\/|github\.com/.test(v);
    const field = el('label', 'field'), input = keep(el('input'), 'skill', () => L.sq, v => {
      L.sq = v.trim(); L.repos = null; L.repoTurn = (L.repoTurn || 0) + 1; clearTimeout(findWait);
      findWait = setTimeout(() => { if (look(L.sq)) lookIn(L.sq); else findRepos(); }, look(L.sq) ? 900 : 500); paintExtras();
    });
    input.placeholder = 'Search skills, or paste a GitHub address'; input.setAttribute('aria-label', 'Search skills'); input.spellcheck = false;
    field.append(L.looking || L.sq && !L.repos ? alive() : icon('search'), input);
    const places = el('div', 'places');
    for (const s of [{ repo: 'all', about: 'Every place in this row' }, ...L.sources, ...(L.repo !== 'all' && !L.sources.some(s => s.repo === L.repo) ? [{ repo: L.repo, about: '' }] : [])]) {
      const b = el('button', 'chip', s.repo === 'all' ? 'All' : s.repo.replace(/^https?:\/\/github\.com\//, '').split('/')[L.sources.includes(s) ? 0 : 1] || s.repo); b.setAttribute('aria-pressed', L.repo === s.repo); b.title = s.about; b.onclick = () => { L.repo = s.repo; findSkills(); }; places.append(b);
    }
    out.push(field, places);
    const low = L.sq.toLowerCase(), hits = (L.skills || []).filter(s => `${s.name} ${s.about}`.toLowerCase().includes(low)).sort((a, b) => b.name.includes(low) - a.name.includes(low));
    if (L.looking) out.push(loadingCards(L.repo === 'all' ? 'Reading the skills in every place' : `Reading the skills in ${L.repo}`));
    else if (L.down) out.push(emptyState('globe', 'The skills could not be read', L.down, [['Try again', 'retry', findSkills], ...(L.repo === 'all' ? [] : [['Back to all', 'before', () => lookIn('all')]])]));
    else {
      if (hits.length) out.push(el('p', 'quiet', 'RemAI reads the instructions of a skill and never runs scripts that come with it.'), ...hits.map(s => foundSkill(s, d)));
      if (low && !L.repos) out.push(loadingCards(`Looking for ${L.sq} on GitHub`, 2));
      else if (low && L.repos.length) out.push(el('h3', '', 'On GitHub'), el('p', 'quiet', 'Anyone can publish there. Stars say how many people saved it, not that it is safe.'), ...L.repos.map(foundRepo));
      else if (!hits.length) out.push(emptyState('book', low ? `No skill found for “${L.sq}”` : 'There are no skills in this place', L.reposDown || 'Try another word, or let a model on this PC write the skill with you.', [['Make your own', 'plus', () => { X.tab = 'make'; Object.assign(K, { kind: 'skill', draft: null, wish: L.sq }); X.moved = true; drawExtras(); }]]));
    }
  }
  if (L.problem && !L.open) out.push(el('p', 'bad', L.problem));
  return out;
}
// What fits this PC: the connector for an Unreal project, and what Claude already uses here.
function nearbyPart(d) {
  const low = L.q.toLowerCase(), row = (title, id, about, lines, have, add) => {
    const e = el('div', 'entry'), info = el('div'), b = el('button', have ? 'btn plain' : 'btn primary', have ? 'Added' : 'Add'); b.disabled = have || !!L.busy;
    if (L.busy === id) working(b, 'Connecting');
    b.onclick = async () => { L.busy = id; L.problem = L.done = ''; paintExtras(); try { await add(); L.done = `${title} is added. How it connected stands under Yours.`; } catch (err) { L.problem = said(err); } L.busy = ''; drawExtras(); };
    info.append(el('b', '', title), el('small', '', about), ...lines.map(t => el('small', '', t))); e.append(info, b); return e;
  };
  const rows = [];
  if (L.near.unreal.length && 'unreal engine editor'.includes(low)) rows.push(row('Unreal Engine', 'own:unreal', `Opens ${L.near.unreal.join(' and ')} in the editor and works in it, and builds, tests and plays it.`, ['Comes with RemAI, uses the connector Epic ships with Unreal 5.9'], d.connectors.some(c => c.name === 'unreal'), () => remai.addOwn('unreal')));
  for (const c of L.near.claude) if (c.name.toLowerCase().includes(low)) rows.push(row(c.name, 'claude:' + c.name, 'Claude uses this on your PC. It is added with the same setup' + (c.secrets.length ? `, including ${c.secrets.join(', ')}.` : '.'), [c.where], d.connectors.some(x => x.name === c.name), () => remai.addFromClaude(c.name)));
  return rows.length ? [el('h3', '', 'For this PC'), ...rows, el('h3', '', 'From the internet')] : [];
}
function foundSkill(s, d) {
  const row = el('div', 'entry'), info = el('div'), about = el('small', 'two', s.about), have = d.skills.some(x => x.name === s.name); about.title = s.about;
  info.append(el('b', '', s.name), about, el('small', '', `github.com/${s.repo}`));
  if (s.scripts) info.append(el('small', 'fit mid', 'Leans on scripts, so only the written part helps here'));
  const b = el('button', have ? 'btn plain' : 'btn primary', have ? 'Added' : 'Add'); b.disabled = have || !!L.busy;
  if (L.busy === s.repo + s.dir) working(b, 'Adding');
  b.onclick = async () => { L.busy = s.repo + s.dir; L.problem = L.done = ''; drawExtras(); try { await remai.fetchSkill(s.repo, s.dir); L.done = `${s.name} is ready. The model reads it when a task fits.`; } catch (e) { L.problem = said(e); } L.busy = ''; drawExtras(); };
  row.append(info, b);
  return row;
}
function foundRepo(r) {
  const row = el('div', 'entry'), info = el('div'), b = el('button', 'chip', 'Look inside');
  info.append(el('b', '', r.repo), el('small', 'two', r.about), el('small', '', `${fmt.n(r.stars)} stars`)); b.onclick = () => lookIn(r.repo);
  row.append(info, b);
  return row;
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
  const line = el('div', 'answers'), add = el('button', 'btn primary', 'Add connector'); add.disabled = !!L.busy; if (L.busy === e.id) working(add, 'Connecting'); line.append(add);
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
  const go = el('button', 'btn primary', 'Write a draft'); go.disabled = K.busy || !model; if (K.busy) working(go, 'Writing');
  const own = el('button', 'btn edged', K.busy ? 'Stop' : 'Start empty'); own.type = 'button';
  own.onclick = () => { if (K.busy) return remai.stopDraft(); K.draft = K.kind === 'skill' ? { name: '', description: '', instructions: '' } : { name: '', about: '', base: 'https://', keyIn: 'none', keyName: '', keyStart: '', tools: [{ name: '', about: '', method: 'GET', path: '/', inputs: [] }] }; K.problem = ''; drawExtras(); };
  line.append(go, own);
  if (K.busy) { const w = el('span', 'wait'); w.append(el('span', '', `${model} is working on it`)); line.append(w); }
  form.append(line);
  if (K.busy) form.append(loadingCards(K.url && K.kind === 'connector' ? 'Reading the documentation and writing the draft' : 'Writing the draft', 2));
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
  const line = el('div', 'answers'), back = el('button', 'btn edged', 'Back'); back.type = 'button'; back.onclick = () => { K.draft = null; K.problem = ''; drawExtras(); };
  const b = el('button', 'btn primary', word); line.append(b, back); form.append(line);
  if (K.problem) form.append(el('p', 'bad', K.problem));
  form.onsubmit = async e => { e.preventDefault(); working(b, 'Saving'); K.problem = ''; try { K.done = await save(); Object.assign(K, { draft: null, wish: '', url: '', key: '' }); } catch (err) { K.problem = said(err); } drawExtras(); };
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
