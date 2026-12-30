// The setup of a connector (MCP server) that the user pasted into a chat, the way
// makers write it down for Claude and other apps. RemAI reads it itself, so a model
// only says which one to add and never writes a command of its own.
const crypto = require('crypto');
const { Connectors } = require('./connectors');

const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u,
  EMPTY = /^\s*$|^<.*>$|^\[.*\]$|^\{.*\}$|^\$\{|^(your|insert|enter|paste|replace)[-_ ]|^x{3,}$|^\.{3,}$|_HERE$/i;
const plain = o => o && typeof o === 'object' && !Array.isArray(o),
  one = o => plain(o) && (typeof o.command === 'string' || typeof o.url === 'string');

// The end of the object that begins at i, or -1. Braces inside of texts do not count.
function closing(text, i) {
  for (let deep = 0, quoted = false; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') deep++;
    else if (c === '}' && !--deep) return i + 1;
  }
  return -1;
}
const read = t => {
  try {
    return JSON.parse(t);
  } catch {
    try {
      return JSON.parse(t.replace(/,(\s*[}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
};

// Returns [name, setup] for every connector in a text. name is empty where none was given.
function setupsIn(text) {
  const out = [];
  let rest = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') {
      rest += text[i];
      continue;
    }
    const end = closing(text, i),
      o = end > 0 ? read(text.slice(i, end)) : null;
    if (!plain(o)) continue; // perhaps the next one in it is whole
    if (one(o)) out.push([/"([^"\n]+)"\s*:\s*$/.exec(text.slice(0, i))?.[1] || '', o]);
    else {
      const all = o.mcpServers || o.servers || o.mcp?.servers || o;
      if (plain(all)) out.push(...Object.entries(all).filter(([, c]) => one(c)));
    }
    i = end - 1;
  }
  if (!/\bmcp\b|connector/i.test(rest)) return out;
  for (const line of rest.split('\n')) {
    const t = line.trim().replace(/^[`$>\s]+|`+$/g, ''),
      claude = /^claude mcp add\s+(.*?)\s+--\s+(\S.*)$/.exec(t),
      run = claude ? claude[2] : /^(npx|uvx|bunx)(\.cmd)?\s+\S/.test(t) ? t : '';
    if (run) {
      const [[, c]] = Object.entries(Connectors.parse('x', run));
      out.push([claude ? claude[1].split(/\s+/).at(-1) : '', c]);
      continue;
    }
    // Only addresses that look like a server, not the page or the code of one.
    for (const [u] of line.matchAll(/https?:\/\/[^\s"'<>`)\]]+/gi)) {
      const url = u.replace(/[.,;:!?]+$/, '');
      let a;
      try {
        a = new URL(url);
      } catch {
        continue;
      }
      if (/^mcp\./i.test(a.hostname) || /\/(mcp|sse)\/?$/i.test(a.pathname)) out.push(['', { url }]);
    }
  }
  return out;
}

// texts: what the user wrote in the chat. The latest setup with a name counts.
// Returns [{ id, name, setup, secrets }], or problem in place of setup.
function pasted(texts) {
  const found = new Map();
  for (const [given, raw] of texts.flatMap(t => setupsIn(String(t || '').slice(0, 60000)))) {
    let name = given;
    try {
      const args = raw.args ?? [],
        env = raw.env ?? {},
        headers = raw.headers ?? {};
      if (!Array.isArray(args) || !plain(env) || !plain(headers)) throw new Error('It is not written the way a setup is.');
      const flat = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])),
        c = raw.url ? { url: raw.url, headers: flat(headers) } : { command: raw.command, args: args.map(String), env: flat(env) };
      name = Object.keys(Connectors.parse(given, given ? 'x' : c.url || [c.command, ...c.args].map(a => `"${a}"`).join(' ')))[0];
      const [setup] = Object.values(Connectors.parse(name, JSON.stringify({ [name]: c }))),
        secrets = { ...c.env, ...c.headers };
      if (HIDDEN.test([setup.url, setup.command, ...(setup.args || []), ...Object.keys(secrets)].join('')))
        throw new Error('It has characters in it that cannot be seen.');
      const open = Object.entries(secrets)
        .filter(([, v]) => EMPTY.test(v))
        .map(([k]) => k);
      const id = `pasted ${name}-${crypto.createHash('sha256').update(JSON.stringify(setup)).digest('hex').slice(0, 6)}`;
      found.delete(name);
      found.set(name, {
        id,
        name,
        setup,
        secrets: Object.keys(secrets),
        ...(open.length
          ? {
              problem: `${open.join(' and ')} still has to be filled in. Tell the user to paste the setup with the real value under Connectors and skills, not in the chat.`
            }
          : {})
      });
    } catch (e) {
      name ||= 'connector';
      found.set(name, { id: `pasted ${name}`, name, secrets: [], problem: e.message });
    }
  }
  return [...found.values()];
}
module.exports = { pasted, setupsIn };
