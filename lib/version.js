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
/**
 * The name of a version, like 1.2.7. The first two parts are written in package.json: the first for a big change, the second for a new feature.
 * The third goes up by itself with every change since, so no change is without a name of its own.
 * @param {string} [root] the folder of the source @param {string} [at] the commit, HEAD when left out
 * @returns {string} '' when git does not say
 */
function named(root = here, at = 'HEAD') {
  const git = (...args) =>
    require('child_process')
      .execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      .trim();
  try {
    const [big, feature] = JSON.parse(git('show', at + ':package.json')).version.split('.');
    // the change that wrote these two parts into package.json
    const since = git('log', '-1', '--format=%H', '-G', `"version": "${big}\\.${feature}\\.`, at, '--', 'package.json');
    return `${big}.${feature}.${since ? git('rev-list', '--count', since + '..' + at) : 0}`;
  } catch {
    return '';
  }
}
/** The name of the version of the program that asks. */
const name = () => (stamp() ? stamp().name || '' : named());
/** The commit of the program that asks. */
const version = () => stamp()?.commit || head(here) || 'unknown';
module.exports = { head, stamp, version, named, name, here };
