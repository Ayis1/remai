// What stands on the start page while something is missing: Ollama, or a model.
// It goes away by itself as soon as RemAI can be used.
const B = { state: '' };
// Models that can use tools, from large to small, with what they need on the graphics card.
const FIRSTMODELS = [['gemma4:12b', 7.7e9, 11e9, 'Good at most things, and sees pictures'], ['gemma4:e4b', 6.6e9, 9e9, 'Quick, and sees pictures'], ['qwen3.5:4b', 3.3e9, 5e9, 'Small and quick'], ['qwen3.5:2b', 2.7e9, 0, 'For a PC without a strong graphics card']];
const beginning = () => !!B.state && (B.state !== 'ready' || (B.counted && !S.models.length));

function drawBegin() {
  const box = $('begin'), on = beginning() && !S.id; was = !box.hidden; $('dock').classList.toggle('beginning', on); box.hidden = !on; if (!on) { box.replaceChildren(); if (was) grow(); return; }
  const got = B.state === 'ready', card = P.pc?.vram || 0, fits = FIRSTMODELS.filter(([, , need]) => need <= card), picks = (fits.length ? fits : FIRSTMODELS.slice(-1)).slice(0, 2), pulling = S.pull && !S.pull.finished;
  const now = JSON.stringify([B, picks, S.pull]); if (B.drawn === now && box.firstChild) return; B.drawn = now;
  const step = (n, pic, name, about, state) => { const s = el('li', state), mark = el('i', 'mark'), words = el('div'); mark.append(icon(state === 'done' ? 'check' : pic)); words.append(el('b', '', name), el('p', '', about)); s.append(mark, words); if (state) s.setAttribute('aria-current', state === 'now' ? 'step' : 'false'); return s; };
  const row = (...x) => { const r = el('div', 'answers'); r.append(...x); return r; }, main = (text, pic, fn) => pageButton(text, pic, fn, 'btn primary');

  const one = step(1, 'save', 'Install Ollama', got ? 'It is installed and running.' : B.state === 'failed' ? 'It is installed, but it did not start.' : 'The free program that runs the models on this PC.', got ? 'done' : 'now');
  if (B.state === 'missing') one.lastChild.append(row(main('Get Ollama', 'out', () => window.open('https://ollama.com/download/windows'))), waitingLine('RemAI goes on by itself when it is installed.'));
  if (B.state === 'failed') one.lastChild.append(row(main('Start it again', 'retry', connect)), el('p', 'hint', 'If that does not help, open Ollama from the Start menu.'));

  const two = step(2, 'cpu', 'Get a model', 'The part that thinks and writes. You can add others later and switch between them in any chat.', got ? 'now' : '');
  if (got && pulling) {
    const bar = el('progress'), part = S.pull.total ? S.pull.completed / S.pull.total : 0; if (S.pull.total) { bar.max = S.pull.total; bar.value = S.pull.completed; } bar.setAttribute('aria-label', 'Download');
    const line = el('div', 'loading'), stop = el('button', 'chip', 'Stop'); stop.onclick = () => remai.cancelPull(); line.append(el('b', '', S.pull.name), el('span', '', S.pull.total ? `${gb(S.pull.completed)} of ${gb(S.pull.total)}, ${Math.round(part * 100)}%` : 'Starting the download'), stop); two.lastChild.append(line, bar);
  } else if (got) {
    const list = el('div', 'starters');
    picks.forEach(([name, size, , about], i) => { const b = el('button', 'starter'), words = el('span'); words.append(el('b', '', name), el('small', '', about)); if (!i) words.firstChild.append(el('em', '', card ? 'Fits your graphics card' : 'Runs on this PC')); b.append(words, el('span', 'size', gb(size)), icon('save')); b.setAttribute('aria-label', `Download ${name}, ${gb(size)}`); b.onclick = () => download(name); list.append(b); });
    two.lastChild.append(list); if (S.pull?.finished && !S.models.length) two.lastChild.append(el('p', 'bad', S.pull.message));
    const more = el('button', 'text', 'Choose another model'); more.onclick = openShop; two.lastChild.append(more);
  }
  const three = step(3, 'chat', 'Say something', 'Ask a question, or pick a project and let the model work in its folder.', '');
  const list = el('ol', 'begin-steps'); list.append(one, two, three);
  const extra = el('p', 'aside'); extra.append(icon('plug'), el('span', '', 'Do you use Claude Code? Add a project on the left later, and Claude can hand work to your models.'));
  box.replaceChildren(el('h2', '', got ? 'One thing left' : 'Let’s get you started'), el('p', 'lead', got ? 'Pick a model to download, and you can start.' : 'Two things to set up, once. After that the models run on your own PC, without an account.'), list, extra);
}
function waitingLine(text) { const p = el('p', 'hint'); p.append(alive(), el('span', '', text)); return p; }
// Somebody who installs Ollama does that outside of RemAI, so it looks again by itself.
setInterval(async () => { if (B.state !== 'missing' || document.hidden || B.looking) return; B.looking = true; try { if (await remai.status() !== 'missing') await connect(); } finally { B.looking = false; } }, 3000);
