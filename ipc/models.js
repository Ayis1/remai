// What the window asks about models: which are there, fetching and trying one, and fitting one to the graphics card.
const path = require('path');
const { HALF } = require('../lib/ollama');
const probes = require('../lib/probe');
const tuning = require('../lib/tuning');
const { bridge } = require('../lib/projects');
const { log } = require('../lib/log');
const { version, number, stamp, head } = require('../lib/version');

/** @param {(name: string, fn: (...args: any[]) => any) => void} handle @param {object} x what main.js shares, see there */
module.exports = (handle, x) => {
  const { store, ollama, fits, chats, line, advice } = x;
  handle('status', () => ollama.ensureRunning());
  handle('models', () => ollama.models());
  handle('broke', text => log('window', text));
  handle('about', () => ({ commit: version(), number: number(), at: stamp()?.at || 0, folder: head(path.dirname(bridge())) }));
  handle('unload', () => ollama.unloadAll());
  handle('spread', name => ollama.spread(String(name)).catch(() => null));
  // A model from Hugging Face is tried once before jobs may use it.
  const testing = new Set();
  const test = async name => {
    if (testing.has(name)) return;
    testing.add(name);
    chats.emit({ type: 'probed', name });
    try {
      const end = await line.together();
      try {
        probes.keep(store.root, name, await probes.probe(ollama, name));
      } finally {
        end();
      }
    } catch {
      /* it can be tried again */
    } finally {
      testing.delete(name);
      chats.emit({ type: 'probed', name });
    }
  };
  handle('pull', async name => {
    name = String(name);
    const problem = await ollama.pull(name, p => chats.emit({ type: 'pull', name, ...p }));
    if (!problem && probes.mine(name)) test(name);
    return problem;
  });
  handle('testModel', name => {
    test(String(name));
  });
  handle('probes', () => ({ done: probes.all(store.root), now: [...testing] }));
  // Finds how much of a model goes on the card best, for the memory of a chat and for the larger one of big jobs.
  let fitting = null;
  x.fitting = () => fitting;
  const fitted = () => ({
    best: fits.all().best,
    usual: ollama.context,
    now: fitting && { model: fitting.model, doing: fitting.doing, share: fitting.share, part: fitting.part },
    bad: fitted.bad
  });
  handle('fits', async () => {
    await fits.complete(ollama);
    return fitted();
  });
  handle('stopFit', () => fitting?.halt.abort());
  // The user's own message goes first, and two things on the card at once would only disturb each other.
  const first = req => {
    if (fitting && !/^claude/i.test(req.model || '')) {
      fitted.bad = {
        model: fitting.model,
        why: 'It stopped, because you wrote a message. Fit it again when you do not need the models for a few minutes.'
      };
      fitting.halt.abort();
    }
    return req;
  };
  chats.held = () => !!fitting;
  chats.watched = id => {
    const v = store.settings().views?.[id];
    return !!v?.open && v.tab === 'tokens';
  };
  handle('findFit', async model => {
    if (fitting) throw new Error(`${fitting.model} is being tried now.`);
    if (chats.running.size || [...advice.values()].some(a => a.state === 'working'))
      throw new Error('A model is answering now. Fit this one when it is done.');
    model = String(model);
    const mine = (fitting = { model, doing: 'Waiting for its turn', halt: new AbortController() }),
      say = (t, share = 0) => {
        mine.doing = t;
        mine.share = share;
        chats.emit({ type: 'fit' });
      };
    fitted.bad = null;
    say(mine.doing);
    (async () => {
      const end = await line.together({ signal: mine.halt.signal });
      try {
        const usual = tuning.tuning(store.settings(), model).context || ollama.context;
        const sizes = [...new Set([usual, 32768])];
        const signal = mine.halt.signal,
          of = sizes.length + 1;
        let found, near;
        for (const [i, context] of sizes.entries()) {
          mine.part = { at: i + 1, of, context, big: i > 0 };
          const r = await fits.measure(ollama, model, context, { signal, near, say: (t, share) => say(t, (i + share) / of) });
          found ||= r;
          if (r.layers && !r.crowded) near = { layers: r.layers, each: r.each, context };
        }
        mine.part = { at: of, of, context: usual, speeds: true };
        await fits.rest(ollama, model, usual, {
          signal,
          half: HALF,
          full: found.speed || found.was,
          say: (t, share) => say(t, (of - 1 + share) / of)
        });
      } finally {
        end();
      }
    })()
      .catch(e => {
        if (mine.halt.signal.aborted) return;
        fitted.bad = { model, why: e.message };
        log('fitting', `${model}: ${e.stack || e.message}`);
      })
      .finally(() => {
        fitting = null;
        chats.emit({ type: 'fit' });
      });
  });
  handle('forgetFit', model => {
    fits.forget(String(model));
    return fitted();
  });
  handle('cancelPull', () => ollama.cancelPull());
  return { first };
};
