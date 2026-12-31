// Makes dist/RemAI-win32-x64/RemAI.exe. Give another folder name to build a test
// copy next to it, for when RemAI is open: node tools/build.mjs dist-test
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
execFileSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], {
  cwd: root,
  stdio: 'inherit'
}); // app/ into out/
// The number of the version: how many changes RemAI has had. It goes up by itself.
const number = Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim());
const commit = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ commit, number, at: Date.now() })); // which commit the app is, see lib/version.js
await packager({
  dir: root,
  name: 'RemAI',
  platform: 'win32',
  arch: 'x64',
  out: path.join(root, process.argv[2] || 'dist'),
  overwrite: true,
  icon: path.join(root, 'app', 'icon.ico'),
  ignore: [
    /^\/dist(-test)?($|\/)/,
    /^\/tests($|\/)/,
    /^\/tools($|\/)/,
    /^\/work-copy($|\/)/,
    /^\/stories($|\/)/,
    /^\/storybook-static($|\/)/,
    /^\/app\/(?!icon\.)/,
    /^\/out\/(assets\/)?stories/,
    /^\/\.(git|storybook)/
  ]
});
