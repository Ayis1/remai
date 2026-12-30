// Small models often know which tool they want and get the form wrong. Here a
// call is read from plain text, and wrong names are put right when there is only
// one thing they can mean. Whether the call may happen is decided afterwards.
const OTHER_TOOLS = {
  read_file: ['read', 'open_file', 'view_file', 'view', 'cat', 'get_file'],
  search_files: ['grep', 'search', 'search_text', 'grep_search', 'find_text', 'ripgrep'],
  find_files: ['glob', 'list_files', 'ls', 'list', 'list_dir', 'list_directory', 'find'],
  edit_file: ['edit', 'str_replace', 'replace', 'write_file', 'write', 'create_file', 'update_file', 'apply_edit'],
  run_check: ['run_tests', 'test', 'check', 'run', 'run_command', 'bash', 'run_test'],
  ask_question: ['ask', 'question', 'ask_user'],
  web_search: ['search_web', 'google'],
  open_page: ['fetch', 'web_fetch', 'open_url']
};
const OTHER_ARGS = {
  path: ['file', 'filename', 'filepath', 'targetfile', 'name', 'relativepath'],
  text: ['query', 'search', 'q', 'pattern', 'regex', 'searchterm', 'content', 'string'],
  pattern: ['glob', 'path', 'name', 'query', 'filter', 'include', 'files'],
  old: ['oldstring', 'oldtext', 'oldstr', 'oldcode', 'search', 'find', 'original'],
  new: ['newstring', 'newtext', 'newstr', 'newcode', 'replace', 'replacement', 'content', 'updated'],
  from_line: ['startline', 'line', 'offset', 'start', 'from'],
  url: ['link', 'address', 'href'],
  query: ['q', 'search', 'text', 'searchterm'],
  question: ['text', 'query', 'message'],
  name: ['skill', 'skillname']
};
const flat = s =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const isObject = v => v && typeof v === 'object' && !Array.isArray(v);

// The tool that is meant, or nothing. names: what is offered.
function meant(name, names) {
  const n = flat(String(name || '').replace(/^(functions?|tools?|default_api)[.:/]/, ''));
  const same = names.filter(x => flat(x) === n);
  if (same.length === 1) return same[0];
  return names.find(x => OTHER_TOOLS[x]?.some(o => flat(o) === n));
}

// Puts one call right. schema: the parameters of the tool. Returns { args, fixed, problem }.
function fit(given, schema = {}) {
  const props = schema.properties || {},
    known = Object.keys(props),
    need = schema.required || [];
  let args = given,
    fixed = false;
  if (typeof args === 'string') {
    const o = loose(args);
    if (isObject(o)) args = o;
    else if (need.length === 1) args = { [need[0]]: args };
    fixed = true;
  }
  if (!isObject(args)) args = {};
  for (const wrap of ['arguments', 'parameters', 'args', 'input'])
    if (!props[wrap] && Object.keys(args).length === 1 && isObject(args[wrap])) {
      args = args[wrap];
      fixed = true;
    }
  const out = {},
    strange = [];
  for (const [k, v] of Object.entries(args)) {
    const to = props[k] ? k : known.find(p => flat(p) === flat(k));
    if (to && !(to in out)) {
      out[to] = v;
      fixed ||= to !== k;
    } else strange.push(k);
  }
  // Names that have to be there are looked for first, so "query" becomes the text that is searched and not the pattern.
  for (const want of [...need, ...known.filter(k => !need.includes(k))])
    if (!(want in out)) {
      const at = strange.findIndex(k => OTHER_ARGS[want]?.includes(flat(k)));
      if (at < 0) continue;
      out[want] = args[strange[at]];
      strange.splice(at, 1);
      fixed = true;
    }
  const missing = need.filter(k => !(k in out));
  if (missing.length === 1 && strange.length === 1) {
    out[missing.pop()] = args[strange.pop()];
    fixed = true;
  }
  for (const [k, v] of Object.entries(out)) {
    const type = props[k].type,
      now =
        type === 'string' && Array.isArray(v) && v.length === 1
          ? String(v[0])
          : type === 'string' && /^(number|boolean)$/.test(typeof v)
            ? String(v)
            : /^(integer|number)$/.test(type) && typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)
              ? Number(v)
              : type === 'boolean' && /^(true|false)$/i.test(v) && typeof v === 'string'
                ? /^true$/i.test(v)
                : type === 'array' && typeof v === 'string'
                  ? [v]
                  : v;
    if (now !== v) {
      out[k] = now;
      fixed = true;
    }
    if (v == null && !need.includes(k)) delete out[k];
  }
  const kept = known.length && schema.additionalProperties !== true ? {} : Object.fromEntries(strange.map(k => [k, args[k]]));
  return {
    args: { ...out, ...kept },
    fixed,
    problem: missing.length
      ? `${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} missing. This tool takes: ${known.map(k => k + (need.includes(k) ? '' : ' (may be left out)')).join(', ')}.`
      : ''
  };
}

// JSON as models write it: line breaks inside texts, Windows paths with single backslashes, a comma too many.
function loose(text) {
  text = text.trim();
  try {
    return JSON.parse(text);
  } catch {
    /* look closer */
  }
  let out = '',
    inside = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (!inside) {
      if (c === '"') inside = true;
      if (c === ',' && /^\s*[}\]]/.test(text.slice(i + 1))) continue;
      out += c;
      continue;
    }
    if (c === '"') inside = false;
    if (c === '\\') {
      if (/["\\/bfnrt]/.test(text[i + 1] || '') || /^u[0-9a-f]{4}/i.test(text.slice(i + 1))) {
        out += c + text[++i];
      } else out += '\\\\';
      continue;
    }
    out += c === '\n' ? '\\n' : c === '\r' ? '' : c === '\t' ? '\\t' : c;
  }
  try {
    return JSON.parse(out);
  } catch {
    return null;
  }
}
const value = s => {
  s = s.replace(/^\n|\n$/g, '');
  const v = /^\s*([[{]|-?\d+(\.\d+)?\s*$|(true|false)\s*$)/.test(s) ? loose(s) : null;
  return v ?? s;
};

// One piece of text that may be a call, or several.
function read(text) {
  const out = [];
  for (const m of text.matchAll(/<function=([\w.:-]+)>([\s\S]*?)(<\/function>|$)/g))
    out.push({
      name: m[1],
      arguments: Object.fromEntries(
        [...m[2].matchAll(/<parameter=([\w-]+)>([\s\S]*?)(?:<\/parameter>|(?=<parameter=)|$)/g)].map(p => [p[1], value(p[2])])
      )
    });
  if (out.length) return out;
  const data = loose(text);
  for (const o of data == null ? [] : Array.isArray(data) ? data : [data]) {
    if (!isObject(o)) return [];
    const f = isObject(o.function) ? o.function : o,
      name = f.name || f.tool || f.tool_name || (typeof f.function === 'string' && f.function),
      given = f.arguments ?? f.parameters ?? f.args ?? f.input ?? f.tool_input;
    if (typeof name !== 'string' || given === undefined) return [];
    out.push({ name, arguments: given });
  }
  if (out.length) return out;
  const py = /^\s*(?:print\()?([\w.]+)\(([\s\S]*?)\)\)?\s*$/.exec(text);
  if (!py) return [];
  const args = {};
  for (const m of py[2].matchAll(/(\w+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(-?\d+|true|false))/gi))
    args[m[1]] = m[4] !== undefined ? value(m[4].toLowerCase()) : (loose(`"${(m[2] ?? m[3]).replace(/\\'/g, "'")}"`) ?? m[2] ?? m[3]);
  return [{ name: py[1], arguments: args }];
}
// A call written as an answer. It has to be the end of the message and name a tool that is offered,
// so an answer that only shows an example stays an answer. Returns { calls, rest }.
function spoken(text, names) {
  const spots = [
    /<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>\s*|$)/g,
    /(<function=[\s\S]*)$/g,
    /```(?:json|tool_call|tool_code|python)?[ \t]*\n([\s\S]*?)\n?```\s*$/g,
    /(?:^|\n)[ \t]*((?:\{|\[\s*\{)[\s\S]*)$/g,
    /\[TOOL_CALLS\]\s*([\s\S]*)$/g
  ];
  for (const re of spots) {
    const hits = [...text.matchAll(re)];
    if (!hits.length) continue;
    const last = hits.at(-1);
    if (text.slice(last.index + last[0].length).trim()) continue;
    const calls = hits.flatMap(h => read(h[1])).map(c => ({ function: { name: meant(c.name, names), arguments: c.arguments } }));
    if (calls.length && calls.every(c => c.function.name)) return { calls, rest: text.slice(0, hits[0].index).trimEnd() };
  }
  return { calls: [], rest: text };
}
module.exports = { spoken, meant, fit };
