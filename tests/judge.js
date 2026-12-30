// What may happen without a question. Usage: node tests/judge.js
const assert = require('assert');
const { Toolbox } = require('../lib/toolbox');
const box = new Toolbox({ store: { settings: () => ({}) } }),
  ask = (tool, chat = {}) => {
    const r = box.judge(tool, {}, chat);
    return r.ok ? 'goes' : r.ask ? 'asks' : 'no';
  };
const web = { web: true },
  build = { kind: 'connector', server: 'unreal', own: true },
  other = { kind: 'connector', server: 'unreal' };
assert.deepEqual([ask({ kind: 'files' }), ask({ kind: 'edit' }), ask({ kind: 'edit' }, web), ask(build)], ['goes', 'goes', 'goes', 'goes']);
assert.deepEqual(
  [ask(build, web), ask(other), ask(other, web), ask({ kind: 'web', spec: { function: { name: 'web_search' } } }, { private: true })],
  ['asks', 'asks', 'asks', 'asks']
);
console.log('ok - shared folders and the own connector go ahead, the rest asks\nall passed');
