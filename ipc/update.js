// What the window asks about a newer version: whether there is one, and to install it.
// The installing is done by tools/update.mjs, as a program of its own, because it closes RemAI and opens it again.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { look } = require('../lib/update');
const { number } = require('../lib/version');
const { hidden } = require('../lib/start');
const { bridge } = require('../lib/projects');
const { log } = require('../lib/log');

const EVERY = 30 * 60000;

/** @param {(name: string, fn: (...args: any[]) => any) => void} handle @param {object} x what main.js shares, see there */
module.exports = (handle, x) => {
  const { emit } = x;
  const root = path.dirname(path.dirname(bridge())), // the folder of the source, which the update fetches into
    said = path.join(app.getPath('userData'), 'update.txt');
  // { sha, state, news } of a newer version, and while it is installed: doing or problem
  let now = null,
    watch = null;
  const tell = more => {
    now = more === null ? null : { ...now, ...more };
    // Every change is one version, so the newest is this one plus what is new.
    if (now) now.from = number();
    emit({ type: 'update', update: now });
    return now;
  };
  const find = async () => {
    if (now?.doing) return now;
    try {
      // REMAI_UPDATE is a file that plays GitHub in tests
      const found = process.env.REMAI_UPDATE
        ? JSON.parse(fs.readFileSync(process.env.REMAI_UPDATE, 'utf8'))
        : process.env.REMAI_DATA
          ? null
          : await look(root);
      if (found?.state === 'running') setTimeout(find, 3 * 60000); // its tests take about ten minutes
      return tell(found && { ...found, doing: '', problem: '' });
    } catch (e) {
      log('update', e.message);
      return now;
    }
  };
  handle('lookForUpdate', find);
  handle('update', async () => {
    if (!now || now.doing) return now;
    tell({ doing: 'Starting', problem: '' });
    if (process.env.REMAI_DATA) return now; // a test does not install anything
    fs.writeFileSync(said, '');
    // In quotes, because a folder can have a space in its name.
    const pid = await hidden('node', [`"${path.join(root, 'tools', 'update.mjs')}"`, '--log', `"${said}"`]);
    if (!pid) return tell({ doing: '', problem: 'The update could not start. It needs Node.js, the same as the first install.' });
    // The program says what it does line by line. When it goes well it closes this window, so only a failure is seen here.
    clearInterval(watch);
    watch = setInterval(() => {
      let last = '';
      try {
        last = fs.readFileSync(said, 'utf8').trim().split('\n').filter(Boolean).at(-1) || '';
      } catch {
        return;
      }
      if (/^Nothing was swapped\./.test(last)) {
        clearInterval(watch);
        log('update', last);
        tell({ doing: '', problem: last.replace(/^Nothing was swapped\.\s*/, '').replace(/\s*To install it anyway:.*$/, '') });
      } else if (/^RemAI is up to date/.test(last)) {
        clearInterval(watch);
        tell(null);
      } else if (last && last !== now?.doing) tell({ doing: last.replace(/\.$/, '') });
    }, 1000);
    return now;
  });
  setTimeout(find, 20000);
  setInterval(find, EVERY);
};
