// Runs one job from Claude, apart from the connector that asked for it, so that
// it goes on when Claude closes. It starts itself once more and ends, so that
// it is nobody's child: Windows can end a program together with its children.
// Usage: node bridge/worker.js <job id>
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const [id, own] = process.argv.slice(2);

if (own !== '--own') spawn(process.execPath, [__filename, id, '--own'], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
else {
  // Nobody sees what this program says, so what ended it early is written down.
  const root = process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'), fell = e => { try { fs.appendFileSync(path.join(root, 'errors.txt'), `${new Date().toISOString()} job ${id}: ${e?.stack || e}\n`); } catch { /* then not */ } process.exit(1); };
  process.on('uncaughtException', fell); process.on('unhandledRejection', fell);
  const { Jobs } = require('./jobs');
  new Jobs(root).perform(id).then(() => process.exit(0), fell);
}
