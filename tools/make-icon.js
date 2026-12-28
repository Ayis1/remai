// Draws the app icon and writes app/icon.ico (a 256 px PNG in an ICO wrapper).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
<rect x="12" y="12" width="232" height="232" rx="56" fill="#1d3a2d"/>
<path d="M66 196v-74a62 62 0 0 1 124 0v74" fill="none" stroke="#7cc9a0" stroke-width="18" stroke-linecap="round"/>
<path d="M104 205v-46a24 24 0 0 1 48 0v46z" fill="#f3e3b3"/></svg>`;
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 256, height: 256, useContentSize: true, frame: false, transparent: true, show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;overflow:hidden">${svg}`));
  await new Promise(r => setTimeout(r, 500));
  const png = (await w.webContents.capturePage()).resize({ width: 256, height: 256 }).toPNG();
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  fs.writeFileSync(path.join(__dirname, '..', 'app', 'icon.ico'), Buffer.concat([head, png]));
  fs.writeFileSync(path.join(__dirname, '..', 'app', 'icon.png'), png);
  app.quit();
});
