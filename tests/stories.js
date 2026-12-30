// Opens every story on one page, for tests/look.js. To look through them by hand: npm run storybook
const { app, BrowserWindow } = require('electron'),
  path = require('path');
app.setPath('userData', path.join(app.getPath('temp'), 'remai-stories'));
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1240, height: 860, autoHideMenuBar: true });
  win.setOpacity(0);
  win.setSkipTaskbar(true);
  win.setIgnoreMouseEvents(true);
  win.showInactive(); // out of the user's way
  win.loadFile(path.join(__dirname, '..', 'out', 'stories.html'));
});
app.on('window-all-closed', () => app.quit());
