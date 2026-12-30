// RemAI's own web search: a search engine in the hidden browser, and Wikipedia,
// GitHub and Stack Overflow asked directly when the question is one for them.
// It keeps a calm pace, remembers what it found for a day, and stops for a
// while when a site says no. It never tries to get around that.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const network = require('./network');
const { Browser } = require('./browser');
const { hold } = require('./line');

const ENGINE = process.env.REMAI_ENGINE || 'https://html.duckduckgo.com/html/',
  DIRECT = process.env.REMAI_DIRECT; // both for the tests
const PACE = +process.env.REMAI_PACE || 3000,
  DAY = 864e5,
  HOUR = 36e5,
  MANY = 400;
const nap = ms => new Promise(r => setTimeout(r, ms));
const SMALL = new Set(
  'the and for with from that this what when where which who why how are was were has have had does did can could should would will into about than then them they their there its not but you your our out use using used get make over under between after before all any new best vs der die das und een det og til med'.split(
    ' '
  )
);
const words = t => [
  ...new Set(
    (
      t
        .toLowerCase()
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .match(/[\p{L}\p{N}][\p{L}\p{N}.+#_-]*/gu) || []
    )
      .map(w => w.replace(/[.,-]+$/, ''))
      .filter(w => (w.length > 2 || /\d|[^\x00-\x7f]/.test(w)) && !SMALL.has(w))
  )
];
const root = w => (w.length > 5 ? w.slice(0, Math.max(5, w.length - 2)) : w); // so that "skills" finds "skill"

// Whether the results are about the question at all.
function fits(query, list) {
  const want = words(query.replace(/\b(site|filetype|intitle):\S+/g, ''));
  if (list.length < 2) return false;
  if (!want.length) return true;
  const shares = list.map(r => {
    const t = `${r.title} ${r.text} ${r.url}`.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
    return want.filter(w => t.includes(root(w))).length / want.length;
  });
  return Math.max(...shares) >= (want.length > 2 ? 0.5 : 1 / want.length) && shares.filter(s => s > 0).length >= 2;
}
// Who else to ask: a problem with code, a library or tool, a person, place or idea.
function askers(q) {
  const code =
    /\b(error|exception|undefined|cannot|failed|crash|compile|linker|segfault|stack ?trace|npm|python|javascript|typescript|rust|java|sql|regex|git|css|html|react|node\.?js|unreal|unity|cmake|powershell|bash)\b|\bc(\+\+|#)|[A-Za-z_]\w*(::|\(\)|\.\w+\()|\b[EC]\d{3,5}\b/i.test(
      q
    );
  return [
    /\b(github|repo|repository|library|package|plugin|open.?source|framework|releases?|changelog)\b/i.test(q) && 'github',
    code && 'stack',
    !code && /^(who|what|when|where)\b.{3,60}$|\b(history of|biography|meaning of|capital of|definition)\b/i.test(q) && 'wikipedia'
  ].filter(Boolean);
}
const strip = h =>
  String(h || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const bare = q => words(q.replace(/^(who|what|when|where) (is|are|was|were|did|does)( the| a| an)?/i, '')).join(' ');
const ASK = {
  wikipedia: [
    q => `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=2&srsearch=${encodeURIComponent(bare(q))}`,
    j =>
      j.query.search.map(r => ({
        title: `${r.title} (Wikipedia)`,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replaceAll(' ', '_'))}`,
        text: strip(r.snippet)
      }))
  ],
  github: [
    q =>
      `https://api.github.com/search/repositories?per_page=3&q=${encodeURIComponent(
        words(q)
          .filter(w => !/^(github|repo|repository|library|open|source|releases?|changelog)$/.test(w))
          .slice(0, 5)
          .join(' ')
      )}`,
    j =>
      j.items.map(r => ({
        title: `${r.full_name} (GitHub)`,
        url: r.html_url,
        text: `${r.description || ''} ${r.stargazers_count} stars, last changed ${String(r.pushed_at).slice(0, 10)}.`.trim()
      }))
  ],
  stack: [
    q =>
      `https://api.stackexchange.com/2.3/search/advanced?site=stackoverflow&order=desc&sort=relevance&pagesize=3&q=${encodeURIComponent(words(q).slice(0, 7).join(' '))}`,
    j =>
      j.items.map(r => ({
        title: `${strip(r.title)} (Stack Overflow)`,
        url: r.link,
        text: `${r.answer_count} ${r.answer_count === 1 ? 'answer' : 'answers'}${r.accepted_answer_id ? ', one accepted' : ''}, ${r.score} votes. ${(r.tags || []).join(', ')}`
      }))
  ]
};

const stopped = r => !!r.blocked || [202, 403, 418, 429].includes(r.status); // the search engine says no

class Web {
  constructor(dir) {
    Object.assign(this, { dir: path.join(dir, 'web'), root: dir, browser: new Browser() });
  }
  file(key) {
    return path.join(this.dir, crypto.createHash('sha256').update(key).digest('hex').slice(0, 32) + '.json');
  }
  had(key, age) {
    try {
      const f = this.file(key);
      if (Date.now() - fs.statSync(f).mtimeMs < age) return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      /* not asked before */
    }
    return null;
  }
  keep(key, value) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(key), JSON.stringify(value));
    const all = fs
      .readdirSync(this.dir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        const p = path.join(this.dir, f);
        let at = 0;
        try {
          at = fs.statSync(p).mtimeMs;
        } catch {
          /* gone */
        }
        return { p, at };
      })
      .sort((a, b) => b.at - a.at);
    all.forEach((f, i) => {
      if (i >= MANY || Date.now() - f.at > DAY) fs.rmSync(f.p, { force: true });
    });
    return value;
  }
  // One question at a time to the same place, from all programs on this PC together, with a pause between them.
  async calm(place, signal, fn) {
    let end;
    while (!(end = await hold(`web ${place} ${path.resolve(this.root)}`))) {
      if (signal?.aborted) throw new Error('stopped');
      await nap(200);
    }
    const f = path.join(this.dir, 'pace-' + place.replace(/\W/g, '_'));
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      let last = 0;
      try {
        last = fs.statSync(f).mtimeMs;
      } catch {
        /* the first */
      }
      await nap(Math.max(0, last + PACE + (Math.random() * PACE) / 2 - Date.now()));
      if (signal?.aborted) throw new Error('stopped');
      return await fn();
    } finally {
      fs.writeFileSync(f, '');
      await end();
    }
  }
  async direct(name, q, signal) {
    const [url, take] = ASK[name],
      u = new URL(url(q)),
      to = DIRECT ? DIRECT + '/' + name + u.search : u.href;
    try {
      const r = await network.as('Web search')(to, {
        headers: { 'User-Agent': 'RemAI', Accept: 'application/json' },
        signal: AbortSignal.any([signal, AbortSignal.timeout(7000)].filter(Boolean))
      });
      return r.ok ? take(await r.json()) : [];
    } catch (e) {
      if (signal?.aborted) throw e;
      return [];
    } // it only adds to the search
  }

  // Resolves to { list, good }. Throws { blocked } when the search engine does not want to be asked now.
  async search(query, signal) {
    query = query.replace(/\s+/g, ' ').slice(0, 300);
    const key = 'search ' + query.toLowerCase(),
      old = this.had(key, DAY);
    if (old) return old;
    const once = () =>
      this.calm('engine', signal, () =>
        network.note('Web search', ENGINE, () => this.browser.search(`${ENGINE}?q=${encodeURIComponent(query)}`, signal))
      ).then(
        r => (r.list.length || r.none || stopped(r) ? r : { ...r, problem: 'The search engine gave an empty page.' }),
        e => (signal?.aborted ? Promise.reject(e) : { problem: e.message })
      );
    const [r, ...more] = await Promise.all([
      once().then(r => (r.problem ? once() : r)),
      ...askers(query).map(n => this.direct(n, query, signal))
    ]);
    const blocked = stopped(r),
      list = [...(r.list || []), ...more.flat()].filter((x, i, all) => all.findIndex(y => y.url === x.url) === i),
      good = fits(query, list);
    if (blocked && !good) throw Object.assign(new Error('The search engine does not want to be asked now.'), { blocked: true, list });
    if (r.problem && !good) throw Object.assign(new Error(r.problem), { down: true });
    const NAMES = { wikipedia: 'Wikipedia', github: 'GitHub', stack: 'Stack Overflow' },
      by = [r.list?.length && 'DuckDuckGo', ...askers(query).map((n, i) => more[i]?.length && NAMES[n])].filter(Boolean);
    const out = { list: list.slice(0, 12), good, by };
    if (blocked) out.blocked = true;
    else if (list.length && !r.problem) this.keep(key, out);
    return out;
  }
  // The text of a page, with its links. Throws when it could not be read.
  async read(url, signal) {
    const key = 'page ' + url,
      old = this.had(key, HOUR);
    if (old) return old;
    const r = await this.calm(new URL(url).hostname, signal, () =>
      network.note('Reading a page', url, () => this.browser.read(url, signal))
    );
    if ([401, 403, 407, 429, 503].includes(r.status)) throw new Error(`The site does not let this page be read (${r.status}).`);
    if (r.status >= 400) throw new Error(`The page is not there (${r.status}).`);
    const text = (r.text || '').trim();
    if (
      text.length < 1500 &&
      /verify (that )?you are (a )?human|are you a robot|captcha|enable javascript|checking your browser|unusual traffic/i.test(text)
    )
      throw new Error('The site asks whether a person is reading, so RemAI stopped there.');
    if (text.length < 40) throw new Error('There is no text on this page that could be read.');
    return this.keep(key, { title: r.title, url: r.url, text, links: r.links || [] });
  }
  close() {
    this.browser.close();
  }
}
module.exports = { Web, fits, askers, words };
