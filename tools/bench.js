// Compares installed models on this PC: writing code that is then run, and
// finding planted bugs without inventing any. A small test, good for picking
// between models, not a general benchmark.
// Usage: [THINK=1] [ONLY=audit] node tools/bench.js model [model ...]
// Without THINK, models that always think do so as little as they can.
const vm = require('vm');
const LIMIT = process.env.THINK ? 120000 : 60000, PATIENCE = 2; // a model that is late this often is too slow here
const THINK = !!process.env.THINK, AUDIT = process.env.ONLY === 'audit', SOME = /^\d/.test(process.env.ONLY || '') ? process.env.ONLY.split(',').map(Number) : null; // SOME: just these coding tasks
const BASE = 'http://127.0.0.1:11434';
const { code, audit, ASK, ORDER, runs, sees } = require('../lib/exam');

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
      const text = await go(p + ORDER);
      const ok = runs(text, test);
      wrote.push(ok ? 1 : 0);
      if (process.env.SHOW) console.log(ok, text.slice(0, 1800) + '\n--');
    }
    for (const [c, want] of SOME ? [] : audit) {
      const text = await go(ASK + c + '\n```');
      found.push(!/^FAILED/.test(text) && sees(text, want) ? 1 : 0);
      if (process.env.SHOW) console.log(text.slice(0, 400) + '\n--');
    }
    if (late >= PATIENCE) console.log(`${model} is too slow on this PC right now, stopped after ${asked} tasks`);
    const s = a => a.reduce((x, y) => x + y, 0);
    const ps = (await (await fetch(BASE + '/api/ps')).json()).models?.find(m => m.name === model);
    console.log(`${new Date().toTimeString().slice(0, 8)} ${THINK ? 'thinking' : 'quick'} ${model} | code ${s(wrote)}/6 [${wrote}] | bugs ${s(found.slice(0, 8))}/8 [${found.slice(0, 8)}] | clean left alone ${s(found.slice(8))}/3 | ${(n / (evalMs / 1000)).toFixed(0)} tokens/s | ${(ms / asked / 1000).toFixed(1)} s per task | cut off ${cut} | late ${late} | load ${(load / 1000).toFixed(0)} s | on card ${ps ? Math.round(ps.size_vram / ps.size * 100) : '?'}%`);
    await fetch(BASE + '/api/generate', { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) });
  }
})();
