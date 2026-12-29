// Finding how much of a model goes on the graphics card, and giving way when
// something else holds more of it. Ollama and the card are stand-ins.
// Usage: node tests/fit.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { Fit } = require('../lib/fit');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')), MB = 1048576; let others = 1600, tried = [], last = null, down = 0;
  // 66 layers of 250 MB. Ollama picks 48. It gets quicker up to 57 and then much slower.
  const speed = n => (n <= 57 ? { write: 10 + (n - 40), read: 1000 } : { write: 15, read: 60 });
  const ollama = { blocks: async () => 66, unload: async () => { down++; }, time: async (_m, _t, o) => { last = o.num_gpu ?? 48; if (last > 62) throw new Error('out of memory'); tried.push(last); return speed(last); }, running: async () => [{ name: 'big', context: 16384, bytes: last * 250 * MB, onCard: last / 66 }] };
  const fit = new Fit(dir, { read: async () => ({ used: others, all: 16376 }) });
  const real = global.setTimeout; global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
  const told = []; const r = await fit.measure(ollama, 'big', 16384, { say: (t, share) => told.push([t, share]) }); global.setTimeout = real;
  assert.match(told[0][0], /setting Ollama picks/); assert.ok(told.every(([, s], i) => s >= (told[i - 1]?.[1] ?? 0) && s < 1), 'the bar never goes back'); assert.ok(told.at(-1)[1] > 0.9, `it is nearly full at the end: ${told.at(-1)}`); assert.equal(r.usual, 48); assert.equal(r.total, 66); { const { best } = fit.all(); delete best.big[16384].total; fit.save({ best }); await fit.complete(ollama); assert.equal(fit.of('big')[16384].total, 66, 'older results get it later'); } assert.ok(r.layers >= 54 && r.layers <= 57, `${r.layers}`); assert.ok(r.speed > r.was); assert.ok(Math.max(...tried) < 62, 'it stops when it gets slower'); assert.ok(down > 3);
  assert.equal(await fit.layers('big', 16384, []), r.layers); assert.equal(await fit.layers('big', 32768, []), undefined, 'only for the size it was tried with'); assert.equal(await fit.layers('other', 16384, []), undefined);
  others += 700; const loaded = [{ name: 'big', context: 16384, bytes: 0 }]; assert.equal(await fit.layers('big', 16384, loaded), r.layers, 'a loaded model is left alone');
  const less = await fit.layers('big', 16384, []); assert.ok(less < r.layers && less > 48, 'it gives layers back'); others += 4000; assert.equal(await fit.layers('big', 16384, []), undefined, 'and leaves it to Ollama when little is free'); assert.equal(await fit.layers('big', 16384, loaded), undefined);
  others = 1600 + 9000; assert.equal(await fit.layers('big', 16384, [{ name: 'x', context: 1, bytes: 9000 * MB }]), r.layers, 'a model that makes room does not count');
  global.setTimeout = (f, _ms, ...a) => real(f, 0, ...a); assert.deepEqual(await fit.measure({ ...ollama, running: async () => [{ name: 'small', bytes: 1, onCard: 1 }] }, 'small', 16384).then(r => r.fits), true);
  const stop = new AbortController(); await assert.rejects(fit.measure({ ...ollama, time: async (...a) => { if (a[2].num_gpu) { stop.abort(); throw new Error('aborted'); } return ollama.time(...a); }, running: async () => [{ name: 'cut', bytes: 1000, onCard: 0.7 }] }, 'cut', 16384, { signal: stop.signal })); assert.equal(fit.of('cut'), null); global.setTimeout = real;
  fit.forget('big'); assert.equal(fit.of('big'), null); fs.rmSync(dir, { recursive: true, force: true }); console.log('ok - finds the best split, and gives way');
  console.log('all passed'); process.exit(0);
})().catch(e => { console.error('FAILED', e); process.exit(1); });
