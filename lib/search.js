// Web search and page reading. RemAI does it itself first, see lib/web.js. When
// that brings nothing usable, services that return text step in: Exa, then
// Tavily, unless the user switched the backup off. One that is out rests, and
// nothing is sent to it until the rest is over, also after a restart.
const fs = require('fs');
const path = require('path');
const { Client, StreamableHTTPClientTransport } = require('@modelcontextprotocol/client');
const network = require('./network');
const { Web } = require('./web');

const EXA = process.env.REMAI_SEARCH || 'https://mcp.exa.ai/mcp';
const TAVILY = process.env.REMAI_TAVILY || 'https://api.tavily.com';
const MIN = 60000;
// How long the first rest is. It doubles while the service keeps failing.
const REST = {
  blocked: [30 * MIN, 24 * 60 * MIN],
  busy: [MIN, 60 * MIN],
  empty: [6 * 60 * MIN, 24 * 60 * MIN],
  key: [24 * 60 * MIN, 24 * 60 * MIN],
  down: [MIN, 30 * MIN]
};
const WHY = {
  blocked: 'the search engine wants a break',
  busy: 'limit reached',
  empty: 'credits used up',
  key: 'key not accepted',
  down: 'not answering'
};

class Out extends Error {} // the service cannot help now, whatever is asked
const out = (why, wait = 0) => Object.assign(new Out(WHY[why]), { why, wait });
const byStatus = (status, text = '') =>
  status === 401 || status === 403
    ? 'key'
    : [402, 432, 433].includes(status) || /credits?.{0,40}(exceed|exhaust|limit|used|insufficient)|insufficient.{0,20}credit/i.test(text)
      ? 'empty'
      : status === 429 || /rate.?limit|too many requests/i.test(text)
        ? 'busy'
        : status >= 500
          ? 'down'
          : '';
const waitOf = res => {
  const s = Number(res?.headers.get('retry-after'));
  return s > 0 ? s * 1000 : 0;
};

const listed = l => l.map(r => `Title: ${r.title}\nURL: ${r.url}\n${r.text}`).join('\n\n');
const SERVICES = {
  own: {
    name: 'RemAI itself',
    needsKey: false,
    async run({ query, url, max = 24000 }, _key, signal, web, last, pause) {
      if (url) {
        const p = await web.read(url, signal),
          links = p.links.map(([t, u]) => `${t}: ${u}`).join('\n');
        return `${p.title}\n${p.url}\n\n${p.text}${links && p.text.length + links.length < max ? `\n\nLinks on this page:\n${links}` : ''}`;
      }
      let r;
      try {
        r = await web.search(query, signal);
      } catch (e) {
        if (e.blocked) throw out('blocked');
        if (e.down) throw out('down');
        throw e;
      }
      if (r.blocked) pause(out('blocked'));
      if (r.good || (last && r.list.length))
        return { by: r.by, text: listed(r.list) + (r.good ? '' : '\n\n[These results may not fit the question well]') };
      throw new Error(r.list.length ? 'What was found does not fit the question. Try other words.' : 'Nothing was found.');
    }
  },
  exa: {
    name: 'Exa',
    needsKey: false,
    async run({ query, url, max }, key, signal) {
      let bad;
      const inner = network.as(query ? 'Web search' : 'Reading a page');
      const watched = async (u, init) => {
        const res = await inner(u, init);
        if (res.status >= 400 && init?.method === 'POST') bad = res;
        return res;
      };
      const client = new Client({ name: 'RemAI', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
      try {
        await client.connect(
          new StreamableHTTPClientTransport(new URL(EXA), { requestInit: { headers: key ? { 'x-api-key': key } : {} }, fetch: watched }),
          { signal, timeout: 20000 }
        );
        bad = null; // a refused greeting is part of finding the right version
        const r = await client.callTool(
          query
            ? { name: 'web_search_exa', arguments: { query, objective: query, numResults: 5 } }
            : { name: 'web_fetch_exa', arguments: { urls: [url], maxCharacters: max } },
          { signal, timeout: 45000 }
        );
        const text = (r.content || [])
          .filter(p => p.type === 'text')
          .map(p => p.text)
          .join('\n');
        if (r._meta?.['ai.exa/rateLimited']) throw out('busy');
        if (r.isError) {
          const why = byStatus(0, text);
          throw why ? out(why) : new Error(text);
        }
        return text;
      } catch (e) {
        if (signal?.aborted || e instanceof Out) throw e;
        const why = bad && byStatus(bad.status, e.message);
        if (why) throw out(why, waitOf(bad));
        throw /fetch failed|timed? ?out|ECONN|ENOTFOUND/i.test(`${e.message} ${e.cause?.code}`) ? out('down') : e;
      } finally {
        client.close().catch(() => {});
      }
    }
  },
  tavily: {
    name: 'Tavily',
    needsKey: true,
    async run({ query, url }, key, signal) {
      let res, body;
      try {
        res = await network.as(query ? 'Web search' : 'Reading a page')(TAVILY + (query ? '/search' : '/extract'), {
          method: 'POST',
          signal: AbortSignal.any([signal, AbortSignal.timeout(45000)].filter(Boolean)),
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify(query ? { query, max_results: 5 } : { urls: [url] })
        });
        body = await res.json().catch(() => ({}));
      } catch (e) {
        if (signal?.aborted) throw e;
        throw out('down');
      }
      if (!res.ok) {
        const why = byStatus(res.status);
        throw why ? out(why, waitOf(res)) : new Error(body.detail?.error || `Tavily answered ${res.status}.`);
      }
      if (query) return (body.results || []).map(r => `Title: ${r.title}\nURL: ${r.url}\n${r.content}`).join('\n\n');
      if (!body.results?.length) throw new Error(body.failed_results?.[0]?.error || 'The page could not be read.');
      return body.results[0].raw_content || '';
    }
  }
};

class Search {
  constructor(root, vault, changed = () => {}) {
    Object.assign(this, { root, vault, changed, file: path.join(root, 'search-rest.json'), rest: {}, web: new Web(root) });
    try {
      this.rest = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      /* nothing rests */
    }
  }
  // Keys are kept encrypted, each in its own file. '' removes one.
  key(id, value) {
    if (!SERVICES[id] || id === 'own') return '';
    const file = path.join(this.root, id === 'exa' ? 'search.dat' : `search-${id}.dat`);
    if (value != null) {
      if (value) fs.writeFileSync(file, this.vault.seal(value));
      else fs.rmSync(file, { force: true });
      this.wake(id);
    }
    try {
      return this.vault.open(fs.readFileSync(file, 'utf8'));
    } catch {
      return '';
    }
  }
  resting(id) {
    const r = this.rest[id];
    return r && r.until > Date.now() ? r : null;
  }
  // The backup is on until the user switches it off.
  backup(on) {
    const f = path.join(this.root, 'search.json');
    if (on != null) {
      fs.writeFileSync(f, JSON.stringify({ backup: !!on }));
      this.changed(this.status());
    }
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8')).backup !== false;
    } catch {
      return true;
    }
  }
  usable() {
    const more = this.backup();
    return Object.keys(SERVICES).filter(id => id === 'own' || (more && (!SERVICES[id].needsKey || this.key(id))));
  }
  // When something can be tried again, or 0 while a service is ready.
  outUntil() {
    const all = this.usable().map(id => this.resting(id)?.until || 0);
    return all.includes(0) ? 0 : Math.min(...all);
  }
  status() {
    return {
      until: this.outUntil(),
      backup: this.backup(),
      services: Object.entries(SERVICES).map(([id, s]) => ({
        id,
        name: s.name,
        key: !!this.key(id),
        needsKey: s.needsKey,
        until: this.resting(id)?.until || 0,
        why: WHY[this.resting(id)?.why] || ''
      }))
    };
  }
  keep() {
    fs.writeFileSync(this.file, JSON.stringify(this.rest));
    this.changed(this.status());
  }
  wake(id) {
    delete this.rest[id];
    this.keep();
  }
  sleep(id, { why, wait }) {
    const times = this.rest[id]?.why === why ? this.rest[id].times + 1 : 1,
      [first, most] = REST[why];
    this.rest[id] = { why, times, until: Date.now() + Math.max(wait, Math.min(most, first * 2 ** (times - 1))) };
    this.keep();
  }

  async run(wish, signal) {
    let problem;
    const able = this.usable().filter(id => !this.resting(id) || (id === 'own' && wish.url)); // a search engine that wants a break says nothing about pages
    for (const [i, id] of able.entries()) {
      try {
        const got = await SERVICES[id].run(wish, this.key(id), signal, this.web, i === able.length - 1, e => this.sleep(id, e)),
          text = got?.text ?? got;
        if (this.rest[id] && !this.resting(id)) this.wake(id);
        return text
          ? `${text}\n\n[${wish.query ? 'Found' : 'Read'} with ${id === 'own' ? `RemAI's own search${got.by?.length ? `: ${got.by.join(', ')}` : ''}` : `${SERVICES[id].name}, the backup${problem ? `, because: ${problem.message}` : ''}`}]`
          : 'Nothing was found.';
      } catch (e) {
        if (signal?.aborted) throw e;
        if (e instanceof Out) {
          this.sleep(id, e);
          problem ||= new Error(`${SERVICES[id].name}: ${e.message}.`);
        } else if (!problem || id === 'own') problem = e; // one bad page says nothing about the service
      }
    }
    throw problem && (wish.url || !this.outUntil()) ? problem : new Error(this.outText());
  }
  outText() {
    const t = this.outUntil();
    return `Web search is not available${t ? ` until about ${new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ' right now'}. Do not try again in this reply. Answer from what you know, and tell the user that it was not checked online and may be out of date.`;
  }
}
module.exports = { Search };
