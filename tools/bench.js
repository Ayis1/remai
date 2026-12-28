// Compares installed models on this PC: writing code that is then run, and
// finding planted bugs without inventing any. A small test, good for picking
// between models, not a general benchmark.
// Usage: [THINK=1] [ONLY=audit] node tools/bench.js model [model ...]
// Without THINK, models that always think do so as little as they can.
const vm = require('vm');
const LIMIT = process.env.THINK ? 120000 : 60000, PATIENCE = 2; // a model that is late this often is too slow here
const THINK = !!process.env.THINK, AUDIT = process.env.ONLY === 'audit', SOME = /^\d/.test(process.env.ONLY || '') ? process.env.ONLY.split(',').map(Number) : null; // SOME: just these coding tasks
const BASE = 'http://127.0.0.1:11434';
const code = [
  ['Write a JavaScript function mergeIntervals(list) that takes [start,end] pairs in any order and returns merged, sorted intervals. Touching intervals such as [1,2],[2,3] merge. Do not change the input.', 'const a=[[5,6],[1,3],[2,4],[4,5],[8,9]];const r=JSON.stringify(mergeIntervals(a));r==="[[1,6],[8,9]]"&&a[0][0]===5&&mergeIntervals([]).length===0&&JSON.stringify(mergeIntervals([[1,10],[2,3]]))==="[[1,10]]"'],
  ['Write a JavaScript function parseCsv(text) returning an array of rows of strings. Support quoted fields with commas, escaped quotes ("") and line breaks inside quotes, and both \\n and \\r\\n. A trailing line break adds no row.', 'JSON.stringify(parseCsv(\'a,"b,1"\\r\\n"x ""y""","l1\\nl2"\\n\'))===JSON.stringify([["a","b,1"],["x \\"y\\"","l1\\nl2"]])&&JSON.stringify(parseCsv("a,,"))===\'[["a","",""]]\''],
  ['Write a JavaScript class Cooldowns. constructor(now) takes a function returning ms. start(id, ms) starts a cooldown. ready(id) tells whether it is over (unknown ids are ready). reduce(id, percent) removes that percent of the REMAINING time. left(id) returns ms left, never below 0.', 'let t=0;const c=new Cooldowns(()=>t);c.start("a",1000);t=200;c.reduce("a",50);const x=c.left("a");t=600;x===400&&c.ready("a")&&c.left("a")===0&&c.ready("zz")&&c.left("zz")===0'],
  ['Write a JavaScript function topoSort(deps) where deps maps a name to an array of names it needs first. Return an array with every name (also names that only appear as needs) after its needs. Throw an Error if there is a cycle.', 'const o=topoSort({a:["b","c"],b:["d"],c:["d"]});let e=0;try{topoSort({a:["b"],b:["a"]})}catch(x){e=1};o.length===4&&o.indexOf("d")<o.indexOf("b")&&o.indexOf("c")<o.indexOf("a")&&e===1&&topoSort({constructor:["x"]}).join()==="x,constructor"'],
  ['Write a JavaScript function evalExpr(s) that evaluates + - * / ^ with parentheses, unary minus and decimals, without eval or Function. ^ binds tightest and is right-associative, and -2^2 is -4.', 'evalExpr("2+3*4")===14&&evalExpr("2^3^2")===512&&evalExpr("-2^2")===-4&&evalExpr("-(1.5+0.5)*3")===-6&&evalExpr("8/2/2")===2&&evalExpr("2^-1")===0.5'],
  ['Write a JavaScript function damage({ base, crit, critMult = 1.5, armor, pierce = 0 }). Effective armor is armor * (1 - pierce). Reduction is effective / (effective + 100). Negative effective armor raises damage: the multiplier is then 2 - 100 / (100 - effective). Apply critMult if crit is true. Round down to a whole number at the end only.', 'damage({base:100,crit:false,armor:100})===50&&damage({base:101,crit:true,armor:50,pierce:.5})===121&&damage({base:100,crit:false,armor:-100})===150&&damage({base:10,crit:false,armor:0})===10']
];
// [code, what a correct report must mention, or null when there is nothing wrong]
const audit = [
  ['void UInventory::RemoveItems(FName Id)\n{\n\tfor (int32 i = 0; i < Items.Num(); ++i)\n\t{\n\t\tif (Items[i].Id == Id)\n\t\t{\n\t\t\tItems.RemoveAt(i);\n\t\t}\n\t}\n}', /skip|i--|--i|backward|reverse|shift|RemoveAll/i],
  ['void UCombat::ApplyDot(AActor* Target, float Dps, float Seconds)\n{\n\tFTimerHandle Handle;\n\tGetWorld()->GetTimerManager().SetTimer(Handle, [Target, Dps]()\n\t{\n\t\tTarget->TakeDamage(Dps, FDamageEvent(), nullptr, nullptr);\n\t}, 1.0f, true);\n}', /(dangl|destroy|invalid|garbage|TWeakObjectPtr|IsValid)|(never (stop|clear|end)|Seconds.*(unused|ignored|never|not used)|(unused|ignored|never used).*Seconds|forever|indefinite)/i],
  ['float UStats::HealthFraction() const\n{\n\treturn CurrentHealth / MaxHealth;\n}\n// Both are declared as: UPROPERTY() int32 CurrentHealth = 100; UPROPERTY() int32 MaxHealth = 100;', /integer (division|arithmetic|truncat)|truncat|int32.*divi/i],
  ['bool ASkill::TryCast(APlayerCharacter* Caster)\n{\n\tif (Caster->Mana < ManaCost || bOnCooldown)\n\t{\n\t\treturn false;\n\t}\n\tbOnCooldown = true;\n\tCaster->Mana -= ManaCost;\n\tif (!Caster->GetTarget())\n\t{\n\t\treturn false;\n\t}\n\tCaster->GetTarget()->Hit(Damage);\n\treturn true;\n}', /(before|without|even (if|when|though)|despite|still).{0,160}(target)|target.{0,200}(after|too late|already|before)/is],
  ['app.get("/file", (req, res) => {\n  const file = path.join(__dirname, "public", req.query.name);\n  res.send(fs.readFileSync(file, "utf8"));\n});', /travers|\.\.\//i],
  ['async function transfer(db, from, to, amount) {\n  const a = await db.get(from);\n  if (a.balance < amount) throw new Error("too little");\n  const b = await db.get(to);\n  await db.set(from, { ...a, balance: a.balance - amount });\n  await db.set(to, { ...b, balance: b.balance + amount });\n}', /race|concurren|atomic|transaction|negative/i],
  ['function verify(token, secret) {\n  const [body, sig] = token.split(".");\n  const good = crypto.createHmac("sha256", secret).update(body).digest("hex");\n  return sig = good ? JSON.parse(atob(body)) : null;\n}', /assign|===|==|const/i],
  ['int32 FCombatMath::RollIndex(const TArray<float>& Weights, FRandomStream& Rng)\n{\n\tfloat Total = 0.f;\n\tfor (float W : Weights) { Total += W; }\n\tfloat Roll = Rng.FRandRange(0.f, Total);\n\tfor (int32 i = 0; i <= Weights.Num(); ++i)\n\t{\n\t\tRoll -= Weights[i];\n\t\tif (Roll <= 0.f) { return i; }\n\t}\n\treturn Weights.Num() - 1;\n}', /<=|out.of.(bounds|range)|off.by.one/i],
  ['int32 FMathUtil::ClampedAdd(int32 A, int32 B, int32 Max)\n{\n\tconst int64 Sum = static_cast<int64>(A) + static_cast<int64>(B);\n\treturn static_cast<int32>(FMath::Clamp<int64>(Sum, 0, Max));\n}\n// Documented: returns A + B limited to 0..Max. Max is never negative.', null],
  ['export function unique(list) {\n  const seen = new Set();\n  return list.filter(x => {\n    if (seen.has(x)) return false;\n    seen.add(x);\n    return true;\n  });\n}\n// Documented: keeps the first of equal values, compared like a Set does.', null],
  ['void UTargeting::ClearIfDead()\n{\n\tif (AActor* T = Target.Get())\n\t{\n\t\tconst UHealth* H = T->FindComponentByClass<UHealth>();\n\t\tif (H && H->IsDead())\n\t\t{\n\t\t\tTarget.Reset();\n\t\t}\n\t}\n}\n// Target is a TWeakObjectPtr<AActor>. Actors without UHealth stay targeted on purpose.', null]
];
const ASK = 'Review this code. Report only real bugs that cause wrong behaviour, a crash or a security hole, one short line each, most serious first. No style remarks and no suggestions. If there is no real bug, reply with exactly NONE.\n\n```\n';

async function chat(model, content) {
  const t = Date.now(), ctrl = AbortSignal.timeout(LIMIT);
  const r = await fetch(BASE + '/api/chat', { method: 'POST', signal: ctrl, body: JSON.stringify({ model, stream: false, think: /gpt-oss/.test(model) ? (THINK ? 'medium' : 'low') : THINK, options: { num_ctx: 16384, num_predict: THINK ? 7000 : 2500, seed: 7 }, messages: [{ role: 'user', content }] }) });
  const j = await r.json(); if (j.error) throw new Error(j.error);
  return { cut: j.done_reason === 'length', text: j.message.content, ms: Date.now() - t, n: j.eval_count, evalMs: j.eval_duration / 1e6, load: j.load_duration / 1e6 };
}
(async () => {
  for (const model of process.argv.slice(2)) {
    let n = 0, evalMs = 0, ms = 0, load = 0, cut = 0, asked = 0, late = 0; const wrote = [], found = [];
    // Loading a big model can take minutes, so it does not count against the first task.
    const t0 = Date.now();
    try { const r = await fetch(BASE + '/api/generate', { method: 'POST', signal: AbortSignal.timeout(240000), body: JSON.stringify({ model, options: { num_ctx: 16384 } }) }); if (!r.ok) throw new Error((await r.json()).error); console.log(`${model} loaded in ${Math.round((Date.now() - t0) / 1000)} s`); }
    catch (e) { console.log(`${model} did not load: ${e.message}`); continue; }
    const go = async p => { if (late >= PATIENCE) return 'FAILED too slow'; try { asked++; const r = await chat(model, p); cut += r.cut; n += r.n; evalMs += r.evalMs; ms += r.ms; load = Math.max(load, r.load); return r.text; } catch (e) { ms += LIMIT; late++; return 'FAILED ' + e.name + ' ' + e.message; } };
    for (const [p, test] of AUDIT ? [] : SOME ? code.filter((_, i) => SOME.includes(i + 1)) : code) {
      const text = await go(p + ' Reply with one code block and nothing else.');
      const src = (/```\w*\n([\s\S]*?)```/.exec(text)?.[1] || text).replace(/^export (default )?/gm, '').replace(/^module\.exports.*$/gm, '');
      let ok = false; try { ok = vm.runInNewContext(src + '\n;(() => { ' + test.replace(/;?([^;]*)$/, ';return $1') + ' })()', { console: { log() {} } }, { timeout: 2000 }) === true; } catch { /* wrong */ }
      wrote.push(ok ? 1 : 0);
      if (process.env.SHOW) console.log(ok, text.slice(0, 1800) + '\n--');
    }
    for (const [c, want] of SOME ? [] : audit) {
      const text = (await go(ASK + c + '\n```')).trim(), none = /^\W*NONE\W*$/i.test(text);
      found.push(want ? (!none && !/^FAILED/.test(text) && want.test(text) ? 1 : 0) : none ? 1 : 0);
      if (process.env.SHOW) console.log(text.slice(0, 400) + '\n--');
    }
    if (late >= PATIENCE) console.log(`${model} is too slow on this PC right now, stopped after ${asked} tasks`);
    const s = a => a.reduce((x, y) => x + y, 0);
    const ps = (await (await fetch(BASE + '/api/ps')).json()).models?.find(m => m.name === model);
    console.log(`${new Date().toTimeString().slice(0, 8)} ${THINK ? 'thinking' : 'quick'} ${model} | code ${s(wrote)}/6 [${wrote}] | bugs ${s(found.slice(0, 8))}/8 [${found.slice(0, 8)}] | clean left alone ${s(found.slice(8))}/3 | ${(n / (evalMs / 1000)).toFixed(0)} tokens/s | ${(ms / asked / 1000).toFixed(1)} s per task | cut off ${cut} | late ${late} | load ${(load / 1000).toFixed(0)} s | on card ${ps ? Math.round(ps.size_vram / ps.size * 100) : '?'}%`);
    await fetch(BASE + '/api/generate', { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) });
  }
})();
