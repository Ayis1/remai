// The rules of the look: a token is a plain value and never uses another token, everything that is used exists,
// and colours, letters, corners and shadows are written as values in one place only.
// Usage: node tests/look.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const app = path.join(__dirname, '..', 'app'), read = f => fs.readFileSync(path.join(app, f), 'utf8').replace(/\/\*[^]*?\*\//g, '');
const tokens = read('tokens.css'), sheets = ['components.css', 'style.css'].filter(f => fs.existsSync(path.join(app, f))).map(f => [f, read(f)]);

assert.ok(!/var\(|color-mix|light-dark|calc\(/.test(tokens), 'a token never uses another token');
const names = block => [...block.matchAll(/(--[\w-]+):/g)].map(m => m[1]), [, plain, light, dark] = /:root \{([^}]*)\}\s*\[data-theme=light\] \{([^}]*)\}\s*\[data-theme=dark\] \{([^}]*)\}/.exec(tokens);
assert.deepEqual(names(light), names(dark), 'light and dark have the same tokens');
const all = new Set([...names(plain), ...names(light)]); assert.equal(all.size, names(plain).length + names(light).length, 'every token has one name');
console.log(`ok - ${all.size} tokens, none of them uses another`);

const code = sheets.map(([, s]) => s).join('\n'), scripts = fs.readdirSync(app).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(app, f), 'utf8')).join('\n');
const own = new Set([...names(code), ...[...scripts.matchAll(/setProperty\('(--[\w-]+)'/g)].map(m => m[1]), ...[...code.matchAll(/@property (--[\w-]+)/g)].map(m => m[1])]);
for (const [, n] of code.matchAll(/var\((--[\w-]+)/g)) assert.ok(all.has(n) || own.has(n), `${n} is used, and is no token`);
for (const n of all) assert.ok(code.includes(`var(${n})`), `${n} is a token nobody uses`);
console.log('ok - every token that is used exists, and every token is used');

for (const [file, s] of sheets) for (const line of s.split('\n')) {
  if (line.startsWith('@font-face')) continue; const bad = t => assert.fail(`${file}: ${t} is written as a value. Use a token.\n${line.trim().slice(0, 200)}`);
  if (/#[0-9a-f]{3,8}\b/i.test(line.replace(/(mask[\w-]*: [^;]*)/g, '')) || /\b(rgb|hsl|light-dark)\(/.test(line)) bad('a colour');
  for (const [, p, v] of line.matchAll(/(?:^|[ ;{])(font-size|border-radius|gap|font-weight): ([^;}]+)/g)) if (/\d(px|em)|^\d{3}/.test(v.replace(/calc\([^)]*\)[^)]*\)|- 1px/g, ''))) bad(`${p}: ${v}`);
  for (const [, p, v] of line.matchAll(/(?:^|[ ;{])((?:padding|margin)[\w-]*): ([^;}]+)/g)) if ([...v.matchAll(/(\d+)px/g)].some(m => +m[1] > 1 && +m[1] < 32) && !/calc/.test(v)) bad(`${p}: ${v}`);
}
console.log('ok - colours, letters, corners and room come from tokens');
console.log('all passed');
