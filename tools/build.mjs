// Makes dist/Nook-win32-x64/Nook.exe.
import { packager } from '@electron/packager';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
await packager({
  dir: root, name: 'Nook', platform: 'win32', arch: 'x64', out: path.join(root, 'dist'),
  overwrite: true, icon: path.join(root, 'app', 'icon.ico'),
  ignore: [/^\/dist($|\/)/, /^\/tests($|\/)/, /^\/tools($|\/)/, /^\/\.git/]
});
