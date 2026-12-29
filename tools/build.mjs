// Makes dist/RemAI-win32-x64/RemAI.exe. Give another folder name to build a test
// copy next to it, for when RemAI is open: node tools/build.mjs dist-test
import { packager } from '@electron/packager';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
await packager({
  dir: root, name: 'RemAI', platform: 'win32', arch: 'x64', out: path.join(root, process.argv[2] || 'dist'),
  overwrite: true, icon: path.join(root, 'app', 'icon.ico'),
  ignore: [/^\/dist(-test)?($|\/)/, /^\/tests($|\/)/, /^\/tools($|\/)/, /^\/stories($|\/)/, /^\/\.git/]
});
