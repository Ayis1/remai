// Makes dist/RemAI-win32-x64/RemAI.exe.
import { packager } from '@electron/packager';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
await packager({
  dir: root, name: 'RemAI', platform: 'win32', arch: 'x64', out: path.join(root, 'dist'),
  overwrite: true, icon: path.join(root, 'app', 'icon.ico'),
  ignore: [/^\/dist($|\/)/, /^\/tests($|\/)/, /^\/tools($|\/)/, /^\/\.git/]
});
