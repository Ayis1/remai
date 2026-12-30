// Checks on what a model changed: commands such as npm test, which the user
// approved for a project, and signs that a check passes without the work being done.
const { shell } = require('./run');

const SILENT = +process.env.REMAI_SILENT || 10 * 60000; // a command that says nothing for this long is stuck
const plain = s => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd();

async function command(text, folder, { signal, line = () => {} }) {
  const quiet = new AbortController();
  let timer;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => quiet.abort(), SILENT);
  };
  wait();
  let r;
  try {
    r = await shell(text, {
      cwd: folder,
      signal: AbortSignal.any([signal, quiet.signal]),
      line: l => {
        wait();
        line(l);
      }
    });
  } catch (e) {
    if (signal.aborted || !quiet.signal.aborted) throw e;
    return {
      ok: false,
      text: `${text} was stopped, because it said nothing for ${Math.round(SILENT / 60000)} minutes. It may be waiting for something.`
    };
  } finally {
    clearTimeout(timer);
  }
  const out = r.lines.map(plain).join('\n').trim();
  return { ok: r.code === 0, text: r.code === 0 ? `${text} passed.` : `${text} failed (${r.code}).\n${out || 'It said nothing.'}`, out };
}

/* ---------- Which files decide whether a check passes ---------- */
const TEST =
  /(^|[\\/])(tests?|__tests__|specs?|e2e)[\\/]|[\\/]?[^\\/]*([._-](test|spec|tests)|(?<=[a-z0-9])(Test|Tests|Spec))\.\w+$|(^|[\\/])(test_[^\\/]*|conftest)\.py$/;
const SETUP =
  /(^|[\\/])(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|\.npmrc|makefile|justfile|cmakelists\.txt|tox\.ini|pytest\.ini|setup\.cfg|pyproject\.toml|(vite|vitest|jest|playwright|babel|webpack|rollup|eslint|karma|cypress)[^\\/]*\.config\.\w+|\.?eslintrc[^\\/]*|\.mocharc[^\\/]*|tsconfig[^\\/]*\.json|[^\\/]*\.(bat|cmd|ps1|sh|csproj|sln))$/i;
const isTest = f => TEST.test(f),
  decides = f => isTest(f) || SETUP.test(f);

/* ---------- Signs of a check that passes for the wrong reason ---------- */
const SIGNS = [
  [
    'a skipped test',
    /\b(it|test|describe|context|suite)\s*\.\s*(skip|todo|fixme)\b|\bx(it|test|describe)\s*\(|@(Ignore|Disabled|Skip)\b|\[(Ignore|Skip)\b|\bpytest\.(mark\.)?(skip|xfail)|\bunittest\.(skip|expectedFailure)|#\[ignore|\bt\.Skip(Now|f)?\(|EAutomationTestFlags::Disabled|\bGTEST_SKIP\b/g
  ],
  ['a test that shuts out the others', /\b(it|test|describe|context|suite)\s*\.\s*only\b|\bf(it|describe)\s*\(/g],
  [
    'a check that is switched off',
    /@ts-(ignore|nocheck|expect-error)|eslint-disable|#\s*type:\s*ignore|#\s*noqa|#pragma\s+warning\s*\(\s*disable|NOLINT|--no-verify/g
  ],
  [
    'a function with nothing in it',
    /\bfunction\b[^\n(){};]*\([^\n(){}]*\)\s*\{\s*\}|=>\s*\{\s*\}|^[ \t]*(?!.*\b(if|for|while|switch|catch)\b)[\w:<>*&~ \t]+\([^\n(){}]*\)[ \t]*(const|override|noexcept|final|\s)*\{\s*\}|\bdef\s+\w+\([^)]*\)[^:\n]*:\s*(#[^\n]*\s*)?(pass|\.\.\.)\s*$/gm
  ],
  ['work that is left open', /\b(TODO|FIXME)\b|not (yet )?implemented|NotImplemented(Error|Exception)|\b(unimplemented|todo)!\(/gi],
  ['an error that is swallowed', /\bcatch\s*(\([^)]*\))?\s*\{\s*\}|\bexcept\b[^:\n]*:\s*pass\b/g]
];
const ASSERTS = /\b(assert\w*|expect|should|TestTrue|TestFalse|TestEqual|TestNotNull|EXPECT_\w+|ASSERT_\w+)\b\s*[.(]|^\s*assert\s/gm;
const many = (text, re) => (text.match(re) || []).length;
const filled = t => t.split('\n').filter(l => l.trim()).length;

// files: [{ path, was, now }] with the whole text before and after. Returns what somebody should look at.
function doubts(files) {
  const out = [];
  for (const { path: file, was, now } of files) {
    const name = file.split(/[\\/]/).pop(),
      old = was || '';
    for (const [what, re] of SIGNS) {
      const more = many(now, re) - many(old, re);
      if (more > 0) out.push(`${name}: ${what}${more > 1 ? `, ${more} times` : ''}.`);
    }
    const fewer = isTest(file) ? many(old, ASSERTS) - many(now, ASSERTS) : 0;
    if (fewer > 0) out.push(`${name}: ${fewer} fewer ${fewer === 1 ? 'assertion' : 'assertions'} in a test.`);
    const gone = filled(old) - filled(now);
    if (gone >= 20 && gone > filled(old) * 0.2) out.push(`${name}: ${gone} of ${filled(old)} lines are gone.`);
  }
  return out;
}
module.exports = { command, isTest, decides, doubts };
