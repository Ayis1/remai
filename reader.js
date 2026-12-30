// The hidden browser: RemAI started a second time, without a window, for
// reading pages. It has no logins, keeps nothing, and all it can do is give the
// text of a page back to the program that started it. See lib/browser.js.
const { app, BrowserWindow, session } = require('electron');
const net = require('net');
const os = require('os');
const path = require('path');
const { filter } = require('./lib/filter');

const pipe = process.argv.find(a => a.startsWith('--reader=')).slice(9),
  also = process.env.REMAI_READER_OPEN || '';
app.disableHardwareAcceleration();
app.setPath('userData', path.join(os.tmpdir(), 'remai-reader-' + process.pid));
app.commandLine.appendSwitch('disable-quic');
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');
app.on('window-all-closed', () => {}); // the next page needs a new one

// Runs apart from the page's own scripts, so the page cannot answer for it.
const TEXT = `(() => {
  for (const e of document.querySelectorAll('script,style,noscript,template,svg,iframe,nav,footer,aside,dialog,[aria-hidden=true],[role=navigation],[role=dialog],[id*=cookie i],[class*=cookie-b i],[class*=consent i]')) e.remove();
  const size = e => (e ? e.innerText.trim().length : 0), all = size(document.body), best = [...document.querySelectorAll('main,article,[role=main],#content,.markdown-body')].sort((a, b) => size(b) - size(a))[0], box = size(best) > 400 && size(best) > all * 0.3 ? best : document.body;
  if (!box) return { title: document.title, text: '' };
  for (const h of box.querySelectorAll('h1,h2,h3,h4')) h.prepend('#'.repeat(+h.tagName[1]) + ' ');
  for (const li of box.querySelectorAll('li')) li.prepend('- ');
  const text = box.innerText.replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim(), had = new Set(), links = [];
  for (const a of box.querySelectorAll('a[href]')) { const t = a.innerText.replace(/\\s+/g, ' ').trim(), u = a.href.split('#')[0]; if (t.length > 3 && /^https?:/.test(u) && u !== location.href.split('#')[0] && !had.has(u) && links.length < 40) { had.add(u); links.push([t.slice(0, 80), u]); } }
  return { title: document.title.slice(0, 300), text: text.slice(0, 400000), links };
})()`;
const RESULTS = `(() => ({
  blocked: !!document.querySelector('.anomaly-modal__modal, #challenge-form, form[action*=anomaly]'), none: !!document.querySelector('.no-results'),
  list: [...document.querySelectorAll('.result:not(.result--ad)')].map(r => { const a = r.querySelector('.result__a'); if (!a) return null; let u = a.href; try { u = new URL(u).searchParams.get('uddg') || u; } catch { return null; } return { title: a.innerText.trim().slice(0, 200), url: u, text: (r.querySelector('.result__snippet')?.innerText || '').trim().slice(0, 500) }; }).filter(x => x && /^https?:/.test(x.url)).slice(0, 10)
}))()`;
const nap = ms => new Promise(r => setTimeout(r, ms));

let count = 0,
  way;
// Makes a picture smaller. The bytes are opened in the sandbox of an empty page, never in this program itself.
async function shrink({ data }) {
  const s = session.fromPartition('page-' + ++count, { cache: false });
  await s.setProxy({ proxyRules: 'http=127.0.0.1:1;https=127.0.0.1:1', proxyBypassRules: '<-loopback>' });
  const w = new BrowserWindow({
      show: false,
      webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false }
    }),
    c = w.webContents;
  try {
    await c.loadURL('about:blank');
    const out = await Promise.race([
      c.executeJavaScriptInIsolatedWorld(7, [
        {
          code: `(async () => { const raw = Uint8Array.from(atob('${data.replace(/[^\w+/=]/g, '')}'), c => c.charCodeAt(0)); let b; try { b = await createImageBitmap(new Blob([raw])); } catch { return null; } const k = Math.min(1, 2048 / Math.max(b.width, b.height)), a = document.createElement('canvas'); a.width = Math.max(1, Math.round(b.width * k)); a.height = Math.max(1, Math.round(b.height * k)); const x = a.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, a.width, a.height); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, a.width, a.height); return a.toDataURL('image/jpeg', 0.92).split(',')[1]; })()`
        }
      ]),
      nap(20000)
    ]);
    if (!out) throw new Error('The picture could not be opened.');
    return { data: out };
  } finally {
    w.destroy();
  }
}
async function visit(m) {
  if (m.kind === 'picture') return shrink(m);
  const { url, kind } = m;
  const s = session.fromPartition('page-' + ++count, { cache: false }); // in memory, and new for every page
  await s.setProxy({ proxyRules: `http=127.0.0.1:${way.port};https=127.0.0.1:${way.port}`, proxyBypassRules: '<-loopback>' });
  let file = false;
  s.on('will-download', e => {
    file = true;
    e.preventDefault();
  });
  s.setPermissionRequestHandler((_w, _p, ok) => ok(false));
  s.setPermissionCheckHandler(() => false);
  s.webRequest.onBeforeRequest((d, ok) =>
    ok({
      cancel:
        !/^(https?|data|blob|about):/i.test(d.url) || ['image', 'media', 'font', 'object', 'webSocket', 'ping'].includes(d.resourceType)
    })
  );
  const w = new BrowserWindow({
      show: false,
      width: 1280,
      height: 1600,
      webPreferences: {
        session: s,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webgl: false,
        plugins: false,
        disableDialogs: true,
        spellcheck: false,
        autoplayPolicy: 'user-gesture-required'
      }
    }),
    c = w.webContents;
  c.setWindowOpenHandler(() => ({ action: 'deny' }));
  c.setAudioMuted(true);
  c.on('will-prevent-unload', e => e.preventDefault());
  let status = 0;
  c.on('did-navigate', (_e, _u, code) => {
    status = code;
  });
  try {
    let bad = null;
    const done = new Promise(ok => c.once('did-stop-loading', ok));
    await Promise.race([
      c.loadURL(url).catch(e => {
        bad = e;
      }),
      nap(15000)
    ]); // a page that never stops loading is read as it is then
    if (bad) await nap(300);
    if (file) throw new Error('This is a file to download, not a page.');
    if (bad && !/ERR_ABORTED/.test(bad.message))
      throw new Error(
        /PROXY|TUNNEL/.test(bad.message)
          ? 'The address could not be reached, or it is not a public one.'
          : `The page did not open (${/ERR_\w+/.exec(bad.message)?.[0] || 'no answer'}).`
      );
    if (bad && !status) throw new Error('This is a file to download, not a page.');
    await Promise.race([done, nap(1500)]);
    const look = () =>
      Promise.race([
        c.executeJavaScriptInIsolatedWorld(7, [{ code: kind === 'search' ? RESULTS : TEXT }]),
        nap(8000).then(() => {
          throw new Error('The page did not answer.');
        })
      ]);
    let r = await look();
    if (kind !== 'search' && (r.text || '').length < 400 && status < 400) {
      await nap(2500);
      r = await look();
    } // some pages write themselves late
    return { ...r, status, url: c.getURL() };
  } finally {
    w.destroy();
    s.clearStorageData().catch(() => {});
  }
}

app.whenReady().then(async () => {
  way = await filter(also);
  const s = net.connect(pipe);
  let rest = '',
    turn = Promise.resolve();
  s.setEncoding('utf8');
  s.on('error', () => app.exit());
  s.on('close', () => app.exit());
  s.on('data', t => {
    rest += t;
    const lines = rest.split('\n');
    rest = lines.pop();
    for (const l of lines) {
      const m = JSON.parse(l);
      turn = turn
        .then(() => visit(m))
        .then(
          r => ({ id: m.id, r }),
          e => ({ id: m.id, no: e.message })
        )
        .then(o => s.write(JSON.stringify(o) + '\n'));
    }
  });
});
