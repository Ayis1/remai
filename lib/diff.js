// The lines that differ between two texts, as the blocks the rest of RemAI
// shows: [{ line, old, now }], with the line counted in the new text.
const MOST = 1500; // differing lines worth a careful look. Past that the whole middle is one block

function blocks(was, now) {
  const a = lines(was), b = lines(now); let top = 0, end = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  while (end < a.length - top && end < b.length - top && a.at(-1 - end) === b.at(-1 - end)) end++;
  const x = a.slice(top, a.length - end), y = b.slice(top, b.length - end), out = [];
  let i = 0, j = 0;
  const put = (p, q) => { if (p > i || q > j) out.push({ line: top + j + 1, old: x.slice(i, p).join('\n'), now: y.slice(j, q).join('\n') }); };
  for (const [p, q] of pairs(x, y)) { put(p, q); i = p + 1; j = q + 1; }
  put(x.length, y.length);
  return out;
}
const lines = t => (t ? t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []);

// Lines that stay, as pairs of places: the longest common run through both.
function pairs(x, y) {
  if (!x.length || !y.length || x.length > MOST || y.length > MOST) return [];
  const w = y.length + 1, best = new Uint16Array((x.length + 1) * w), out = [];
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i * w + j] = x[i] === y[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  for (let i = 0, j = 0; i < x.length && j < y.length;) { if (x[i] === y[j]) out.push([i++, j++]); else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++; else j++; }
  return out;
}
module.exports = { blocks };
