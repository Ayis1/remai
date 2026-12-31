// @ts-check
// Which commit a copy of RemAI is. The built app carries a stamp, the source folder is asked through its .git,
// read as files, because the connector asks with every call and starting git takes longer than the answer.
const fs = require('fs');
const path = require('path');

const read = file => fs.readFileSync(file, 'utf8').trim();
/** The commit a folder stands at, seven characters, or '' when it is no git folder. */
function head(folder) {
  try {
    let git = path.join(folder, '.git');
    if (fs.statSync(git).isFile()) git = path.resolve(folder, read(git).replace(/^gitdir:\s*/, '')); // a worktree
    const at = read(path.join(git, 'HEAD'));
    if (!at.startsWith('ref:')) return at.slice(0, 7);
    const ref = at.slice(4).trim();
    const common = fs.existsSync(path.join(git, 'commondir')) ? path.resolve(git, read(path.join(git, 'commondir'))) : git;
    for (const dir of [git, common]) {
      if (fs.existsSync(path.join(dir, ref))) return read(path.join(dir, ref)).slice(0, 7);
    }
    const packed = read(path.join(common, 'packed-refs'))
      .split('\n')
      .find(l => l.endsWith(' ' + ref));
    return packed ? packed.slice(0, 7) : '';
  } catch {
    return '';
  }
}
const here = path.join(__dirname, '..');
/** What tools/build.mjs wrote into the built app: { commit, at }. */
function stamp() {
  try {
    return JSON.parse(read(path.join(here, 'version.json')));
  } catch {
    return null;
  }
}
/** The number of the version, which goes up with every change. 0 when it is not known. */
function number() {
  const built = stamp();
  if (built) return built.number || 0;
  try {
    return (
      Number(
        require('child_process')
          .execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: here, encoding: 'utf8', windowsHide: true })
          .trim()
      ) || 0
    );
  } catch {
    return 0;
  }
}
/** The commit of the program that asks. */
const version = () => stamp()?.commit || head(here) || 'unknown';
module.exports = { head, stamp, version, number, here };
