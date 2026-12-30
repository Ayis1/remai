// Small programs a model writes, shown in the split screen next to the chat.
// Each version is one page of HTML in apps/<step>.html. It gets an address of
// its own (remai-app://<step>/), no internet and no way into RemAI: what it
// loads and sends is limited to itself, by the rules in POLICY.
const fs = require('fs');
const path = require('path');

const MOST = 600000;
const POLICY =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data:; worker-src blob:; connect-src data: blob:; form-action 'none'; base-uri 'none'";
// Tells the split screen what goes wrong in it, and that it has loaded.
const EAR = `<script>(()=>{for(const k of ['RTCPeerConnection','webkitRTCPeerConnection'])delete window[k];const say=(kind,text)=>parent.postMessage({remai:kind,text:String(text).slice(0,600)},'*');addEventListener('error',e=>say('error',e.message?e.message+(e.lineno?' (line '+e.lineno+')':''):'Something it wants to load is not there: '+(e.target&&(e.target.src||e.target.href)||'')),true);addEventListener('unhandledrejection',e=>say('error',e.reason&&e.reason.message||e.reason));addEventListener('securitypolicyviolation',e=>say('error','It has no internet, so it cannot load '+e.blockedURI));const was=console.error;console.error=(...a)=>{say('error',a.map(x=>x&&x.message||String(x)).join(' '));was(...a)};addEventListener('load',()=>setTimeout(()=>say('ready',document.title),150))})()</script>`;

// A piece of code as a page. JavaScript alone gets a page that shows what it prints.
function pageOf(lang, text) {
  lang = String(lang || '').toLowerCase();
  if (/^(js|javascript|mjs)$/.test(lang))
    return `<!doctype html><meta charset="utf-8"><title>JavaScript</title><style>:root{color-scheme:light dark}body{margin:0;padding:18px;font:13px/1.6 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.error{color:light-dark(#b8223c,#ff8f9f)}</style><body><script>{const put=(cls,a)=>{const d=document.createElement('div');d.className=cls;d.textContent=a.map(x=>{if(typeof x==='string')return x;try{return x instanceof Error?String(x):JSON.stringify(x,null,2)??String(x)}catch{return String(x)}}).join(' ');document.body.append(d)};for(const k of['log','info','warn','error','debug']){const was=console[k];console[k]=(...a)=>{put(k,a);was.apply(console,a)}}addEventListener('error',e=>put('error',[e.message]))}</script><script type="module">\n${text.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  if (/^svg$/.test(lang) || /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text))
    return `<!doctype html><meta charset="utf-8"><title>Drawing</title><style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#fff}svg{max-width:96vw;max-height:96vh}</style><body>${text.replace(/<\?xml[^>]*>/, '')}`;
  return text;
}
const runs = (lang, text) => /^(html?|svg|js|javascript|mjs)$/i.test(lang || '') || /^\s*(<!doctype html|<html|<svg)[\s>]/i.test(text);

class Apps {
  constructor(root) {
    this.dir = path.join(root, 'apps');
    this.loose = new Map();
  }
  file(id) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('There is no such app.');
    return path.join(this.dir, id + '.html');
  }
  // A page a model made. The step of the chat it was made in is its name.
  save(id, html) {
    html = String(html || '');
    if (!html.trim()) throw new Error('There is no page. Give the whole page in html.');
    if (html.length > MOST) throw new Error('That page is too big.');
    if (!/<[a-z!][^>]*>/i.test(html)) throw new Error('That is not HTML. Give one whole page, with its style and script in it.');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(id), html);
    return html;
  }
  // Code from an answer, which the user wants to see at work. It is not kept.
  try(id, lang, text) {
    text = String(text);
    if (!runs(lang, text)) throw new Error('Only HTML, SVG and JavaScript run here.');
    this.file(id);
    if (this.loose.size > 20) this.loose.delete(this.loose.keys().next().value);
    this.loose.set(id, pageOf(lang, text));
    return id;
  }
  read(id) {
    if (this.loose.has(id)) return this.loose.get(id);
    try {
      return fs.readFileSync(this.file(id), 'utf8');
    } catch {
      throw new Error('This app is not kept any more.');
    }
  }
  // What the split screen gets when it asks for an address.
  answer(url) {
    let html;
    try {
      const u = new URL(url);
      if (u.pathname !== '/') throw 0;
      html = this.read(u.hostname);
    } catch {
      return new Response('Not here.', { status: 404 });
    }
    const at = /<head[^>]*>/i.exec(html) || /<html[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html),
      cut = at ? at.index + at[0].length : 0;
    return new Response(html.slice(0, cut) + EAR + html.slice(cut), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': POLICY, 'cache-control': 'no-store' }
    });
  }
  // The latest app of a chat: { id, name }
  static latest(c) {
    const p = c?.messages.flatMap(m => m.parts || []).findLast(p => p.app && p.status === 'done');
    return p ? { id: p.id, name: p.app.name } : null;
  }
}
module.exports = { Apps, runs, pageOf };
