// The window with every model Ollama offers.
const shop = $('shop');
const M = { q: '', list: null, problem: '', open: null, versions: {}, turn: 0 };
shop.onclick = e => { if (e.target === shop) shop.close(); };
function openShop() { $('models').hidden = true; shop.showModal(); drawShop(); if (!M.list) findModels(); }

async function findModels() {
  const turn = ++M.turn;
  M.problem = '';
  try { const l = await remai.catalog(M.q); if (turn !== M.turn) return; M.list = l; if (!l.length) M.problem = M.q ? 'Nothing found.' : 'The list on ollama.com could not be read.'; }
  catch { if (turn !== M.turn) return; M.list = []; M.problem = 'The list could not be fetched. Check the internet connection.'; }
  drawShop();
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
    info.append(el('b', '', m.name), el('small', '', `${gb(m.size)}${speedOf(m.name)}`));
    row.append(info, removeButton(`Delete ${m.name}`, async () => { await remai.removeModel(m.name); if (S.pull?.finished) S.pull = null; await refreshModels(); drawShop(); }));
    if (m.name === S.model) row.insertBefore(el('small', 'fit good', 'In use'), row.lastChild);
    else { const b = el('button', 'chip', 'Use'); b.onclick = () => { shop.close(); pick(m.name); }; row.insertBefore(b, row.lastChild); }
    return row;
  }));
  if (S.models.length > 1) {
    const jobs = el('div', 'entry picks');
    for (const [key, name] of USES) {
      const line = el('label'), pick = el('select');
      pick.append(new Option(key === 'jobModel' ? 'The one in the chat' : 'Same as everyday', ''), ...S.models.map(m => new Option(m.name, m.name)));
      pick.value = S.models.some(m => m.name === S.defaults[key]) ? S.defaults[key] : '';
      pick.onchange = () => setDefault(key, pick.value);
      line.append(name, pick); jobs.append(line);
    }
    body.append(el('h3', '', 'Defaults'), el('p', 'quiet', 'The model for each kind of work. Claude follows this for every job it sends here.'), jobs);
  }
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
  input.oninput = () => { M.q = input.value.trim(); clearTimeout(typingWait); typingWait = setTimeout(findModels, 350); };
  field.append(icon('search'), input);
  body.append(el('h3', '', M.q ? 'Found on ollama.com' : 'New on ollama.com'), field);
  if (!M.list) body.append(el('p', 'quiet', 'Fetching the list.'));
  if (M.problem) body.append(el('p', 'quiet', M.problem));
  for (const m of M.list || []) {
    const box = el('div', 'entry model'), b = el('button');
    b.setAttribute('aria-expanded', M.open === m.name);
    b.append(el('b', '', m.name), el('small', '', m.about), el('small', '', [m.can.join(', '), m.updated && `updated ${m.updated}`, m.downloads && `${m.downloads} downloads`].filter(Boolean).join(' · ')));
    b.onclick = () => showVersions(m.name);
    box.append(b, icon('down'));
    if (M.open === m.name) {
      const list = el('div', 'versions'), v = M.versions[m.name];
      if (!v) list.append(el('p', 'quiet', 'Fetching the sizes.'));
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
