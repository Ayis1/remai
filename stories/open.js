// Opens the storybook: every component of the app, by itself. Usage: npm run storybook
const { app, BrowserWindow } = require('electron'), path = require('path');
app.setPath('userData', path.join(app.getPath('temp'), 'remai-storybook'));
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1240, height: 860, autoHideMenuBar: true, title: 'RemAI storybook', show: !process.env.REMAI_UNSEEN });
  if (process.env.REMAI_UNSEEN) { win.setOpacity(0); win.setSkipTaskbar(true); win.setIgnoreMouseEvents(true); win.showInactive(); } // tests stay out of the user's way
  win.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
