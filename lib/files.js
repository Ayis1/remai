// The app and Claude's sessions read and write the same files. Windows refuses
// to replace a file while another program is reading it, so a save waits for
// that to be over instead of failing.
const fs = require('fs');

const nap = new Int32Array(new SharedArrayBuffer(4));
function patient(work, tries = 60) {
  for (let i = 1; ; i++) {
    try { return work(); } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= tries) throw e;
      Atomics.wait(nap, 0, 0, Math.min(2 + i, 25) * (0.5 + Math.random())); // about a second in all
    }
  }
}
function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  try { patient(() => fs.renameSync(tmp, file)); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
module.exports = { writeJson, patient };
