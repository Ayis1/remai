// Draws a reply as its parts in order: thinking, tool steps and text.
const partsOf = m => m.parts?.length ? m.parts : [m.thinking && { kind: 'thinking', text: m.thinking }, m.content && { kind: 'text', text: m.content }].filter(Boolean);

function drawParts(box, list, m, writing) {
  const only = list.filter(p => p.kind === 'thinking').length === 1;
  list.forEach((p, i) => {
    let n = box.children[i];
    if (!n) { n = p.kind === 'thinking' ? thoughtNode() : el('div', p.kind === 'text' ? 'md text' : 'step'); box.append(n); }
    if (p.kind === 'text') { if (n.shown !== p.text) { markdown(n, p.text); n.shown = p.text; if (writing) fadeIn(n); } }
    else if (p.kind === 'tool') drawStep(n, p);
    else {
      const open = writing && i === list.length - 1;
      n.classList.toggle('over', !open);
      const st = only && m.stats?.thinking ? m.stats : null;
      const ms = st ? st.thinkMs : p.to - p.from, tokens = st ? st.thinking : p.tokens;
      n.firstChild.firstChild.textContent = open ? 'Thinking' : tokens ? `Thought for ${fmt.s(ms)} · ${fmt.n(tokens)} tokens` : 'Thought process';
      n.firstChild.lastChild.textContent = open ? running(m) : '';
      if (n.shown !== p.text) { markdown(n.lastChild, p.text); n.shown = p.text; if (writing) fadeIn(n.lastChild); }
    }
  });
  while (box.children.length > list.length) box.lastChild.remove();
}

function thoughtNode() {
  const n = el('details', 'thought');
  const label = el('summary');
  label.append(el('span'), icon('down'), beat(), el('time'));
  n.append(label, el('div', 'md'));
  n.open = S.showThought;
  label.onclick = () => { S.showThought = !n.open; remai.settings({ showThought: S.showThought }); };
  return n;
}

const STEP = {
  web_search: ['search', 'Searching the web', 'Searched the web', 'Search the web'],
  open_page: ['globe', 'Reading a page', 'Read a page', 'Open this page'],
  find_files: ['folder', 'Listing files', 'Listed files', 'List files'],
  search_files: ['search', 'Searching the project', 'Searched the project', 'Search the project'],
  read_file: ['folder', 'Reading a file', 'Read a file', 'Read a file'],
  use_skill: ['book', 'Reading a skill', 'Read a skill', 'Read this skill']
};
function drawStep(n, p) {
  const state = p.status + (p.ms || '');
  if (n.state === state) return;
  n.state = state;
  const own = p.type !== 'connector' && STEP[p.tool];
  const [pic, doing, did, wish] = own || ['plug', `Using ${p.server || 'a tool'}`, `Used ${p.server || 'a tool'}`, `Use ${p.server}`];
  const what = own ? String(p.args.query ?? p.args.url ?? p.args.path ?? p.args.text ?? p.args.pattern ?? p.args.name ?? '') : p.tool;
  if (p.status === 'asking') { n.replaceChildren(askCard(p, own ? `${wish}?` : `${wish}: ${p.tool}?`, pic)); return; }
  const d = el('details');
  const label = el('summary');
  const end = { failed: 'did not work', refused: 'blocked', denied: 'you said no', stopped: 'stopped' }[p.status];
  label.append(icon(pic), el('b', '', p.status === 'done' ? did : p.status === 'running' ? doing : own ? wish : p.server ? wish : 'Unknown tool'), el('span', 'what', what), el('span', 'end', end || (p.ms ? fmt.s(p.ms) : '')));
  label.title = what;
  d.className = p.status;
  d.append(label, el('h4', '', 'Asked for'), el('pre', '', JSON.stringify(p.args, null, 2)));
  if (p.result) d.append(el('h4', '', 'Came back'), el('pre', '', p.result));
  n.replaceChildren(d);
}

// Nothing here is shortened: what is shown is exactly what would be sent.
// Characters that cannot be seen are spelled out, so nothing can hide in them.
const visible = s => s.replace(/[\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`);
function askCard(p, title, pic) {
  const card = el('div', 'ask');
  const head = el('h4'); head.append(icon(pic), title);
  const list = el('dl');
  for (const [k, v] of Object.entries(p.args)) list.append(el('dt', '', k), el('dd', '', visible(typeof v === 'string' ? v : JSON.stringify(v, null, 2))));
  const row = el('div', 'answers');
  const button = (answer, text, cls) => { const b = el('button', cls, text); b.dataset.act = 'answer'; b.dataset.answer = answer; b.dataset.step = p.id; row.append(b); };
  button('once', 'Allow once', 'btn primary');
  if (p.always) button('always', 'Always allow', 'chip');
  button('no', 'Do not allow', 'chip');
  card.append(head, el('p', '', p.why), list, row);
  return card;
}
