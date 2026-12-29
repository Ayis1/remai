// A model that uses a tool writes the whole request first, such as the code of an
// app. Ollama hands over each token of it, so it can be watched while it is written.
// Models write a request in different ways; each gives { tool, args }, the last one unfinished.
function callsIn(raw) {
  // A closing mark that is only half there is not part of the text.
  const cut = (text, end) => { for (let n = Math.min(end.length, text.length); n; n--) if (text.endsWith(end.slice(0, n))) return text.slice(0, -n); return text; };
  if (raw.includes('<function=')) return raw.split('<function=').slice(1).map(part => {
    const args = {}, name = /^[^>\n]*/.exec(part)[0].trim();
    for (const p of part.split('<parameter=').slice(1)) { const head = /^([^>\n]+)>\n?/.exec(p); if (!head) continue; const end = p.indexOf('</parameter>'); args[head[1].trim()] = end < 0 ? cut(cut(p, '\n</parameter>'), '</parameter>').slice(head[0].length) : p.slice(head[0].length, end).replace(/\n$/, ''); }
    return { tool: name, args };
  });
  if (/call:[\w.-]+\{/.test(raw)) { const mark = '<|"|>'; return raw.split(/call:(?=[\w.-]+\{)/).slice(1).map(part => {
    const args = {}, name = /^[\w.-]+/.exec(part)[0]; let at = name.length + 1;
    for (;;) {
      const key = /^[\s,]*([\w-]+):/.exec(part.slice(at, at + 200)); if (!key) break; at += key[0].length;
      if (mark.startsWith(part.slice(at, at + mark.length)) && part.length - at < mark.length) break;
      if (part.startsWith(mark, at)) { at += mark.length; const end = part.indexOf(mark, at); if (end < 0) { args[key[1]] = cut(part.slice(at), mark); break; } args[key[1]] = part.slice(at, end); at = end + mark.length; }
      else { const plain = /^[^,}]*/.exec(part.slice(at))[0]; args[key[1]] = plain.trim(); at += plain.length; }
    }
    return { tool: name, args };
  }); }
  const name = /"name"\s*:\s*"([^"]+)"/.exec(raw); if (!name) return [];
  const args = {}; for (const m of raw.slice(Math.max(0, raw.search(/"(arguments|parameters)"/))).matchAll(/"([\w-]+)"\s*:\s*"((?:[^"\\]|\\[^u]|\\u[\da-f]{4})*)/gi)) try { args[m[1]] = JSON.parse(`"${m[2]}"`); } catch { /* half a sign, the rest comes with the next word */ }
  return [{ tool: name[1], args }];
}
const TELL = 120; // a short request is over before anybody can read it
const beingWritten = m => (m.writing?.length > TELL ? callsIn(m.writing).slice(-1).map(c => ({ kind: 'writing', ...c })) : []);

// Folded, the last lines glide by. Opened, everything is there, and it stays open when the step is done.
function writingNode() {
  const n = el('div', 'thought writing'), line = el('button', 'line'), pre = el('pre'); pre.append(el('code')); line.append(alive(), el('span'), icon('down'), el('time')); n.append(line, pre);
  const show = on => { n.classList.toggle('open', on); line.setAttribute('aria-expanded', on); line.title = on ? 'Fold' : 'Show what it writes'; };
  show(S.openCode); line.onclick = () => { S.openCode = !n.classList.contains('open'); show(S.openCode); remai.settings({ openCode: S.openCode }); n.shown = null; if (live) paint(); }; return n;
}
function drawWriting(n, p, m) {
  const [line, pre] = n.children, own = STEP[p.tool], long = Object.entries(p.args).sort((a, b) => b[1].length - a[1].length)[0] || ['', ''], name = p.args.name || p.args.title || p.args.path || '', rows = long[1].split('\n');
  line.children[1].textContent = [own ? own[1] : `Preparing ${p.tool}`, long[0] !== 'name' && name].filter(Boolean).join(': '); line.lastChild.textContent = `${rows.length} ${rows.length === 1 ? 'line' : 'lines'}`;
  const text = n.classList.contains('open') ? long[1] : rows.slice(-12).join('\n'); if (n.shown === text) return; n.shown = text;
  const lang = langFor(p.tool, long[0], p.args.path), below = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
  if (hljs.getLanguage(lang) && text.length < 40000) pre.firstChild.innerHTML = hljs.highlight(text, { language: lang }).value; else pre.firstChild.textContent = text;
  if (below || !n.classList.contains('open')) pre.scrollTop = pre.scrollHeight; // it follows, unless somebody scrolled up to read
}
