// Connectors made in RemAI: a list of web requests to one service, written down
// as data. No program is written or run, so what you read on the card is all it can do.
const TYPES = ['string', 'number', 'boolean'];
const text = (v, max) =>
  String(v ?? '')
    .trim()
    .slice(0, max);

// The shape the model has to fill in when it drafts one.
const SHAPE = {
  type: 'object',
  required: ['name', 'about', 'base', 'keyIn', 'keyName', 'keyStart', 'tools'],
  properties: {
    name: { type: 'string' },
    about: { type: 'string' },
    base: { type: 'string' },
    keyIn: { type: 'string', enum: ['none', 'header', 'query'] },
    keyName: { type: 'string' },
    keyStart: { type: 'string' },
    tools: {
      type: 'array',
      minItems: 1,
      maxItems: 8,
      items: {
        type: 'object',
        required: ['name', 'about', 'method', 'path', 'inputs'],
        properties: {
          name: { type: 'string' },
          about: { type: 'string' },
          method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
          path: { type: 'string' },
          inputs: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'about', 'type', 'place', 'required'],
              properties: {
                name: { type: 'string' },
                about: { type: 'string' },
                type: { type: 'string', enum: TYPES },
                place: { type: 'string', enum: ['path', 'query', 'body'] },
                required: { type: 'boolean' }
              }
            }
          }
        }
      }
    }
  }
};

// A clean copy, or an error in plain words.
function check(d) {
  let base;
  try {
    base = new URL(d.base);
  } catch {
    throw new Error('The address of the service is not a web address.');
  }
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && here)) throw new Error('The service needs an https address.');
  if (base.username || base.password || base.search || base.hash)
    throw new Error('Use only the plain address of the service, without a key or a question mark.');
  const name = text(d.name, 32)
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  if (!name) throw new Error('Give the connector a name.');
  const tools = (d.tools || []).slice(0, 20).map(t => {
    const id = text(t.name, 48)
      .replace(/\W+/g, '_')
      .replace(/^_+|_+$/g, '');
    const path = text(t.path, 300).split('?')[0];
    if (!id) throw new Error('Every tool needs a name.');
    if (!/^\/[\w\-./{}~:@!$&'()*+,;=%]*$/.test(path) || path.startsWith('//') || path.includes('..'))
      throw new Error(`The path of ${id} has to start with one / and stay on the service.`);
    const inputs = (t.inputs || [])
      .slice(0, 20)
      .map(i => ({
        name: text(i.name, 60).replace(/[^\w.-]+/g, '_'),
        about: text(i.about, 300),
        type: TYPES.includes(i.type) ? i.type : 'string',
        place: path.includes(`{${i.name}}`) ? 'path' : ['query', 'body'].includes(i.place) ? i.place : 'query',
        required: !!i.required || path.includes(`{${i.name}}`)
      }))
      .filter(i => i.name);
    for (const [, hole] of path.matchAll(/\{([^}]*)\}/g))
      if (!inputs.some(i => i.name === hole)) inputs.push({ name: hole, about: '', type: 'string', place: 'path', required: true });
    const method = /^(GET|POST|PUT|PATCH|DELETE)$/.test(t.method) ? t.method : 'GET';
    return { name: id, about: text(t.about, 400), method, path, inputs };
  });
  if (!tools.length) throw new Error('A connector needs at least one tool.');
  if (new Set(tools.map(t => t.name)).size < tools.length) throw new Error('Two tools have the same name.');
  const keyIn = ['header', 'query'].includes(d.keyIn) ? d.keyIn : 'none';
  const keyName = keyIn === 'none' ? '' : text(d.keyName, 60);
  if (keyIn !== 'none' && !/^[\w-]+$/.test(keyName)) throw new Error('Say what the service calls its key, such as Authorization.');
  return {
    name,
    about: text(d.about, 300),
    base: base.href.replace(/\/$/, ''),
    keyIn,
    keyName,
    keyStart: keyIn === 'header' ? String(d.keyStart ?? '').slice(0, 20) : '',
    tools
  };
}

async function call(made, tool, args, key, signal) {
  const url = new URL(
    made.base +
      tool.path.replace(/\{([^}]*)\}/g, (_, n) => {
        const v = String(args[n] ?? '');
        if (!v || v === '.' || v === '..') throw new Error(`${n} is missing.`);
        return encodeURIComponent(v);
      })
  );
  if (url.origin !== new URL(made.base).origin) throw new Error('That is not an address of this service.');
  const headers = { Accept: 'application/json, text/*' },
    body = {};
  for (const i of tool.inputs)
    if (args[i.name] != null && i.place !== 'path') {
      if (i.place === 'query') url.searchParams.set(i.name, String(args[i.name]));
      else body[i.name] = args[i.name];
    }
  if (key && made.keyIn === 'header') headers[made.keyName] = made.keyStart + key;
  if (key && made.keyIn === 'query') url.searchParams.set(made.keyName, key);
  const send = tool.method !== 'GET' && Object.keys(body).length;
  if (send) headers['Content-Type'] = 'application/json';
  // A redirect could carry the key to another place, so it is reported instead of followed.
  const r = await fetch(url, {
    method: tool.method,
    headers,
    body: send ? JSON.stringify(body) : undefined,
    redirect: 'manual',
    signal: signal || AbortSignal.timeout(60000)
  });
  if (r.status >= 300 && r.status < 400) throw new Error(`The service points to another address: ${r.headers.get('location')}`);
  const out = (await r.text()).slice(0, 200000);
  if (!r.ok) throw new Error(`The service answered ${r.status}. ${out.slice(0, 500)}`);
  return out || `Done (${r.status}).`;
}
module.exports = { SHAPE, check, call };
