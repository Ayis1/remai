// The Network tab: every request this chat caused, reply by reply.
const bytes = n => (n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1000).toFixed(1)} kB` : `${(n / 1e6).toFixed(1)} MB`);
const NET = { id: null, replies: [], open: new Set() };

async function loadNetwork() {
  const id = S.id;
  const got = id ? await remai.network(id) : [];
  if (S.id !== id) return;
  NET.id = id; NET.replies = got;
  if (P.tab === 'network' || P.tab === 'stats') drawPanel();
}
function netEvent(e) {
  if (e.id !== S.id) return;
  let r = NET.replies.find(r => r.reply === e.reply);
  if (!r) NET.replies.push(r = { reply: e.reply, list: [] });
  r.list[e.index] = e.entry;
  if (P.tab === 'network') drawPanel();
}
const outside = list => list.filter(e => e && !e.local);
function netTotals(list) {
  const out = outside(list), t = { requests: out.length, sent: 0, got: 0, ms: 0, hosts: {} };
  for (const e of out) { t.sent += e.sent; t.got += e.got; t.ms += e.ms || 0; t.hosts[e.host] = (t.hosts[e.host] || 0) + 1; }
  return t;
}
function netRows(t) {
  return rows([['Requests to the internet', fmt.n(t.requests)], ['Sent', bytes(t.sent), 'The text of the requests, without headers'], ['Received', bytes(t.got), 'The text of the answers, without headers'],
    ['Time waiting', t.requests ? fmt.s(t.ms) : null], ...Object.entries(t.hosts).map(([h, n]) => [h, `${n} ${n === 1 ? 'request' : 'requests'}`])]);
}

function drawNetwork() {
  const body = $('panel-body');
  const known = NET.id === S.id ? NET.replies : [];
  const all = known.flatMap(r => r.list);
  const out = [section('This chat', netRows(netTotals(all)), el('p', 'quiet', 'RemAI records its own requests. A connector that runs as a program on this PC makes its own, and those cannot be seen here.'))];
  let shown = 0;
  S.chat?.messages.forEach((m, i) => {
    const r = m.id && known.find(r => r.reply === m.id);
    if (!r?.list.length) return;
    shown++;
    const q = S.chat.messages.slice(0, i).findLast(x => x.role === 'user')?.content || '';
    const list = r.list.filter(Boolean), end = Math.max(...list.map(e => e.at + (e.ms ?? 0)), 1);
    out.push(section(q.slice(0, 60) || 'Reply', ...list.map((e, k) => requestNode(e, `${r.reply}/${k}`, end))));
  });
  if (!shown) out.push(el('p', 'quiet', 'Requests show up here when a reply is written.'));
  const y = body.scrollTop;
  body.replaceChildren(...out);
  body.scrollTop = y;
}
function requestNode(e, key, end) {
  const d = el('details', 'req');
  d.open = NET.open.has(key);
  d.ontoggle = () => NET.open[d.open ? 'add' : 'delete'](key);
  const top = el('summary'), state = e.problem || (e.status ? e.status : '');
  const line = el('span', 'line');
  line.append(el('b', '', e.what || e.path), el('span', e.problem || e.status >= 400 && e.method !== 'GET' ? 'bad' : '', String(state)), el('span', '', e.ms == null ? 'running' : fmt.s(e.ms)));
  const bar = el('span', 'when'), fill = el('i', e.local ? 'local' : '');
  fill.style.left = `${(e.at / end) * 100}%`; fill.style.width = `${Math.max(1, ((e.ms ?? end - e.at) / end) * 100)}%`;
  bar.append(fill);
  top.append(line, el('small', '', `${e.local ? 'This PC' : e.host} · ${bytes(e.sent)} sent · ${bytes(e.got)} received`), bar);
  d.append(top, rows([['For', e.who], ['Address', `${e.method} ${e.host}${e.path}`], ['Started', `${fmt.s(e.at)} in`], ['First answer', e.firstMs == null ? null : fmt.s(e.firstMs)]]));
  if (e.request) d.append(el('h4', '', 'Sent'), el('pre', '', e.request));
  if (e.response) d.append(el('h4', '', 'Received'), el('pre', '', e.response));
  return d;
}
