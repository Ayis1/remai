// The rules of the look: a token is a plain value and never uses another token, everything that is used exists,
// and colours, letters, corners and shadows are written as values in one place only. The parts of the interface
// are made in app/components only, and each of them has a story that can be drawn, in light and in dark.
// Usage: node tests/look.js
const fs = require('fs'),
  path = require('path'),
  assert = require('assert');
const app = path.join(__dirname, '..', 'app'),
  read = f => fs.readFileSync(path.join(app, f), 'utf8').replace(/\/\*[^]*?\*\//g, '');
const tokens = read('tokens.css'),
  sheets = ['components.css', 'style.css'].filter(f => fs.existsSync(path.join(app, f))).map(f => [f, read(f)]);

assert.ok(!/var\(|color-mix|light-dark|calc\(/.test(tokens), 'a token never uses another token');
const names = block => [...block.matchAll(/(--[\w-]+):/g)].map(m => m[1]),
  [, plain, light, dark] = /:root \{([^}]*)\}\s*\[data-theme=light\] \{([^}]*)\}\s*\[data-theme=dark\] \{([^}]*)\}/.exec(tokens);
assert.deepEqual(names(light), names(dark), 'light and dark have the same tokens');
const all = new Set([...names(plain), ...names(light)]);
assert.equal(all.size, names(plain).length + names(light).length, 'every token has one name');
console.log(`ok - ${all.size} tokens, none of them uses another`);

const code = sheets.map(([, s]) => s).join('\n'),
  sources = fs
    .readdirSync(app, { recursive: true })
    .map(f => f.replaceAll('\\', '/'))
    .filter(f => /\.tsx?$/.test(f))
    .map(f => [f, fs.readFileSync(path.join(app, f), 'utf8')]),
  scripts = sources.map(([, s]) => s).join('\n');
const own = new Set([
  ...names(code),
  ...[...scripts.matchAll(/(?:setProperty\(|[{,] )'(--[\w-]+)'/g)].map(m => m[1]),
  ...[...code.matchAll(/@property (--[\w-]+)/g)].map(m => m[1])
]);
for (const [, n] of code.matchAll(/var\((--[\w-]+)/g)) assert.ok(all.has(n) || own.has(n), `${n} is used, and is no token`);
for (const n of all) assert.ok(code.includes(`var(${n})`), `${n} is a token nobody uses`);
console.log('ok - every token that is used exists, and every token is used');

for (const [file, s] of sheets)
  for (const line of s.split('\n')) {
    if (line.startsWith('@font-face')) continue;
    const bad = t => assert.fail(`${file}: ${t} is written as a value. Use a token.\n${line.trim().slice(0, 200)}`);
    if (/#[0-9a-f]{3,8}\b/i.test(line.replace(/(mask[\w-]*: [^;]*)/g, '')) || /\b(rgb|hsl|light-dark)\(/.test(line)) bad('a colour');
    for (const [, p, v] of line.matchAll(/(?:^|[ ;{])(font-size|border-radius|gap|font-weight): ([^;}]+)/g))
      if (/\d(px|em)|^\d{3}/.test(v.replace(/calc\([^)]*\)[^)]*\)|- 1px/g, ''))) bad(`${p}: ${v}`);
    for (const [, p, v] of line.matchAll(/(?:^|[ ;{])((?:padding|margin)[\w-]*): ([^;}]+)/g))
      if ([...v.matchAll(/(?<![\d.])(\d+)px/g)].some(m => +m[1] > 1 && +m[1] < 32) && !/calc/.test(v)) bad(`${p}: ${v}`);
  }
console.log('ok - colours, letters, corners and room come from tokens');

// Made by hand somewhere else is made twice. The message box and the bar at the top are the only ones of their kind, and make their own buttons.
const made = sources.filter(([f]) => f.startsWith('components/'));
for (const [f, text] of sources)
  if (!f.startsWith('components/') && !['screens/chat/Composer.tsx', 'screens/frame/Header.tsx'].includes(f))
    text.split('\n').forEach((l, i) => {
      const hand =
        /<(?:select|textarea|progress|dialog)\b|<button[^>]*className="(?:btn|chip|icon|switch|link)\b|role="(?:switch|menuitemradio)"|(?<!<Icon name="\w+" )className="(?:may asked|wait|tag|path|mark|answers)[ "]|<svg className="i /.exec(
          l
        );
      if (hand && !l.includes('Edit your message')) assert.fail(`${f}:${i + 1} makes ${hand[0]} by hand. Use app/components.`);
    });
console.log('ok - no part of the interface is made by hand a second time');
require('child_process').execFileSync(
  process.execPath,
  [path.join(__dirname, '..', 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'],
  { cwd: path.join(__dirname, '..'), stdio: 'inherit' }
);
console.log('ok - the types are right');

(async () => {
  const dir = path.join(__dirname, '..', 'stories'),
    stories = fs
      .readdirSync(dir)
      .filter(f => f.endsWith('.stories.tsx'))
      .map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join('\n'),
    told = new Set([...stories.matchAll(/\bof: \[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/'(\w+)'/g)].map(x => x[1])));
  const parts = made.flatMap(([, text]) => [...text.matchAll(/^export (?:function|const) ([A-Z][a-z]\w*)/gm)].map(m => m[1]));
  assert.ok(parts.length > 30, `${parts.length} components`);
  assert.deepEqual(
    parts.filter(n => !told.has(n)),
    [],
    'every component has a story'
  );
  assert.deepEqual(
    [...told].filter(n => !parts.includes(n)),
    [],
    'every story is about a component'
  );
  const { _electron } = require('playwright-core'),
    it = await _electron.launch({
      executablePath: require('electron'),
      args: [path.join(__dirname, 'stories.js'), '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding'],
      env: { ...process.env, REMAI_UNSEEN: '1' }
    }),
    wrong = [];
  const page = await it.firstWindow();
  page.on('pageerror', e => wrong.push(e.message));
  page.on('console', m => m.type() === 'error' && wrong.push(m.text()));
  await page.reload();
  await page.waitForSelector('.story');
  const n = await page.locator('.story').count();
  assert.ok(n > 30, `${n} stories`);
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  for (const t of ['light', 'dark']) {
    // all of it on one picture
    await page.click(`#index [role=tab] >> text=${t[0].toUpperCase() + t.slice(1)}`);
    await page.addStyleTag({ content: 'body, #stories { height: auto !important; overflow: visible !important; }' });
    await page.screenshot({ path: path.join(__dirname, 'shots', `storybook-${t}.png`), fullPage: true });
  }
  await page.click('#stories .story:last-child .chip');
  assert.ok(await page.locator('#window[open]').count());
  await page.keyboard.press('Escape');
  assert.ok(!(await page.locator('#window[open]').count()));
  await page.locator('#press-twice .icon').click();
  assert.equal(await page.textContent('#press-twice .chip.bad'), 'Remove?', 'it asks once more');
  await page.locator('#on-or-off .switch').first().click();
  assert.equal(await page.getAttribute('#on-or-off .switch', 'aria-checked'), 'false');
  await it.close();
  assert.deepEqual(wrong, []);
  console.log(`ok - ${parts.length} components in ${n} stories, in light and dark`);
  console.log('all passed');
})().catch(e => {
  console.error(e);
  process.exit(1);
});
