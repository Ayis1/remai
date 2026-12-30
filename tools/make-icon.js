// Draws the app icon and writes app/icon.ico (a 256 px PNG in an ICO wrapper).
// A Lexend "R" with an accent dot, on the same dark tile as the portfolio's favicon.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const font = fs
  .readFileSync(path.join(__dirname, '../node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2'))
  .toString('base64');
const html = `<style>@font-face{font-family:L;font-weight:100 900;src:url(data:font/woff2;base64,${font})}
body{margin:0;overflow:hidden}div{position:relative;width:256px;height:256px;border-radius:64px;background:#19191b;color:#f3f3f4;font:650 190px/256px L}
span{position:absolute;left:48px;top:-1px}i{position:absolute;right:42px;bottom:61px;width:36px;height:36px;border-radius:50%;background:#ff9dcb}</style><div><span>R</span><i></i></div>`;
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const w = new BrowserWindow({
    width: 256,
    height: 256,
    useContentSize: true,
    frame: false,
    transparent: true,
    show: false,
    webPreferences: { offscreen: true }
  });
  await w.loadURL('data:text/html,' + encodeURIComponent(html));
  await w.webContents.executeJavaScript('document.fonts.ready.then(() => 1)');
  await new Promise(r => setTimeout(r, 400));
  const png = (await w.webContents.capturePage()).resize({ width: 256, height: 256 }).toPNG();
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  fs.writeFileSync(path.join(__dirname, '..', 'app', 'icon.ico'), Buffer.concat([head, png]));
  fs.writeFileSync(path.join(__dirname, '..', 'app', 'icon.png'), png);
  app.quit();
});
