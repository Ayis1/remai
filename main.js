// Window, IPC and app lifetime. Chat logic lives in lib/.
const { app, BrowserWindow, ipcMain, nativeTheme, shell, Menu } = require('electron');
const path = require('path');
const { Store } = require('./lib/store');
const { Ollama } = require('./lib/ollama');
const { Chats } = require('./lib/chats');
const { Machine } = require('./lib/machine');

if (process.env.REMAI_DATA) app.setPath('userData', process.env.REMAI_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('local.remai');

let win, store, ollama, chats, machine;

const overlay = () => ({
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#adadb6' : '#5d5d66',
  height: 56
});

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 800, minWidth: 560, minHeight: 440,
    title: 'RemAI',
    icon: path.join(__dirname, 'app', 'icon.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#19191b' : '#fafafa',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true }
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'app', 'index.html'), { query: { accent: store.settings().accent || 'pink', theme: store.settings().theme || '' } });
  // Links in replies open in the normal browser, never inside the app.
  const openOutside = url => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { e.preventDefault(); openOutside(url); });
}

nativeTheme.on('updated', () => win && !win.isDestroyed() && win.setTitleBarOverlay(overlay()));
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

// Closing the app gives the graphics memory back.
let cleaned = false;
app.on('before-quit', e => {
  if (cleaned || !ollama) return;
  e.preventDefault();
  cleaned = true;
  chats.stopAll();
  machine.stop();
  Promise.race([ollama.unloadUsed(), new Promise(r => setTimeout(r, 2000))]).finally(() => app.quit());
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  store = new Store(app.getPath('userData'));
  nativeTheme.themeSource = store.settings().theme || 'system'; // follows Windows until one is chosen
  ollama = new Ollama();
  chats = new Chats(store, ollama, event => {
    if (win && !win.isDestroyed()) win.webContents.send('event', event);
  });

  machine = new Machine(chats.emit);

  const handle = (name, fn) => ipcMain.handle(name, (_e, ...args) => fn(...args));
  handle('status', () => ollama.ensureRunning());
  handle('models', () => ollama.models());
  handle('unload', () => ollama.unloadAll());
  handle('pull', name => ollama.pull(String(name), p => chats.emit({ type: 'pull', name, ...p })));
  handle('cancelPull', () => ollama.cancelPull());
  handle('list', () => store.list());
  handle('open', id => store.get(id));
  handle('rename', (id, title) => store.rename(id, String(title)));
  handle('delete', id => { chats.stop(id); return store.remove(id); });
  handle('send', req => chats.send(req));
  handle('retry', req => chats.retry(req));
  handle('stop', id => chats.stop(id));
  handle('prepare', model => chats.prepare(model));
  handle('trace', id => chats.trace(id));
  handle('details', model => ollama.details(model));
  handle('totals', () => store.totals);
  handle('watch', on => machine.watch(on));
  handle('settings', patch => store.settings(patch));

  handle('theme', theme => { nativeTheme.themeSource = theme; store.settings({ theme }); });

  createWindow();
});
