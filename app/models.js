// The window with every model Ollama offers.
const shop = $('shop');
const M = { q: '', list: null, problem: '', open: null, versions: {}, turn: 0, tuned: {}, tuning: null, from: 'ollama', free: false, probes: { done: {}, now: [] } };
const SITES = { ollama: 'ollama.com', hugging: 'Hugging Face' };
const fromHugging = name => /^hf\.co\//.test(name), lookAtProbes = async () => { M.probes = await remai.probes(); drawShop(); };
shop.onclick = e => { if (e.target === shop) shop.close(); };
$('open-models').onclick = () => openShop();
// name: the model whose settings are shown at once.
function openShop(name) { $('models').hidden = true; M.tuning = typeof name === 'string' ? name : null; shop.showModal(); drawShop(); if (M.tuning) shop.querySelector('.tune')?.closest('.entry').scrollIntoView({ block: 'start' }); remai.settings({}).then(s => { M.tuned = s.tuning || {}; M.now = s; drawShop(); }); lookAtTrial(); lookAtProbes(); lookAtFits(); if (!M.list?.length && !M.looking) findModels(); }

async function findModels() {
  const turn = ++M.turn;
  M.problem = ''; M.looking = true; drawShop();
  try { const l = await remai.catalog(M.q, M.from, M.free); if (turn !== M.turn) return; M.list = l; if (!l.length && !M.q) M.problem = `The list on ${SITES[M.from]} could not be read.`; }
  catch { if (turn !== M.turn) return; M.list = []; M.problem = 'The list could not be fetched. Check the internet connection.'; }
  M.looking = false; drawShop();
}
async function showVersions(name) {
  M.open = M.open === name ? null : name;
  drawShop();
  if (!M.versions[name]) { M.versions[name] = await remai.versions(name).catch(() => []); drawShop(); }
}
// How much of it goes on the graphics card, tried out by RemAI. See lib/fit.js.
const lookAtFits = async () => { const had = M.fits; M.fits = await remai.fits(); if (M.tunePart) drawFit(); if (JSON.stringify(had?.best) !== JSON.stringify(M.fits.best)) drawShop(); };
const fittedMark = model => { const t = el('span', 'kept fitted'), at = Math.max(...Object.values(M.fits.best[model]).map(r => r.at || 0)); t.append(icon('check'), 'Fitted'); t.title = `RemAI tried how much of it goes on the graphics card${at ? `, on ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''}`; return t; };
function drawFit() {
  const box = M.tunePart?.querySelector('.split'), model = M.tunePart?.model, f = M.fits; if (!box || !f) return; const now = f.now, all = Object.entries(f.best[model] || {}).sort((a, b) => a[0] - b[0]), button = (name, fn) => { const b = el('button', 'chip', name); b.type = 'button'; b.onclick = () => Promise.resolve(fn()).then(lookAtFits); return b; };
  const title = el('b', '', 'On the graphics card'); if (all.length && now?.model !== model) title.append(fittedMark(model));
  const out = [title, el('small', '', 'Ollama plays safe with a model that does not fit whole. RemAI can try how much more goes on the card before it gets slower. It takes a few minutes, and chats and jobs wait meanwhile.')];
  for (const [size, r] of all) out.push(el('p', '', `With ${fmt.n(+size)} tokens of memory: ${r.fits ? 'all of it fits already.' : r.layers ? `${r.speed} tokens a second instead of ${r.was}.` : 'the way Ollama does it is the best.'}`));
  if (now?.model === model) { out.push(alive(), el('small', '', now.doing), button('Stop', () => remai.stopFit())); }
  else { if (f.bad?.model === model) out.push(el('p', 'bad', f.bad.why)); const row = el('div', 'acts'), b = button(all.length ? 'Fit it again' : 'Find the best split', () => remai.findFit(model)); b.disabled = !!now; row.append(b); if (all.some(([, r]) => r.layers)) row.append(button('Leave it to Ollama', () => remai.forgetFit(model))); out.push(row); }
  box.replaceChildren(...out);
}
// A model needs its own size plus some room for the chat.
function fit(size) {
  const card = (P.pc?.vram || 0) * 1.0, ram = P.pc?.ram || 0, need = size * 1.1 + 1e9;
  return need <= card ? ['good', 'Fits your graphics card'] : need <= card + ram * 0.5 ? ['mid', 'Partly in normal memory, slower'] : ['bad', 'Too big for this PC'];
}
// How one model works. Kept as soon as a field is left. Drawn once, so typing is not lost when the list is drawn again.
function tunePart(m) {
  if (M.tunePart?.model === m.name) return M.tunePart;
  const own = M.tuned[m.name] || {}, box = M.tunePart = el('div', 'details tune'), field = (name, about, input) => { const l = el('label'); l.append(el('b', '', name), el('small', '', about), input); return l; };
  box.model = m.name;
  const heat = el('input'), level = el('select'), extra = el('textarea'), bad = el('p', 'bad');
  const mind = el('select'); mind.append(new Option('Default, 16,384 tokens', ''), ...[8192, 32768, 65536, 131072].map(n => new Option(`${fmt.n(n)} tokens`, n))); mind.value = own.context || '';
  heat.inputMode = 'decimal'; heat.placeholder = 'Default'; heat.value = own.temperature ?? ''; extra.rows = 3; extra.value = own.extra || ''; extra.placeholder = 'Nothing extra';
  level.append(new Option(m.usual ? `Default, ${levelName(m.usual).toLowerCase()}` : 'Default', ''), ...(m.levels || []).map(l => new Option(levelName(l), l))); level.value = own.think && m.levels?.length ? nearest(m, own.think) : '';
  // There is no button to save, so the field that changed says that it is kept.
  const kept = input => { const name = input.closest('label').querySelector('b'); name.querySelector('.kept')?.remove(); const t = el('span', 'kept'); t.setAttribute('role', 'status'); t.append(icon('check'), 'Saved'); name.append(t); setTimeout(() => t.remove(), 2600); };
  const save = async e => { bad.textContent = ''; try { const now = await remai.tune(m.name, { temperature: heat.value.trim(), think: level.value, extra: extra.value, context: mind.value }); if (Object.keys(now).length) M.tuned[m.name] = now; else delete M.tuned[m.name]; S.defaults.tuning = M.tuned; controls(); kept(e.target); } catch (e) { bad.textContent = clearError(e); } };
  for (const x of [heat, level, extra, mind]) x.onchange = save;
  box.append(field('Temperature', '0 is the most predictable, 2 the most free. Without a number the model’s own holds, and 0.7 for code without thinking.', heat), ...(m.levels?.length ? [field('Thinking', 'How much, whenever thinking is on. In a chat, what you pick next to the message goes before this.', level)] : []), field('Memory', 'How much of a chat it keeps in mind. More needs more graphics memory, and what does not fit there is slower.', mind), field('Extra instructions', 'Given with every chat and job of this model.', extra), bad);
  box.append(el('div', 'split')); drawFit(); return box;
}
// Which model does which kind of work best, from doing earlier jobs once more.
const WORK = { general: ['Everyday jobs', 'jobModel'], code: ['Code', 'codeModel'], audit: ['Reviews', 'auditModel'] };
async function lookAtTrial() {
  clearTimeout(M.trialWait); if (!shop.open) return;
  const t = await remai.trial().catch(() => null), now = JSON.stringify(t); if (t && now !== M.trialWas) { M.trialWas = now; M.trial = t; if (!shop.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') drawShop(); }
  if (t?.on || M.starting) M.trialWait = setTimeout(lookAtTrial, 2000);
}
function trialPart() {
  const t = M.trial, box = el('div', 'trial'); if (!t) return box;
  const own = Object.values(t.own).reduce((a, b) => a + b, 0), s = t.status, picked = M.picked ||= new Set(S.models.map(m => m.name)), card = el('div', 'entry'), info = el('div');
  info.append(el('b', '', t.on ? `Testing, ${fmt.n(s?.done || 0)} of ${fmt.n(s?.total || 0)} done` : 'Test them on your own work'), el('small', '', t.on ? `${s?.doing || 'Starting'}. It gives way to your chats and jobs, and goes on when RemAI is closed.` : `${own ? `${plural(own, 'earlier job')} can be done again by each model, in a copy of the project as it was then` : 'There are no earlier jobs to do again yet'}${own ? ', and' : '. There are'} 17 small fixed tasks${own ? ' as well' : ' to begin with'}. It can take hours, so it suits the night.`));
  if (s?.state === 'failed' && !t.on) info.append(el('small', 'bad', s.note)); if (t.on && s?.total) { const bar = el('progress'); bar.max = s.total; bar.value = s.done; info.append(bar); }
  const go = el('button', 'chip', t.on ? 'Stop' : s && s.state !== 'done' ? 'Go on' : 'Start');
  go.onclick = async () => { go.disabled = true; if (t.on) await remai.stopTrial(); else { M.starting = true; await remai.startTrial({ models: [...picked], plan: M.planner }); setTimeout(() => { M.starting = false; }, 8000); } setTimeout(lookAtTrial, 700); };
  card.append(info, go); box.append(card);
  if (!t.on) {
    const list = el('div', 'picks'); for (const m of S.models) { const b = el('button', 'chip', m.name); b.setAttribute('aria-pressed', picked.has(m.name)); b.onclick = () => { if (!picked.delete(m.name)) picked.add(m.name); drawShop(); }; list.append(b); }
    const plans = S.models.filter(m => m.tools).map(m => m.name);
    if (t.goals && plans.length > 1) { const l = el('label', 'planner', 'Also test with a plan made by '), pickOne = el('select'); pickOne.append(new Option('nobody', ''), ...plans.map(n => new Option(n, n))); pickOne.value = M.planner || ''; pickOne.onchange = () => { M.planner = pickOne.value; }; l.append(pickOne); list.append(l); }
    go.disabled = !picked.size; box.append(list);
  }
  for (const [kind, [words, setting]] of Object.entries(WORK)) {
    const k = t.scores[kind]; if (!k) continue;
    const part = el('div', 'entry'), inner = el('div'), table = el('table'), body = el('tbody'), top = el('tr'); part.append(inner);
    inner.append(el('b', '', words), el('small', '', `${plural(k.jobs, 'job')} that every model did, ${fmt.n(k.own)} of them your own${k.judged ? `. ${fmt.n(k.judged)} had no check, so another model judged them, which is less certain` : ''}.`));
    top.append(...['Model', 'Right', 'Time for one'].map(x => el('th', '', x))); const head = el('thead'); head.append(top); table.append(head, body);
    const line = (name, r, of) => { const tr = el('tr'); tr.append(el('td', '', name), el('td', '', `${+r.points.toFixed(1)} of ${of}`), el('td', '', fmt.s(r.ms))); body.append(tr); return tr; };
    for (const r of k.rows) line(r.name + (r.name === k.now ? ' (in use)' : ''), r, k.jobs); for (const p of k.plans || []) line(`${p.model}, planned by ${p.plan} (${+p.without.toFixed(1)} without)`, p, p.jobs);
    inner.append(table);
    const offer = (text, label, act) => { const row = el('p', 'offer', text + ' '), b = el('button', 'chip', label); b.onclick = async () => { b.disabled = true; const s = await remai.settings({}); await remai.settings(act(s)); M.trialWas = ''; await refreshModels(); lookAtTrial(); M.now = await remai.settings({}); drawShop(); }; row.append(b); inner.append(row); };
    const set = M.now || {}, first = set.first?.[kind];
    if (k.best) offer(`${k.best} did better here, or as well in much less time.`, `Use it for ${words.toLowerCase()}`, () => ({ [setting]: k.best }));
    if (first) offer(`${first} tries first when a check can say whether it worked.`, 'Stop that', s => ({ first: { ...s.first, [kind]: undefined } }));
    else if (k.first) offer(`${k.first} is much quicker and often good enough. It can try first when a check says whether it worked, and ${k.now} takes over when it did not.`, 'Let it try first', s => ({ first: { ...s.first, [kind]: k.first } }));
    if (kind === 'code' && set.planWith) offer(`${set.planWith} makes the plan for every goal.`, 'Stop that', () => ({ planWith: '' })); else if (k.plan) offer(`${k.now} did better with a plan by ${k.plan}.`, 'Always plan with it', () => ({ planWith: k.plan }));
    if (k.jobs < 5) inner.append(el('p', 'quiet', 'That is too little to suggest anything.'));
    box.append(part);
  }
  if (t.skipped) box.append(el('p', 'quiet', `${plural(t.skipped, 'job')} could not be done again, because the files from then are gone or do not fit.`));
  return box;
}
let typingWait;
function drawShop() {
  if (!shop.open) return;
  const old = shop.querySelector('input'), focus = document.activeElement === old, y = shop.querySelector('.scroll')?.scrollTop || 0;
  const head = el('header'), close = el('button', 'icon glass');
  close.append(icon('close')); close.setAttribute('aria-label', 'Close'); close.onclick = () => shop.close();
  head.append(el('h2', '', 'Models'), close);
  const body = el('div', 'scroll');
  if (S.models.length) body.append(el('h3', '', 'On this PC'), ...S.models.map(m => {
    const row = el('div', 'entry'), info = el('div');
    info.append(el('b', '', m.name), el('small', '', `${gb(m.size)}${speedOf(m.name)}${P.totals[m.name] ? ` · ${fmt.n(P.totals[m.name].replies)} replies, ${fmt.n(P.totals[m.name].tokens)} tokens written` : ''}`));
    row.append(info, removeButton(`Delete ${m.name}`, async () => { await remai.removeModel(m.name); if (S.pull?.finished) S.pull = null; await refreshModels(); drawShop(); }));
    if (fromHugging(m.name)) { // whether it passed the test that jobs ask for
      const p = M.probes.done[m.name], now = M.probes.now.includes(m.name); info.append(el('small', !now && p && !p.tools ? 'bad' : '', now ? 'Being tested for chat and tools' : !p ? 'Not tested, so jobs cannot use it' : p.tools ? 'Passed the test for chat and tools' : `${p.chat ? 'Fine for chats and jobs without tools' : 'Did not pass the test, so jobs cannot use it'}. ${p.why}`));
      if (!now && !p?.tools) { const b = el('button', 'chip', p ? 'Test again' : 'Test'); b.onclick = async () => { await remai.testModel(m.name); lookAtProbes(); }; row.insertBefore(b, row.lastChild); }
    }
    if (m.name === S.model) row.insertBefore(el('small', 'fit good', 'In use'), row.lastChild);
    else { const b = el('button', 'chip', 'Use'); b.onclick = () => { shop.close(); pick(m.name); }; row.insertBefore(b, row.lastChild); }
    const set = el('button', 'chip', M.tuned[m.name] ? 'Settings, changed' : 'Settings'); set.setAttribute('aria-expanded', M.tuning === m.name); set.onclick = () => { M.tuning = M.tuning === m.name ? null : m.name; drawShop(); };
    row.insertBefore(set, row.lastChild);
    // A model that is too big for the card is the one that gains from a better split, so it says so here.
    if (P.pc?.vram && m.size * 1.1 + 1e9 > P.pc.vram && m.size < P.pc.vram * 1.6 && M.fits && !M.fits.best[m.name] && M.tuning !== m.name) { const p = el('button', 'text faster', 'This model may run faster. Find the best split'); p.onclick = () => { M.tuning = m.name; drawShop(); shop.querySelector('.split')?.scrollIntoView({ block: 'center' }); }; info.append(p); }
    if (Object.keys(M.fits?.best[m.name] || {}).length) info.firstChild.append(fittedMark(m.name));
    if (M.tuning !== m.name) return row;
    row.append(tunePart(m)); return row;
  }));
  if (S.models.length && M.trial) body.append(el('h3', '', 'Which model for what'), trialPart());
  if (S.pull) {
    const row = el('div', 'entry'), info = el('div');
    info.append(el('b', '', S.pull.finished ? S.pull.message : `Downloading ${S.pull.name}`));
    if (!S.pull.finished) { const bar = el('progress'); if (S.pull.total) { bar.max = S.pull.total; bar.value = S.pull.completed; info.append(el('small', '', `${gb(S.pull.completed)} of ${gb(S.pull.total)}`)); } info.append(bar); }
    row.append(info);
    if (!S.pull.finished) { const b = el('button', 'chip', 'Stop'); b.onclick = () => remai.cancelPull(); row.append(b); }
    body.append(row);
  }
  const field = el('label', 'field'), input = el('input');
  input.placeholder = 'Search all models, for example coder'; input.setAttribute('aria-label', 'Search all models'); input.value = M.q; input.spellcheck = false;
  input.oninput = () => { M.q = input.value.trim(); M.looking = true; field.firstChild.replaceWith(alive()); clearTimeout(typingWait); typingWait = setTimeout(findModels, 350); };
  field.append(M.looking ? alive() : icon('search'), input);
  const sites = el('div', 'picks sites'); for (const [k, name] of Object.entries(SITES)) { const b = el('button', 'chip', name); b.setAttribute('aria-pressed', M.from === k); b.onclick = () => { if (M.from === k) return; Object.assign(M, { from: k, list: null, open: null }); findModels(); }; sites.append(b); }
  if (M.from === 'hugging') { const b = el('button', 'chip', 'Only uncensored'); b.setAttribute('aria-pressed', M.free); b.onclick = () => { M.free = !M.free; findModels(); }; sites.append(b); }
  body.append(el('h3', '', M.q || M.free ? `Found on ${SITES[M.from]}` : M.from === 'hugging' ? 'Popular on Hugging Face now' : 'New on ollama.com'), sites, field);
  if (M.from === 'hugging') body.append(el('p', 'quiet', 'Anyone can put a model here. RemAI tests a model for chat and tools after the download, before jobs can use it.'));
  if (M.looking) body.append(loadingCards(M.q ? `Looking for ${M.q} on ${SITES[M.from]}` : 'Fetching the list'));
  else if (M.problem) body.append(emptyState('globe', 'No list to show', M.problem, [['Try again', 'retry', findModels]]));
  else if (M.list && !M.list.length) body.append(emptyState('search', `No model found for “${M.q}”`, 'Try a shorter name, or a word such as coder, vision or small.'));
  for (const m of M.looking ? [] : M.list || []) {
    const box = el('div', 'entry model'), b = el('button');
    b.setAttribute('aria-expanded', M.open === m.name);
    b.append(el('b', '', m.name), el('small', '', m.about), el('small', '', [m.can.join(', '), m.updated && `updated ${m.updated}`, m.downloads && `${m.downloads} downloads`].filter(Boolean).join(' · ')));
    b.onclick = () => showVersions(m.name);
    box.append(b, icon('down'));
    if (M.open === m.name) {
      const list = el('div', 'versions'), v = M.versions[m.name];
      if (!v) { const w = el('p', 'wait'); w.append(alive(), el('span', '', 'Fetching the sizes')); list.append(w); }
      else if (!v.length) list.append(el('p', 'quiet', m.hugging ? 'Ollama cannot load this one. It is often cut into several files, which Ollama does not take.' : 'There is no version that runs on this PC.'));
      for (const x of v || []) {
        const line = el('div'), [cls, words] = fit(x.size), have = S.models.some(y => y.name === x.tag);
        const get = el('button', 'btn primary', have ? 'Installed' : 'Download');
        get.disabled = have || cls === 'bad' || !!S.pull && !S.pull.finished;
        get.onclick = () => { shop.querySelector('.scroll').scrollTop = 0; download(x.tag); };
        const info = el('div'); info.append(el('b', '', x.tag.split(':')[1]), el('small', '', `${gb(x.size)}${x.sees ? ', sees pictures' : ''}`), el('small', 'fit ' + cls, words));
        line.append(info, get); list.append(line);
      }
      box.append(list);
    }
    body.append(box);
  }
  shop.replaceChildren(head, body);
  body.scrollTop = y;
  if (focus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}
remai.probes().then(p => { M.probes = p; });
