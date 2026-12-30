// @ts-check
// One log for the app, the connector, the workers and the hook: log.txt in the data folder.
// A line says when, which program, which commit and what. It never throws, because it is called where things already went wrong.
const fs = require('fs');
const path = require('path');
const { version } = require('./version');

const LIMIT = 2 * 1024 * 1024; // then the file becomes log.old.txt, and a new one starts
const root = () => process.env.REMAI_DATA || path.join(process.env.APPDATA || '.', 'RemAI');
let commit;
/**
 * @param {string} who the program and what it was doing, such as 'worker 3fa2'
 * @param {unknown} what a text or an error
 */
function log(who, what) {
  try {
    const file = path.join(root(), 'log.txt');
    const text = what instanceof Error ? what.stack || what.message : String(what);
    try {
      if (fs.statSync(file).size > LIMIT) fs.renameSync(file, path.join(root(), 'log.old.txt'));
    } catch {
      /* there is none yet, or another program just moved it */
    }
    commit ||= version();
    fs.mkdirSync(root(), { recursive: true });
    fs.appendFileSync(file, `${new Date().toISOString()} ${who} [${commit}, ${process.pid}] ${text.slice(0, 4000).trimEnd()}\n`);
  } catch {
    /* a log that cannot be written must not stop the work */
  }
}
/** What nothing caught is written down before the program ends as it would have. */
function watch(who) {
  process.on('uncaughtExceptionMonitor', e => log(who, e));
}
module.exports = { log, watch };
