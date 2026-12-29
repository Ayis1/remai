// The split screen next to the chat. It shows small apps a model wrote, code
// from an answer, and pages on this PC, such as the one npm run dev serves.
// See lib/apps.js for what an app may do.
const T = { page: null, open: false, wide: 0, problems: [], servers: [], turn: 0, note: '', chat: null, pages: new Map() };
const stage = $('stage');

// What this chat can show: what stood here before, the newest app or runnable code in it, or the running page of its project.
function stageOffers() {
  if (T.page) return () => showStage(true, T.page);
  const last = [...$('thread').querySelectorAll('[data-run]')].at(-1), project = S.chat?.project || S.project, server = T.servers.find(s => s.url && !s.over && s.project === project);
  if (last) return () => last.click(); return server ? () => showStage(true, { url: server.url, name: projectName(server.project) || 'Page', project: server.project }) : null;
}
// The button is there only when it has something to open.
function offerStage() { $('split').hidden = !T.open && !stageOffers(); }
const toggleStage = () => (T.open ? showStage(false) : stageOffers()?.());
new MutationObserver(offerStage).observe($('thread'), { childList: true, subtree: true });

function showStage(on, page) {
  if (page) Object.assign(T, { page, problems: [], note: '', loaded: false });
  if (on) T.chat = S.id; T.open = on; stage.hidden = !on; $('split').setAttribute('aria-pressed', on); document.body.classList.toggle('staged', on);
  if (on) { if (P.open) showPanel(false); drawStage(); } else { stage.querySelector('iframe')?.remove(); T.drawn = ''; }
  offerStage();
}
// Each chat has its own. Going to another one closes it, and coming back opens it again.
function stageFor(id) { if (id && id === T.chat) return; T.pages.set(T.chat, T.open ? T.page : null); T.chat = id; const page = id && T.pages.get(id); if (page) showStage(true, page); else if (T.open) showStage(false); if (!page) T.page = null; offerStage(); }
$('split').onclick = toggleStage;

const addressOf = p => (p?.app ? `remai-app://${p.app}/` : p?.url || '');
function drawStage() {
  if (!T.open || !T.page) return;
  const p = T.page, server = p?.project && T.servers.find(s => s.project === p.project), now = JSON.stringify([addressOf(p), T.turn]);
  const head = el('header'), bar = el('div', 'bar drag'), name = el('b', '', p.name); name.title = p.name;
  bar.append(name);
  const again = iconButton('retry', p.app ? 'Start it again' : 'Load the page again'); again.onclick = () => { T.turn++; T.problems = []; drawStage(); }; bar.append(again);
  if (p.app && !p.loose) { const save = iconButton('save', 'Save it as a file'); save.onclick = async () => { const f = await remai.saveApp(p.app, p.name).catch(e => { T.note = clearError(e); }); if (f) T.note = `Saved as ${f}.`; drawStage(); }; bar.append(save); }
  if (p.url) { const out = iconButton('out', 'Open it in your browser'); out.onclick = () => remai.openOutside(p.url); bar.append(out); }
  const close = iconButton('close', 'Close the split screen (Ctrl J)'); close.onclick = () => showStage(false); bar.append(close); head.append(bar);
  // Where a page of this PC comes from. It is only shown, because the page follows from what runs.
  if (p.url) { const at = el('p', 'from'); at.append(icon('globe'), el('span', '', p.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))); head.append(at); }
  if (server) { const row = el('p', 'serving'), stop = el('button', 'chip', 'Stop it'); stop.onclick = async () => { working(stop, 'Stopping'); await remai.stopServer(p.project); T.page = null; showStage(false); }; row.append(el('i', 'light on'), el('span', '', server.command), stop); head.append(row); }
  if (T.note) head.append(el('p', 'quiet', T.note));
  if (T.problems.length) {
    const box = el('details', 'wrong'), fix = el('button', 'chip', 'Ask the model to repair it'); box.open = T.showWrong; box.ontoggle = () => { T.showWrong = box.open; };
    box.append(el('summary', '', plural(T.problems.length, 'problem')), el('pre', '', T.problems.join('\n')));
    fix.onclick = () => { $('input').value = `${p.name} goes wrong:\n${T.problems.join('\n')}\nRepair it.`; grow(); controls(); $('input').focus(); }; if (S.chat && !p.loose) box.append(fix); head.append(box);
  }
  const old = stage.querySelector('iframe');
  if (stage.firstElementChild?.tagName !== 'HEADER' || !T.drawn) stage.replaceChildren(head, el('div', 'grip')); else stage.firstElementChild.replaceWith(head);
  if (T.drawn === now && old) return;
  T.drawn = now; stage.querySelector('iframe')?.remove();
  const frame = el('iframe'); frame.title = ''; frame.name = 'stage'; frame.setAttribute('aria-label', p.name); // its own origin, so it cannot reach this window
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock'); frame.src = addressOf(p); stage.append(frame);
  grip();
}
// Pull the edge to share the room.
function grip() {
  const g = stage.querySelector('.grip'), set = w => { T.wide = Math.round(Math.max(320, Math.min(w, innerWidth - ($('sidebar').offsetWidth || 0) - 380))); stage.style.width = T.wide + 'px'; };
  if (T.wide) set(T.wide);
  g.onpointerdown = e => { g.setPointerCapture(e.pointerId); stage.classList.add('pulled'); g.onpointermove = m => set(innerWidth - m.clientX); g.onpointerup = () => { g.onpointermove = g.onpointerup = null; stage.classList.remove('pulled'); remai.settings({ stage: T.wide }); }; };
}
addEventListener('resize', () => { if (T.open && T.wide) grip(); });

// What the page in it says: that it loaded, and what goes wrong.
addEventListener('message', e => {
  const p = T.page, frame = stage.querySelector('iframe'); if (!p?.app || !frame || e.source !== frame.contentWindow || e.origin !== `remai-app://${p.app}`) return;
  const { remai: kind, text } = e.data || {};
  if (kind === 'error' && T.problems.length < 20 && !T.problems.includes(text)) { T.problems.push(String(text)); drawStage(); }
  if (kind === 'ready') { T.loaded = true; remai.appSaid(p.app, T.problems); }
});
function stageEvent(e) {
  if (e.type === 'servers') { T.servers = e.list; if (T.open) drawStage(); offerStage(); return; }
  if (e.chat && e.chat !== S.id) { if (e.page.app) remai.appSaid(e.page.app, null); return; } // the user looks at something else
  T.chat = S.id; T.turn++; showStage(true, e.page);
}
async function runCode(lang, text) { try { const app = await remai.runCode(lang, text); showStage(true, { app, name: 'Code from the answer', loose: true }); } catch (e) { notice(clearError(e)); } }
const canRun = (lang, text) => /^(html?|svg|js|javascript|mjs)$/i.test(lang || '') || /^\s*(<!doctype html|<html|<svg)[\s>]/i.test(text);
remai.servers().then(l => { T.servers = l; offerStage(); });
