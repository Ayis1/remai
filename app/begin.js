// What stands on the start page while something is missing: Ollama, or a model.
// It goes away by itself as soon as RemAI can be used.
const B = { state: '' };
// Models that can use tools, from large to small, with what they need on the graphics card.
const FIRSTMODELS = [['gemma4:12b', 7.7e9, 11e9, 'Good at most things, and sees pictures'], ['gemma4:e4b', 6.6e9, 9e9, 'Quick, and sees pictures'], ['qwen3.5:4b', 3.3e9, 5e9, 'Small and quick'], ['qwen3.5:2b', 2.7e9, 0, 'For a PC without a strong graphics card']];
const beginning = () => !!B.state && !B.skip && (B.state !== 'ready' || (B.counted && !S.models.length));

function drawBegin() {
  const box = $('begin'), on = beginning() && !S.id; was = !box.hidden; $('dock').classList.toggle('beginning', on); box.hidden = !on; if (!on) { box.replaceChildren(); if (was) grow(); return; }
  const got = B.state === 'ready', card = P.pc?.vram || 0, fits = FIRSTMODELS.filter(([, , need]) => need <= card), picks = (fits.length ? fits : FIRSTMODELS.slice(-1)).slice(0, 2), pulling = S.pull && !S.pull.finished;
  const now = JSON.stringify([B, picks, S.pull, CL.state, CL.plan, CL.opened]); if (B.drawn === now && box.firstChild) return; B.drawn = now;
  const step = (n, pic, name, about, state) => { const s = el('li', state), words = el('div'); words.append(el('b', '', name), el('p', '', about)); s.append(mark(state, state === 'done' ? 'check' : pic), words); if (state) s.setAttribute('aria-current', state === 'now' ? 'step' : 'false'); return s; };
  const main = (text, pic, fn) => primary(text, fn, { pic });

  const one = step(1, 'save', 'Install Ollama', got ? 'It is installed and running.' : B.state === 'failed' ? 'It is installed, but it did not start.' : 'The free program that runs the models on this PC.', got ? 'done' : 'now');
  if (B.state === 'missing') one.lastChild.append(answers(main('Get Ollama', 'out', () => window.open('https://ollama.com/download/windows'))), waitingLine('RemAI goes on by itself when it is installed.'));
  if (B.state === 'failed') one.lastChild.append(answers(main('Start it again', 'retry', connect)), el('p', 'hint', 'If that does not help, open Ollama from the Start menu.'));

  const two = step(2, 'cpu', 'Get a model', 'The part that thinks and writes. You can add others later and switch between them in any chat.', got ? 'now' : '');
  if (got && pulling) {
    const part = S.pull.total ? S.pull.completed / S.pull.total : 0, line = el('div', 'loading'); line.append(el('b', '', S.pull.name), el('span', '', S.pull.total ? `${gb(S.pull.completed)} of ${gb(S.pull.total)}, ${Math.round(part * 100)}%` : 'Starting the download'), button('Stop', () => remai.cancelPull())); two.lastChild.append(line, bar('Download', S.pull.completed, S.pull.total));
  } else if (got) {
    const list = el('div', 'starters');
    picks.forEach(([name, size, , about], i) => { const b = el('button', 'starter'), words = el('span'); words.append(el('b', '', name), el('small', '', about)); if (!i) words.firstChild.append(tag(card ? 'Fits your graphics card' : 'Runs on this PC', 'own')); b.append(words, el('span', 'size', gb(size)), icon('save')); b.setAttribute('aria-label', `Download ${name}, ${gb(size)}`); b.onclick = () => download(name); list.append(b); });
    two.lastChild.append(list); if (S.pull?.finished && !S.models.length) two.lastChild.append(el('p', 'bad', S.pull.message));
    two.lastChild.append(link('Choose another model', openShop));
  }
  const three = step(4, 'chat', 'Say something', 'Ask a question, or pick a project and let the model work in its folder.', '');
  // Claude is welcome, and nothing waits for it.
  const [words, more] = claudeSetup(edged), claude = step(3, 'share', 'Connect Claude', CL.state === 'ready' ? `Connected, on ${planName()}. It can answer in your chats and hand work to your models.` : `If you have a Claude plan, it can answer in your chats and hand work to your models.${CL.state === 'missing' ? '' : ' ' + words}`, CL.state === 'ready' ? 'done' : '');
  claude.querySelector('b').append(tag('Optional')); if (CL.state === 'ready') claude.lastChild.append(link('Start with Claude alone', () => { B.skip = true; S.model = CLAUDE; drawBegin(); controls(); $('input').focus(); })); else claude.lastChild.append(...more);
  const list = el('ol', 'begin-steps'); list.append(one, two, claude, three);
  box.replaceChildren(el('h2', '', got ? 'One thing left' : 'Let’s get you started'), el('p', 'lead', got ? 'Pick a model to download, and you can start.' : 'Two things to set up, once. After that the models run on your own PC, without an account.'), list);
}
function waitingLine(text) { const p = waitLine(text); p.classList.add('hint'); return p; }
// Somebody who installs Ollama does that outside of RemAI, so it looks again by itself.
setInterval(async () => { if (B.state !== 'missing' || document.hidden || B.looking) return; B.looking = true; try { if (await remai.status() !== 'missing') await connect(); } finally { B.looking = false; } }, 3000);
