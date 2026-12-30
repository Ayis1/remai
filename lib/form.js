// Answers in a fixed form. Claude says which fields it wants, as a JSON schema.
// Ollama holds the model to it, and what comes back is still checked here,
// because not every model listens.
const { print } = require('./circles');

const KINDS = {
  string: v => typeof v === 'string',
  number: v => typeof v === 'number' && isFinite(v),
  integer: Number.isInteger,
  boolean: v => typeof v === 'boolean',
  object: v => v && typeof v === 'object' && !Array.isArray(v),
  array: Array.isArray,
  null: v => v === null
};

// Refuses a form that is not one, while Claude is still listening.
function shape(form) {
  if (typeof form === 'string') {
    try {
      form = JSON.parse(form);
    } catch {
      throw new Error('The form is not valid JSON.');
    }
  }
  if (!KINDS.object(form)) throw new Error('The form has to be a JSON schema.');
  if (JSON.stringify(form).length > 6000) throw new Error('The form is too large. Ask for fewer fields.');
  if (form.type === 'object' ? !Object.keys(form.properties || {}).length : form.type !== 'array' || !form.items)
    throw new Error('The form has to be of type object with properties, or of type array with items.');
  const look = (s, at) => {
    if (!KINDS.object(s)) throw new Error(`The form is wrong at ${at}.`);
    for (const t of [s.type].flat()) if (t && !KINDS[t]) throw new Error(`The form names a type that does not exist: ${t}.`);
    if (s.$ref || s.oneOf || s.allOf) throw new Error('A form cannot use $ref, oneOf or allOf.');
    for (const [k, v] of Object.entries(s.properties || {})) look(v, `${at}.${k}`);
    if (s.items) look(s.items, `${at}[]`);
  };
  look(form, 'the top');
  return form;
}
// What is wrong with the data, in words the model understands.
function faults(v, s, at = '') {
  const name = at || 'the answer',
    types = [s.type].flat().filter(Boolean);
  if (types.length && !types.some(t => KINDS[t](v))) return [`${name} has to be ${types.join(' or ')}`];
  if (s.enum && !s.enum.includes(v)) return [`${name} has to be one of ${s.enum.join(', ')}`];
  if (Array.isArray(v))
    return [
      ...(s.minItems > v.length ? [`${name} needs at least ${s.minItems} items`] : []),
      ...(s.items ? v.flatMap((x, i) => faults(x, s.items, `${at}[${i}]`)) : [])
    ].slice(0, 6);
  if (KINDS.object(v))
    return [
      ...(s.required || []).filter(k => !(k in v)).map(k => `${at ? at + '.' : ''}${k} is missing`),
      ...Object.entries(s.properties || {}).flatMap(([k, x]) => (k in v ? faults(v[k], x, at ? `${at}.${k}` : k) : []))
    ].slice(0, 6);
  return [];
}
// The data in an answer: { data } or { why }.
function take(text, form) {
  text = String(text).trim();
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/.exec(text)?.[1],
    open = form.type === 'array' ? '[' : '{',
    shut = form.type === 'array' ? ']' : '}';
  let why = 'It is not valid JSON.';
  for (const t of [text, fenced, text.slice(text.indexOf(open), text.lastIndexOf(shut) + 1)]) {
    if (!t) continue;
    let data;
    try {
      data = JSON.parse(t);
    } catch {
      continue;
    }
    const wrong = faults(data, form);
    if (!wrong.length) return { data };
    why = wrong.join('. ') + '.';
  }
  return { why };
}
// The answers of several parts as one, when the form is a list or only lists. Otherwise null.
function together(form, all) {
  const once = l => {
    const had = new Set();
    return l.filter(x => {
      const p = print(x);
      return !had.has(p) && had.add(p);
    });
  };
  if (form.type === 'array') return once(all.flat());
  const names = Object.keys(form.properties);
  if (!names.every(k => form.properties[k].type === 'array')) return null;
  return Object.fromEntries(names.map(k => [k, once(all.flatMap(a => a[k] || []))]));
}
const ask = form => `Answer with JSON only, in exactly this form:\n${JSON.stringify(form)}`;
module.exports = { shape, faults, take, together, ask };
