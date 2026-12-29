// Movement while the model works: three dots with a wave through them, as if
// somebody is typing, a light that runs over the words, and new text that fades in.
const alive = () => { const i = el('i', 'alive'); i.append(el('i'), el('i'), el('i')); i.setAttribute('aria-hidden', 'true'); return i; };
const FADE = 450;
// Rows are drawn again while work goes on. This keeps their glow where it was, and all of them together.
const inStep = node => { node.style.setProperty('--beat', `-${Math.round(performance.now() % 4000)}ms`); return node; };

// Called after a part is drawn again. Text that arrived in the last moment is
// wrapped and continues its fade where it was, so redrawing does not restart it.
function fadeIn(node) {
  const now = performance.now(), total = node.textContent.length;
  const seen = node.arrived ||= [];
  const before = node.total ?? 0;
  if (total > before) seen.push({ from: before, at: now });
  node.total = total;
  while (seen.length && (now - seen[0].at > FADE || seen[0].from >= total)) seen.shift();
  if (!seen.length) return;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), cuts = [];
  for (let n, at = 0; (n = walker.nextNode()); at += n.length) if (at + n.length > seen[0].from) cuts.push([n, at]);
  for (const [n, start] of cuts) {
    const out = document.createDocumentFragment(), end = start + n.length;
    if (start < seen[0].from) out.append(n.data.slice(0, seen[0].from - start));
    seen.forEach((s, i) => {
      const a = Math.max(start, s.from), b = Math.min(end, seen[i + 1]?.from ?? Infinity);
      if (a >= b) return;
      const span = el('span', 'new', n.data.slice(a - start, b - start));
      span.style.animationDelay = `${Math.round(s.at - now)}ms`;
      out.append(span);
    });
    n.replaceWith(out);
  }
}

// Keeps the running time under way while nothing else changes.
setInterval(() => { if (live && !document.hidden) paint(); }, 500);
const running = m => { const s = Math.floor((Date.now() - m.at) / 1000); return s > 0 ? `${s} s` : ''; };

/* ---------- Waiting and finding nothing, the same everywhere ---------- */
// Grey cards in the shape of what is coming, with a line that says what is going on.
function loadingCards(words, n = 4) {
  const box = el('div', 'loading'), line = el('p', 'wait'); line.setAttribute('role', 'status'); line.append(alive(), el('span', '', words)); box.append(line);
  for (let i = 0; i < n; i++) { const c = el('div', 'ghost'); c.style.animationDelay = `${i * 0.12}s`; c.append(el('i'), el('i'), el('i')); box.append(c); }
  return box;
}
// actions: [[label, icon, function], ...]
function emptyState(pic, title, words, actions = []) {
  const box = el('div', 'nothing'), row = el('div', 'answers'); box.setAttribute('role', 'status');
  for (const [label, p, fn] of actions) { const b = el('button', 'chip'); b.type = 'button'; b.append(icon(p), label); b.onclick = fn; row.append(b); }
  box.append(icon(pic), el('b', '', title), el('p', '', words)); if (actions.length) box.append(row);
  return box;
}
// A button that shows it is at work: the moving dots and what it is doing.
function working(b, words) { b.disabled = true; b.classList.add('working'); b.replaceChildren(alive(), words); }
