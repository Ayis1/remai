// Draws a reply as its parts in order: thinking, tool steps and text.
const partsOf = m => m.parts?.length ? m.parts : [m.thinking && { kind: 'thinking', text: m.thinking }, m.content && { kind: 'text', text: m.content }].filter(Boolean);

function drawParts(box, list, m, writing) {
  const only = list.filter(p => p.kind === 'thinking').length === 1;
  list.forEach((p, i) => {
    let n = box.children[i], was = null;
    if (n && n.kind !== p.kind) { was = n; n = null; }
    if (!n) { n = p.kind === 'writing' ? writingNode() : p.kind === 'thinking' ? thoughtNode() : el('div', p.kind === 'text' ? 'md text' : 'step'); n.kind = p.kind; if (was) { n.opens = was.kind === 'writing' && was.classList.contains('open'); was.replaceWith(n); } else box.append(n); }
    if (p.kind === 'text') { if (n.shown !== p.text) { markdown(n, p.text); n.shown = p.text; if (writing) fadeIn(n); } }
    else if (p.kind === 'tool') drawStep(n, p);
    else if (p.kind === 'writing') drawWriting(n, p, m);
    else {
      const now = writing && i === list.length - 1, [line, body] = n.children;
      n.classList.toggle('over', !now);
      const st = only && m.stats?.thinking ? m.stats : null;
      const ms = st ? st.thinkMs : p.to - p.from, tokens = st ? st.thinking : p.tokens;
      line.children[1].textContent = now ? headline(p.text) : tokens ? `Thought for ${fmt.s(ms)}` : 'Thought process';
      line.lastChild.textContent = now ? running(m) : tokens ? `${fmt.n(tokens)} tokens` : '';
      if (n.shown !== p.text) { markdown(body, p.text); n.shown = p.text; if (writing) fadeIn(body); }
      if (now) body.scrollTop = body.scrollHeight; // folded, it shows the newest lines
    }
  });
  while (box.children.length > list.length) box.lastChild.remove();
}

// Folded, the last lines glide by while it thinks and one line is left after.
// Opened, every word is there. The choice holds for the next replies too.
function thoughtNode() {
  const n = el('div', 'thought'), line = el('button', 'line');
  line.append(alive(), el('span'), icon('down'), el('time'));
  n.append(line, el('div', 'md'));
  const show = on => { n.classList.toggle('open', on); line.setAttribute('aria-expanded', on); line.title = on ? 'Fold' : 'Show everything it thought'; };
  show(S.openThought);
  line.onclick = () => { S.openThought = !n.classList.contains('open'); show(S.openThought); remai.settings({ openThought: S.openThought }); };
  return n;
}
// Many models put a short title above each part of their thinking. The latest one says what it is busy with.
const headline = text => {
  const t = [...text.matchAll(/^[ \t]*(?:\*\*([^*\n]{3,70})\*\*:?|#{1,4} ([^\n]{3,70}))[ \t]*$/gm)].at(-1);
  return (t?.[1] || t?.[2] || 'Thinking').replace(/[*_`:]+/g, '').trim();
};

const STEP = {
  web_search: ['search', 'Searching the web', 'Searched the web', 'Search the web'],
  open_page: ['globe', 'Reading a page', 'Read a page', 'Open this page'],
  find_files: ['folder', 'Listing files', 'Listed files', 'List files'],
  search_files: ['search', 'Searching the project', 'Searched the project', 'Search the project'],
  read_file: ['folder', 'Reading a file', 'Read a file', 'Read a file'],
  edit_file: ['rename', 'Changing a file', 'Changed a file', 'Change this file'],
  run_command: ['check', 'Running a command', 'Ran a command', 'Run this command'],
  run_check: ['check', 'Running the check', 'Ran the check', 'Run the check'],
  ask_question: ['book', 'Asking a question', 'Asked a question', 'Ask a question'],
  look_back: ['search', 'Looking at a long result', 'Looked at a long result', 'Look at a long result'],
  summary: ['book', 'Memory is nearly full, summing up the earlier part', 'Summed up the earlier part', ''],
  note: ['rename', 'Hearing a note', 'Heard a note', ''],
  show_app: ['play', 'Making an app', 'Made an app', 'Make an app'],
  change_app: ['play', 'Changing the app', 'Changed the app', 'Change the app'],
  start_server: ['play', 'Starting the program of the project', 'Started the program of the project', 'Start this program'],
  stop_server: ['play', 'Looking after the program', 'Looked after the program', 'Look after the program'],
  claude_progress: ['book', 'Reading where Claude left off', 'Read where Claude left off', 'Read where Claude left off'],
  start_work: ['tray', 'Handing over work', 'Handed over work', 'Hand over this work'],
  find_extras: ['plug', 'Looking for skills and connectors', 'Looked for skills and connectors', 'Look for skills and connectors'],
  add_extra: ['plug', 'Adding it', 'Added', 'Add this'],
  make_skill: ['book', 'Keeping a skill', 'Kept a skill', 'Keep this skill'],
  use_skill: ['book', 'Reading a skill', 'Read a skill', 'Read this skill']
};
// Who searched or read, from the last line of what came back. See run in lib/search.js.
function through(result) {
  const t = /\[(?:Found|Read) with ([^\n]+)\]\s*$/.exec(result || '')?.[1]; if (!t) return null; const own = /^RemAI's own search(?:: (.+))?$/.exec(t); if (own) return { name: own[1] ? `RemAI, ${own[1]}` : 'RemAI', why: '' };
  const [, name, why] = /^(\w+), the backup(?:, because: (.+))?$/.exec(t) || []; return name ? { name, backup: true, why: why ? `The backup stepped in, because: ${why}` : 'The backup' } : null;
}
const ASKED = { query: 'Search', url: 'Address', path: 'File', html: 'Code', old: 'Replaced', new: 'With', from_line: 'From line', around: 'Lines around', regex: 'Pattern search', goal: 'Goal', content: 'Text' };
const NAMED = { cs: 'csharp', h: 'cpp', hpp: 'cpp', mjs: 'javascript', cjs: 'javascript', htm: 'html', yml: 'yaml', bat: 'dos', ps1: 'powershell', uproject: 'json' };
const langFor = (tool, key, file) => { const end = /\.(\w+)$/.exec(file || '')?.[1]?.toLowerCase(); return /_app$/.test(tool) ? 'html' : /^(old|new|content)$/.test(key) ? NAMED[end] || end || '' : ''; };
// Code as people read it: real lines, colours and a button to copy it.
function codeBox(name, text, lang) {
  const box = el('div', 'code'), head = el('header'), copy = el('button', '', 'Copy'), pre = el('pre'), code = el('code', '', text); copy.dataset.act = 'copy-code';
  if (hljs.getLanguage(lang) && text.length < 200000) code.innerHTML = hljs.highlight(text, { language: lang }).value;
  if (text.split('\n').some(l => l.length > 300)) pre.className = 'wrap'; // squeezed code would be one endless line
  head.append(el('span', '', name), copy); pre.append(code); box.append(head, pre); return box;
}
// What the model asked a tool for: short things as a list, code as code. What a change did to a file is shown below it already.
function askedFor(p) {
  const list = el('dl', 'asks'), blocks = [];
  for (const [k, v] of Object.entries(p.args || {})) {
    if (p.changes?.length && /^(old|new)$/.test(k)) continue;
    const name = ASKED[k] || k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()), solid = v && typeof v === 'object', text = solid ? JSON.stringify(v, null, 2) : String(v);
    if (solid ? text.length > 80 : text.includes('\n') || text.length > 400 || k === 'html') blocks.push(codeBox(name, text, solid ? 'json' : langFor(p.tool, k, p.args.path)));
    else list.append(el('dt', '', name), el('dd', '', solid ? JSON.stringify(v) : v === true ? 'Yes' : v === false ? 'No' : text || 'Nothing'));
  }
  return list.children.length || blocks.length ? [el('h4', '', 'Asked for'), ...(list.children.length ? [list] : []), ...blocks] : [];
}
// What a search found, one card for each page, so it is clear where one ends.
function foundPages(text) {
  const all = text.replace(/\s*\[(?:Found|Read) with [^\n]+\]\s*$/, '').split(/\n\n(?=Title: )/).map(t => /^Title: (.*)\nURL: (\S+)\n?([\s\S]*)$/.exec(t.trim())); if (!all.length || all.some(x => !x)) return null;
  const list = el('ol', 'found-pages'); for (const [, title, url, words] of all) { const l = el('li'); let site = url; try { site = new URL(url).hostname.replace(/^www\./, ''); } catch { /* shown as it is */ } const name = el('button', '', title || site); name.title = `Open ${url}`; name.onclick = () => { if (/^https?:/.test(url)) window.open(url); }; l.append(name, el('small', '', site), el('p', '', words.trim())); list.append(l); } return list;
}
function cameBack(text) {
  if (/^\s*[[{]/.test(text)) try { return codeBox('Data', JSON.stringify(JSON.parse(text), null, 2), 'json'); } catch { /* not data after all */ }
  return el('pre', '', text);
}
// Pictures of a message or from a connector. A click makes them big.
function shownPictures(list) {
  const f = el('span', 'seen'); for (const p of list) { const i = el('img'); i.alt = p.name; i.title = p.path || p.name; remai.picture(p.file).then(d => { if (d) i.src = d; else i.replaceWith(el('small', '', p.name)); }); i.onclick = () => f.classList.toggle('big'); f.append(i); } return f;
}
function drawStep(n, p) {
  const state = p.status + (p.ms || '') + (p.undone || '') + JSON.stringify(p.changes?.map(f => [f.kept, f.undone, ...f.blocks.map(b => [b.kept, b.undone])]));
  if (n.state === state) return;
  n.state = state;
  const own = p.type !== 'connector' && STEP[p.tool];
  const [pic, doing, did, wish] = own || ['plug', `Using ${p.server || 'a tool'}`, `Used ${p.server || 'a tool'}`, `Use ${p.server}`];
  const what = own ? String(p.args.query ?? p.args.url ?? p.args.path ?? p.args.command ?? p.args.text ?? p.args.pattern ?? p.app?.name ?? p.args.name ?? p.args.title ?? p.args.id ?? p.args.question ?? '') : p.tool;
  if (p.status === 'asking') { n.replaceChildren(askCard(p, own ? `${wish}?` : `${wish}: ${p.tool}?`, pic)); return; }
  const d = el('details'); d.open = n.opens ?? !!n.querySelector(':scope > details')?.open; delete n.opens;
  const label = el('summary');
  const way = own && p.type !== 'connector' && /^(web_search|open_page)$/.test(p.tool) ? through(p.result) : null;
  const end = { failed: 'did not work', refused: 'blocked', denied: 'you said no', stopped: 'stopped' }[p.status];
  label.append(icon(pic), el('b', '', p.status === 'done' ? did : p.status === 'running' ? doing : own ? wish : p.server ? wish : 'Unknown tool'), el('span', 'what', p.type === 'add' ? String(what).replace(/^pasted (.+)-[0-9a-f]{6}$/, '$1') : what), el('span', 'end', end || (p.ms ? fmt.s(p.ms) : '')));
  label.title = what;
  d.className = p.status;
  d.append(label, ...askedFor(p));
  if (way) d.append(el('h4', '', p.tool === 'open_page' ? 'Read by' : 'Found by'), el('p', 'by', way.name + (way.why ? `. ${way.why}` : '')));
  const pages = p.result && p.tool === 'web_search' && foundPages(p.result);
  if (p.result) d.append(el('h4', '', pages ? `Came back, ${pages.children.length} ${pages.children.length === 1 ? 'page' : 'pages'}` : 'Came back'), pages || cameBack(p.result));
  n.replaceChildren(d);
  if (p.pictures?.length) n.append(shownPictures(p.pictures));
  if (p.files?.length) { const b = el('button', 'chip shown'); b.append(icon('folder'), p.files.length === 1 ? `Show ${p.files[0]}` : `Show ${p.files.length} files`); b.title = `Opens the folder with ${p.files.join(', ')}`; b.onclick = () => remai.openFiles(p.server).catch(e => notice(clearError(e))); n.append(b); }
  if (p.app || p.job) { const b = el('button', 'chip shown'); b.append(icon(p.app ? 'play' : 'tray'), p.app ? `Open ${p.app.name}` : 'Open the job'); if (p.app) b.dataset.run = ''; b.onclick = () => (p.app ? showStage(true, { app: p.id, name: p.app.name }) : open(p.job)); n.append(b); }
  if (p.changes) n.append(changesPart(p, () => remai.undoEdit(S.id, p.id).then(() => { p.undone = Date.now(); drawStep(n, p); }), p.id, async (path, block, to) => { p.changes = await remai.review(S.id, p.id, path, block, to) || p.changes; drawStep(n, p); }));
}

// Nothing here is shortened: what is shown is exactly what would be sent.
// Characters that cannot be seen are spelled out, so nothing can hide in them.
const visible = s => s.replace(/[\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`);
function askCard(p, title, pic) {
  const card = el('div', 'ask');
  const head = el('h4'); head.append(icon(pic), title);
  const list = el('dl');
  for (const [k, v] of Object.entries(p.type === 'add' ? {} : p.args)) list.append(el('dt', '', k), el('dd', '', visible(typeof v === 'string' ? v : JSON.stringify(v, null, 2))));
  const row = el('div', 'answers');
  const button = (answer, text, cls) => { const b = el('button', cls, text); b.dataset.act = 'answer'; b.dataset.answer = answer; b.dataset.step = p.id; row.append(b); };
  button('once', p.type === 'add' ? 'Add' : 'Allow once', 'btn primary');
  if (p.always) button('always', 'Always allow', 'btn edged');
  button('no', p.type === 'add' ? 'Do not add' : 'Do not allow', 'btn edged');
  card.append(head, el('p', '', visible(p.why)), ...(list.firstChild ? [list] : []), row);
  return card;
}
