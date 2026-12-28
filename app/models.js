// The window with every model Ollama offers.
const shop = $('shop');
const M = { q: '', list: null, problem: '', open: null, versions: {}, turn: 0, tuned: {}, tuning: null };
shop.onclick = e => { if (e.target === shop) shop.close(); };
function openShop() { $('models').hidden = true; shop.showModal(); drawShop(); remai.settings({}).then(s => { M.tuned = s.tuning || {}; drawShop(); }); if (!M.list?.length && !M.looking) findModels(); }

async function findModels() {
  const turn = ++M.turn;
  M.problem = ''; M.looking = true; drawShop();
  try { const l = await remai.catalog(M.q); if (turn !== M.turn) return; M.list = l; if (!l.length && !M.q) M.problem = 'The list on ollama.com could not be read.'; }
  catch { if (turn !== M.turn) return; M.list = []; M.problem = 'The list could not be fetched. Check the internet connection.'; }
  M.looking = false; drawShop();
}
async function showVersions(name) {
  M.open = M.open === name ? null : name;
  drawShop();
  if (!M.versions[name]) { M.versions[name] = await remai.versions(name).catch(() => []); drawShop(); }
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
  level.append(new Option('Default', ''), new Option('Little', 'low'), new Option('Medium', 'medium'), new Option('Much', 'high')); level.value = own.think || '';
  const save = async () => { bad.textContent = ''; try { const now = await remai.tune(m.name, { temperature: heat.value.trim(), think: level.value, extra: extra.value, context: mind.value }); if (Object.keys(now).length) M.tuned[m.name] = now; else delete M.tuned[m.name]; } catch (e) { bad.textContent = clearError(e); } };
  for (const x of [heat, level, extra, mind]) x.onchange = save;
  box.append(field('Temperature', '0 is the most predictable, 2 the most free. Without a number the model’s own holds, and 0.7 for code without thinking.', heat), ...(m.thinking ? [field('Thinking', 'How much, whenever thinking is on. Models without levels only know on and off.', level)] : []), field('Memory', 'How much of a chat it keeps in mind. More needs more graphics memory, and what does not fit there is slower.', mind), field('Extra instructions', 'Given with every chat and job of this model.', extra), bad);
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
    if (m.name === S.model) row.insertBefore(el('small', 'fit good', 'In use'), row.lastChild);
    else { const b = el('button', 'chip', 'Use'); b.onclick = () => { shop.close(); pick(m.name); }; row.insertBefore(b, row.lastChild); }
    const set = el('button', 'chip', M.tuned[m.name] ? 'Settings, changed' : 'Settings'); set.setAttribute('aria-expanded', M.tuning === m.name); set.onclick = () => { M.tuning = M.tuning === m.name ? null : m.name; drawShop(); };
    row.insertBefore(set, row.lastChild);
    if (M.tuning !== m.name) return row;
    const both = el('div'); both.append(row, tunePart(m)); return both;
  }));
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
  body.append(el('h3', '', M.q ? 'Found on ollama.com' : 'New on ollama.com'), field);
  if (M.looking) body.append(loadingCards(M.q ? `Looking for ${M.q} on ollama.com` : 'Fetching the newest models'));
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
      else if (!v.length) list.append(el('p', 'quiet', 'There is no version that runs on this PC.'));
      for (const x of v || []) {
        const line = el('div'), [cls, words] = fit(x.size), have = S.models.some(y => y.name === x.tag);
        const get = el('button', 'btn primary', have ? 'Installed' : 'Download');
        get.disabled = have || cls === 'bad' || !!S.pull && !S.pull.finished;
        get.onclick = () => { shop.querySelector('.scroll').scrollTop = 0; download(x.tag); };
        const info = el('div'); info.append(el('b', '', x.tag.split(':')[1]), el('small', '', gb(x.size)), el('small', 'fit ' + cls, words));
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
