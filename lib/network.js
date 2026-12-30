// Records what a reply sends and receives. Each request belongs to the reply
// that caused it, also when several are being written at once.
const { AsyncLocalStorage } = require('async_hooks');
const http = require('http');
const { Readable } = require('stream');
const scope = new AsyncLocalStorage();
const KEEP = 20000; // characters of each body that are kept

const isLocal = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
// Everything inside fn is written down in list; tell(entry, index) reports changes.
const during = (list, tell, fn) => scope.run({ list, tell, from: performance.now() }, fn);

// fetch gives up after five minutes without a word. A model that is read from the disk can need longer.
const patient = (url, { method, headers, body, signal }) =>
  new Promise((ok, no) => {
    const r = http.request(url, { method, headers, signal }, res =>
      ok(new Response(Readable.toWeb(res), { status: res.statusCode, headers: { 'Content-Type': res.headers['content-type'] || '' } }))
    );
    r.on('error', no);
    r.end(body);
  });
const reach = (url, { patiently, ...init }) => (patiently ? patient(url, init) : fetch(url, init));

async function recorded(who, url, init = {}) {
  const s = scope.getStore();
  if (!s) return reach(url, init);
  const u = new URL(url),
    body = typeof init.body === 'string' ? init.body : init.body ? String(init.body) : '';
  // Sign-in requests carry secrets, so only their size is kept. Headers and what follows ? never are.
  const open = /^\s*[{[]/.test(body) && !/"(client_secret|refresh_token|access_token)"/.test(body);
  const start = performance.now();
  const e = {
    who,
    method: init.method || 'GET',
    host: u.host,
    path: u.pathname,
    local: isLocal(u.hostname),
    at: Math.round(start - s.from),
    sent: Buffer.byteLength(body),
    got: 0,
    status: 0,
    firstMs: null,
    ms: null,
    request: body
      ? open
        ? body.replace(/"images":\["[^\]]*\]/g, '"images":["(pictures)"]').slice(0, KEEP)
        : '(not kept, because it can hold a sign-in)'
      : '',
    response: ''
  };
  try {
    const m = JSON.parse(body);
    e.what = m.method === 'tools/call' ? m.params?.name : m.method || (m.model && 'chat');
  } catch {
    /* not JSON */
  }
  const i = s.list.push(e) - 1;
  const since = () => Math.round(performance.now() - start);
  const done = () => {
    if (e.ms == null) {
      e.ms = since();
      s.tell(e, i);
    }
  };
  s.tell(e, i);
  let res;
  try {
    res = await reach(url, init);
  } catch (err) {
    e.problem = err.cause?.code || err.name;
    done();
    throw err;
  }
  e.status = res.status;
  e.firstMs = since();
  if (!res.body) {
    done();
    return res;
  }
  const decoder = new TextDecoder();
  const secret = (!open && body) || /token|register/.test(u.pathname);
  const count = new TransformStream({
    transform(chunk, c) {
      e.got += chunk.byteLength;
      if (!secret && e.response.length < KEEP) e.response += decoder.decode(chunk, { stream: true }).slice(0, KEEP);
      c.enqueue(chunk);
    },
    flush: done
  });
  const out = new Response(res.body.pipeThrough(count), { status: res.status, statusText: res.statusText, headers: res.headers });
  Object.defineProperty(out, 'url', { value: res.url });
  init.signal?.addEventListener('abort', done, { once: true });
  return out;
}
// Writes down what the hidden browser did for a reply: where it went and how long it took. What it sent and got is not counted there.
async function note(who, url, fn) {
  const s = scope.getStore();
  if (!s) return fn();
  const u = new URL(url),
    start = performance.now(),
    e = {
      who,
      method: 'GET',
      host: u.host,
      path: u.pathname,
      local: isLocal(u.hostname),
      at: Math.round(start - s.from),
      sent: 0,
      got: 0,
      status: 0,
      firstMs: null,
      ms: null,
      request: '(opened in the hidden browser)',
      response: ''
    },
    i = s.list.push(e) - 1;
  s.tell(e, i);
  try {
    const r = await fn();
    e.status = r.status || 0;
    e.response = (r.text || (r.list || []).map(x => `${x.title}\n${x.url}`).join('\n')).slice(0, KEEP);
    e.got = Buffer.byteLength(r.text || '');
    return r;
  } catch (err) {
    e.problem = err.message;
    throw err;
  } finally {
    e.ms = Math.round(performance.now() - start);
    e.firstMs = e.ms;
    s.tell(e, i);
  }
}
const as = who => (url, init) => recorded(who, url, init);

const sum = list => {
  const out = { requests: 0, sent: 0, got: 0, hosts: {} };
  for (const e of list || [])
    if (!e.local) {
      out.requests++;
      out.sent += e.sent;
      out.got += e.got;
      out.hosts[e.host] = (out.hosts[e.host] || 0) + 1;
    }
  return out;
};
module.exports = { during, as, sum, note };
