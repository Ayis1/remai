// Movement while the model works: a small soft shape that slowly turns and
// changes form, a light that runs over the words, and new text that fades in.
const alive = () => { const i = el('i', 'alive'); i.setAttribute('aria-hidden', 'true'); return i; };
const FADE = 450;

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
