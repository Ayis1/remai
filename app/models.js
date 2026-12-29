// The window with every model Ollama offers.
const shop = closesOutside($('shop'));
const M = { q: '', list: null, problem: '', open: null, versions: {}, turn: 0, tuned: {}, tuning: null, from: 'ollama', free: false, probes: { done: {}, now: [] } };
const SITES = { ollama: 'ollama.com', hugging: 'Hugging Face' };
const fromHugging = name => /^hf\.co\//.test(name), lookAtProbes = async () => { M.probes = await remai.probes(); drawShop(); };
$('open-models').onclick = () => openShop();
// name: the model whose settings are shown at once. split: goes to how it sits on the card. add: goes straight to the list of models to download.
function openShop(name, add, split) { $('models').hidden = true; M.tuning = typeof name === 'string' ? name : null; M.adding = !!add; shop.showModal(); drawShop(); if (M.tuning) shop.querySelector('.card.open')?.scrollIntoView({ block: 'start' }); if (split) toSplit(); if (add) shop.querySelector('#find-model').focus({ preventScroll: true }); remai.settings({}).then(s => { M.tuned = s.tuning || {}; M.now = s; drawShop(); }); lookAtTrial(); lookAtProbes(); lookAtFits(); if (!M.list?.length && !M.looking) findModels(); }

// What is above the list can still grow while it loads, so it is held in view until the user does something.
for (const what of ['wheel', 'pointerdown', 'keydown']) shop.addEventListener(what, () => { M.adding = false; }, { capture: true, passive: true });
const toAdding = () => shop.querySelector('.to-add')?.scrollIntoView({ block: 'start' });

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
const lookAtFits = async () => { const had = M.fits; M.fits = await remai.fits(); if (M.tunePart) drawFit(); if (had?.now?.model !== M.fits.now?.model || JSON.stringify(had?.best) !== JSON.stringify(M.fits.best)) { drawShop(); drawModels(); } };
const memoryOf = model => M.tuned[model]?.context || M.fits?.usual || 16384;
// What RemAI knows about how a model sits on the card. Only what holds for the memory it uses now counts.
function fitMark(m) {
  if (!P.pc?.vram || !M.fits) return null;
  if (M.fits.now?.model === m.name) return tag('Being fitted', 'fits-now', 'cpu', M.fits.now.doing);
  const r = M.fits.best[m.name]?.[memoryOf(m.name)];
  if (r) return tag('Fitted', 'good', 'check', `${r.layers ? `Up to ${r.layers}${r.total ? ` of ${r.total}` : ''} layers go on the graphics card` : r.fits ? 'All of it fits on the graphics card' : 'The way Ollama does it is the best for this model'}${r.at ? `. Tried on ${new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''}`);
  return null;
}
// A model that is too big for the card and was not fitted yet has a line that leads to the fitting. One that simply fits needs no word.
function fitLink(m, go) {
  if (!P.pc?.vram || !M.fits || fitMark(m) || fit(m.size)[0] === 'good') return null;
  return link('Fitting available', e => { e.stopPropagation(); go(); }, { cls: 'link to-fit', label: `Fitting available for ${m.name}`, title: 'It is too big for your graphics card as a whole. RemAI can find out how many of its layers fit, so that it runs faster' });
}
const toSplit = () => shop.querySelector('.split')?.scrollIntoView({ block: 'center' });
const TUNED = { temperature: v => `temperature ${v}`, think: v => `thinking ${levelName(v).toLowerCase()}`, context: v => `${fmt.n(v)} tokens of memory`, extra: () => 'extra instructions' };
const ownMark = name => { const own = Object.entries(M.tuned[name] || {}).filter(([k]) => TUNED[k]); return own.length ? tag('Customised', 'own', 'sliders', `You changed: ${own.map(([k, v]) => TUNED[k](v)).join(', ')}`) : null; };
function drawFit() {
  const box = M.tunePart?.querySelector('.split'), model = M.tunePart?.model, f = M.fits; if (!box || !f) return;
  const now = f.now, r = f.best[model]?.[memoryOf(model)], other = !r && f.best[model], press = (name, fn) => button(name, () => Promise.resolve(fn()).then(lookAtFits)), of = r?.total ? ` of its ${r.total}` : '';
  // While it runs only the words and the bar change, so the bar can glide.
  if (now?.model === model) {
    let s = box.querySelector('.fitting');
    if (!s) {
      s = el('div', 'fitting'); const top = el('div', 'far'); top.append(el('span'), el('b')); s.append(top, bar('How far the fitting is', 0, 1), waitLine(''));
      box.replaceChildren(el('b', '', 'Layers on the graphics card'), el('small', '', 'RemAI puts more and more layers on the card and measures the speed each time. It takes a few minutes. Chats and jobs wait until it is done.'), s, press('Stop', () => remai.stopFit()));
    }
    const [name, share] = s.querySelector('.far').children, part = now.part;
    name.textContent = !part ? 'Not started yet' : `${part.of > 1 ? `Part ${part.at} of ${part.of}: ` : ''}${part.big ? 'big jobs' : 'chats and normal jobs'}, ${fmt.n(part.context)} tokens of memory`;
    share.textContent = part ? `About ${Math.round((now.share || 0) * 100)}%` : ''; s.querySelector('progress').value = now.share || 0; s.querySelector('.wait span').textContent = now.doing; return;
  }
  const out = [el('b', '', 'Layers on the graphics card')], say = (...t) => out.push(el('p', '', t.join(' ')));
  if (r?.fits) say(`All${r.total ? ` ${r.total}` : ''} layers fit on the graphics card, so this model already runs as fast as it can here.`);
  else if (r?.layers) {
    say(`This model runs ${Math.round((r.speed / r.was - 1) * 100)}% faster with RemAI's setting: ${r.speed} tokens per second instead of ${r.was}. By default, Ollama puts ${r.usual}${of} layers on the graphics card. RemAI tested it and found room for ${r.layers}.`);
    if (r.total) {
      const all = el('div', 'layers'), part = (cls, n) => { const i = el('i', cls); i.style.flexGrow = n; all.append(i); }; part('was', r.usual); part('more', r.layers - r.usual); part('', r.total - r.layers); all.setAttribute('aria-hidden', true);
      const key = el('div', 'layer-key'); for (const [cls, text] of [['was', `${r.usual} by default`], ['more', `${r.layers - r.usual} added by RemAI`], ['', `${r.total - r.layers} in normal memory (slower)`]]) { const k = el('span'); k.append(el('i', cls), text); key.append(k); } out.push(all, key);
    }
    out.push(el('small', '', 'If a game or another program is using the graphics card when the model loads, RemAI puts fewer layers on it.'));
  } else if (r) say(`Ollama's default is already the best setting for this model: ${r.usual}${of} layers on the graphics card. RemAI tested more, and it did not get clearly faster.`);
  else { const small = S.models.some(m => m.name === model && fit(m.size)[0] === 'good'); if (other) say(`This model was fitted for a different memory size. Fit it again for ${fmt.n(memoryOf(model))} tokens.`); out.push(el('small', '', small ? 'A model is made of layers, and it runs fastest when all of them are on the graphics card. This one is small enough for that, so fitting it only helps if you give it much more memory.' : 'A model is made of layers, and the more of them are on the graphics card, the faster it runs. Ollama leaves some room unused. RemAI can test how many layers really fit. It takes a few minutes, and chats and jobs wait until it is done.')); }
  if (f.bad?.model === model) out.push(el('p', 'bad', f.bad.why));
  const b = press(r || other ? 'Fit again' : 'Fit to the card', () => remai.findFit(model)), row = answers(b); b.disabled = !!now; if (r?.layers) row.append(press('Use Ollama\'s default', () => remai.forgetFit(model))); out.push(row);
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
  const own = M.tuned[m.name] || {}, box = M.tunePart = el('div', 'details tune');
  box.model = m.name;
  const heat = textField('', { value: own.temperature ?? '', place: 'Default', small: true }), extra = textField('', { value: own.extra || '', rows: 3, place: 'Nothing extra' }), bad = el('p', 'bad'); heat.inputMode = 'decimal';
  const mind = dropdown('Memory', [['', 'Default, 16,384 tokens'], ...[8192, 32768, 65536, 131072].map(n => [n, `${fmt.n(n)} tokens`])], own.context);
  const level = dropdown('Thinking', [['', m.usual ? `Default, ${levelName(m.usual).toLowerCase()}` : 'Default'], ...(m.levels || []).map(l => [l, levelName(l)])], own.think && m.levels?.length ? nearest(m, own.think) : '');
  // There is no button to save, so the field that changed says that it is kept.
  const kept = input => { const name = input.closest('label').querySelector('b'); name.querySelector('.kept')?.remove(); const t = el('span', 'kept'); t.setAttribute('role', 'status'); t.append(icon('check'), 'Saved'); name.append(t); setTimeout(() => t.remove(), 2600); };
  const save = async e => { bad.textContent = ''; try { const now = await remai.tune(m.name, { temperature: heat.value.trim(), think: level.value, extra: extra.value, context: mind.value }); if (Object.keys(now).length) M.tuned[m.name] = now; else delete M.tuned[m.name]; S.defaults.tuning = M.tuned; controls(); kept(e.target); drawFit(); shop.querySelector('.card.open .name')?.replaceWith(nameOf(m)); } catch (e) { bad.textContent = clearError(e); } };
  for (const x of [heat, level, extra, mind]) x.onchange = save;
  box.append(labelled('Temperature', '0 is the most predictable, 2 the most free. Without a number the model’s own holds, and 0.7 for code without thinking.', heat), ...(m.levels?.length ? [labelled('Thinking', 'How much, whenever thinking is on. In a chat, what you pick next to the message goes before this.', level)] : []), labelled('Memory', 'How much of a chat it keeps in mind. More needs more graphics memory, and what does not fit there is slower.', mind), labelled('Extra instructions', 'Given with every chat and job of this model.', extra), bad);
  box.append(el('div', 'split')); drawFit(); return box;
}
// Which model does which kind of work best, from doing earlier jobs once more.
const WORK = { general: ['Everyday jobs', 'jobModel'], code: ['Code', 'codeModel'], audit: ['Reviews', 'auditModel'] };
async function lookAtTrial() {
  clearTimeout(M.trialWait); if (!shop.open) return;
  const t = await remai.trial().catch(() => null), now = JSON.stringify(t); if (t && now !== M.trialWas) { M.trialWas = now; M.trial = t; if (!document.activeElement?.closest('#shop .tune')) drawShop(); }
  if (t?.on || M.starting) M.trialWait = setTimeout(lookAtTrial, 2000);
}
function trialPart() {
  const t = M.trial, box = el('div', 'trial'); if (!t) return box;
  const own = Object.values(t.own).reduce((a, b) => a + b, 0), s = t.status, picked = M.picked ||= new Set(S.models.map(m => m.name)), card = entry(t.on ? `Testing, ${fmt.n(s?.done || 0)} of ${fmt.n(s?.total || 0)} done` : 'Test them on your own work', [t.on ? `${s?.doing || 'Starting'}. It gives way to your chats and jobs, and goes on when RemAI is closed.` : `${own ? `${plural(own, 'earlier job')} can be done again by each model, in a copy of the project as it was then` : 'There are no earlier jobs to do again yet'}${own ? ', and' : '. There are'} 17 small fixed tasks${own ? ' as well' : ' to begin with'}. It can take hours, so it suits the night.`, s?.state === 'failed' && !t.on && el('small', 'bad', s.note), t.on && s?.total && bar('How far the test is', s.done, s.total)]);
  const go = button( t.on ? 'Stop' : s && s.state !== 'done' ? 'Go on' : 'Start', null, { cls: 'chip use-it' });
  go.onclick = async () => { go.disabled = true; if (t.on) await remai.stopTrial(); else { M.starting = true; await remai.startTrial({ models: [...picked], plan: M.planner }); setTimeout(() => { M.starting = false; }, 8000); } setTimeout(lookAtTrial, 700); };
  card.classList.add('test'); card.append(go); box.append(card);
  if (!t.on) {
    const list = el('div', 'picks'); list.append(el('small', '', 'Models that take part')); for (const m of S.models) list.append(pressed(m.name, picked.has(m.name), () => { if (!picked.delete(m.name)) picked.add(m.name); drawShop(); }));
    const plans = S.models.filter(m => m.tools).map(m => m.name);
    if (t.goals && plans.length > 1) { const l = el('label', 'planner', 'Also test with a plan made by '); l.append(dropdown('Who makes the plan', [['', 'nobody'], ...plans.map(n => [n, n])], M.planner, v => { M.planner = v; })); list.append(l); }
    go.disabled = !picked.size; card.append(list);
  }
  for (const [kind, [words, setting]] of Object.entries(WORK)) {
    const k = t.scores[kind]; if (!k) continue;
    const part = el('div', 'entry'), inner = el('div'), table = el('table'), body = el('tbody'), top = el('tr'); part.append(inner);
    inner.append(el('b', '', words), el('small', '', `${plural(k.jobs, 'job')} that every model did, ${fmt.n(k.own)} of them your own${k.judged ? `. ${fmt.n(k.judged)} had no check, so another model judged them, which is less certain` : ''}.`));
    top.append(...['Model', 'Right', 'Time for one'].map(x => el('th', '', x))); const head = el('thead'); head.append(top); table.append(head, body);
    const line = (name, r, of) => { const tr = el('tr'); tr.append(el('td', '', name), el('td', '', `${+r.points.toFixed(1)} of ${of}`), el('td', '', fmt.s(r.ms))); body.append(tr); return tr; };
    for (const r of k.rows) line(r.name + (r.name === k.now ? ' (in use)' : ''), r, k.jobs); for (const p of k.plans || []) line(`${p.model}, planned by ${p.plan} (${+p.without.toFixed(1)} without)`, p, p.jobs);
    inner.append(table);
    const offer = (text, label, act) => { const row = el('p', 'offer', text + ' '), b = button(label); b.onclick = async () => { b.disabled = true; const s = await remai.settings({}); await remai.settings(act(s)); M.trialWas = ''; await refreshModels(); lookAtTrial(); M.now = await remai.settings({}); drawShop(); }; row.append(b); inner.append(row); };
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
const nameOf = m => { const n = el('span', 'name'); n.append(el('b', '', m.name), ...[fitMark(m), ownMark(m.name)].filter(Boolean)); return n; };
// One model on this PC, like a row in the menu of models: a click picks it, and the sliders open its settings. While those are open, a click on the top closes them.
function modelCard(m) {
  const on = m.name === S.model, open = M.tuning === m.name, row = el('div', 'entry card' + (on ? ' used' : '') + (open ? ' open' : '')), top = el('div', 'top'), info = el('button', 'who'), t = P.totals[m.name];
  const flip = split => { M.tuning = open && !split ? null : m.name; drawShop(); if (split) toSplit(); };
  info.append(nameOf(m), el('small', '', `${gb(m.size)}${speedOf(m.name)}${t ? ` · ${plural(t.replies, 'reply', 'replies')}, ${fmt.n(t.tokens)} tokens written` : ''}`));
  if (on) info.setAttribute('aria-current', 'true'); const words = el('div', 'words'), link = fitLink(m, () => flip(true)); words.append(info, ...(link ? [link] : [])); top.append(words);
  top.onclick = e => { const b = e.composedPath().find(n => n.tagName === 'BUTTON'); if (b && b !== info) return; if (open) return flip(); if (on) return; pick(m.name); drawShop(); shop.querySelector('.card.used .who')?.focus({ preventScroll: true }); };
  if (fromHugging(m.name)) { // whether it passed the test that jobs ask for
    const p = M.probes.done[m.name], now = M.probes.now.includes(m.name); info.append(el('small', !now && p && !p.tools ? 'bad' : '', now ? 'Being tested for chat and tools' : !p ? 'Not tested, so jobs cannot use it' : p.tools ? 'Passed the test for chat and tools' : `${p.chat ? 'Fine for chats and jobs without tools' : 'Did not pass the test, so jobs cannot use it'}. ${p.why}`));
    if (!now && !p?.tools) top.append(button(p ? 'Test again' : 'Test', async () => { await remai.testModel(m.name); lookAtProbes(); }));
  }
  if (on) { const yes = el('span', 'in-use'); yes.append(icon('check')); yes.title = 'In use'; yes.setAttribute('role', 'img'); yes.setAttribute('aria-label', 'In use'); top.append(yes); }
  const set = iconButton('sliders', `Settings of ${m.name}`); set.classList.add('tuning'); set.setAttribute('aria-expanded', open); set.onclick = () => flip();
  top.append(removeButton(`Delete ${m.name}`, async () => { await remai.removeModel(m.name); if (S.pull?.finished) S.pull = null; await refreshModels(); drawShop(); }), set); row.append(top);
  if (open) row.append(tunePart(m)); return row;
}
let typingWait;
function drawShop() {
  if (!shop.open) return;
  const old = shop.querySelector('#find-model'), focus = document.activeElement === old, y = shop.querySelector('.scroll')?.scrollTop || 0;
  const body = el('div', 'scroll');
  if (S.models.length) {
    const top = el('div', 'title');
    top.append(el('h3', '', 'On this PC'), button('Add models', () => { toAdding(); shop.querySelector('#find-model').focus({ preventScroll: true }); }, { pic: 'plus' })); body.append(top, ...S.models.map(modelCard));
  }
  if (S.models.length && M.trial) body.append(el('h3', '', 'Which model for what'), trialPart());
  if (S.pull) {
    body.append(S.pull.finished ? entry(S.pull.message) : entry(`Downloading ${S.pull.name}`, [S.pull.total && `${gb(S.pull.completed)} of ${gb(S.pull.total)}`, bar('Download', S.pull.completed, S.pull.total)], button('Stop', () => remai.cancelPull())));
  }
  const field = searchField('Search all models', 'Search all models, for example coder', M.q, M.looking, (v, box) => { M.q = v.trim(); M.looking = true; box.firstChild.replaceWith(alive()); clearTimeout(typingWait); typingWait = setTimeout(findModels, 350); }), input = field.lastChild; input.id = 'find-model';
  const sites = el('div', 'picks sites'); for (const [k, name] of Object.entries(SITES)) sites.append(pressed(name, M.from === k, () => { if (M.from === k) return; Object.assign(M, { from: k, list: null, open: null }); findModels(); }));
  if (M.from === 'hugging') sites.append(pressed('Only uncensored', M.free, () => { M.free = !M.free; findModels(); }));
  const adding = el('div', 'title to-add'); adding.append(el('h3', '', 'Add models'), el('small', '', M.q || M.free ? 'Search results' : M.from === 'hugging' ? 'Popular now' : 'Newest first')); body.append(adding, sites, field);
  if (M.from === 'hugging') body.append(el('p', 'quiet', 'Anyone can put a model here. RemAI tests a model for chat and tools after the download, before jobs can use it.'));
  if (M.looking) body.append(loadingCards(M.q ? `Looking for ${M.q} on ${SITES[M.from]}` : 'Fetching the list'));
  else if (M.problem) body.append(emptyState('globe', 'No list to show', M.problem, [['Try again', 'retry', findModels]]));
  else if (M.list && !M.list.length) body.append(emptyState('search', `No model found for “${M.q}”`, 'Try a shorter name, or a word such as coder, vision or small.'));
  // About five at a time, and the rest by scrolling inside the list.
  const found = el('div', 'found'), was = shop.querySelector('.found'); found.of = M.list;
  for (const m of M.looking ? [] : M.list || []) {
    const box = el('div', 'entry model'), b = el('button');
    b.setAttribute('aria-expanded', M.open === m.name);
    b.append(el('b', '', m.name), el('small', '', m.about), el('small', '', [m.can.join(', '), m.updated && `updated ${m.updated}`, m.downloads && `${m.downloads} downloads`].filter(Boolean).join(' · ')));
    b.onclick = () => showVersions(m.name);
    box.append(b, icon('down'));
    if (M.open === m.name) {
      const list = el('div', 'versions'), v = M.versions[m.name];
      if (!v) list.append(waitLine('Fetching the sizes'));
      else if (!v.length) list.append(el('p', 'quiet', m.hugging ? 'Ollama cannot load this one. It is often cut into several files, which Ollama does not take.' : 'There is no version that runs on this PC.'));
      for (const x of v || []) {
        const line = el('div'), [cls, words] = fit(x.size), have = S.models.some(y => y.name === x.tag);
        const get = primary(have ? 'Installed' : 'Download', () => { shop.querySelector('.scroll').scrollTop = 0; download(x.tag); }, { disabled: have || cls === 'bad' || !!S.pull && !S.pull.finished });
        const info = el('div'); info.append(el('b', '', x.tag.split(':')[1]), el('small', '', `${gb(x.size)}${x.sees ? ', sees pictures' : ''}`), el('small', 'fit ' + cls, words));
        line.append(info, get); list.append(line);
      }
      box.append(list);
    }
    found.append(box);
  }
  if (found.firstChild) body.append(found); const far = was?.of === M.list ? was.scrollTop : 0;
  openWindow(shop, 'Models', '', body); found.scrollTop = far;
  body.scrollTop = y; if (M.adding) toAdding();
  if (focus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}
remai.probes().then(p => { M.probes = p; });
