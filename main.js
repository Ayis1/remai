// Window, IPC and app lifetime. Chat logic lives in lib/.
// The hidden browser that reads pages is this same program, started without a window.
if (process.argv.some(a => a.startsWith('--reader='))) {
  require('./reader');
  return;
}
if (process.argv.some(a => a.startsWith('--at='))) {
  require('./timed');
  return;
} // Windows starts it for work at a set time
const { app, BrowserWindow, Notification, ipcMain, nativeTheme, shell, Menu, dialog, safeStorage, protocol, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { Store } = require('./lib/store');
const pictures = require('./lib/pictures');
const { Ollama } = require('./lib/ollama');
const { Chats } = require('./lib/chats');
const { Line } = require('./lib/line');
const { Machine, pc } = require('./lib/machine');
const { Idle } = require('./lib/idle');
const { execFile } = require('child_process');
const hugging = require('./lib/hugging');
const probes = require('./lib/probe');
const { Connectors } = require('./lib/connectors');
const { Search } = require('./lib/search');
const { Shared } = require('./lib/shared');
const { Projects } = require('./lib/projects');
const tuning = require('./lib/tuning');
const { Fit } = require('./lib/fit');
const { apply } = require('./bridge/work');
const { Skills } = require('./lib/skills');
const catalog = require('./lib/catalog');
const edits = require('./lib/edits');
const { review } = require('./lib/partly');
const exported = require('./lib/export');
const { decode } = require('./lib/files');
const { Times, FROM, recent } = require('./lib/times');
const { ready } = require('./lib/ready');
const { Tell } = require('./lib/tell');
const { log, watch } = require('./lib/log');
const gifts = require('./lib/gifts');

watch('app');
process.on('unhandledRejection', e => log('app', e));
const { Claude } = require('./lib/claude');
const { Toolbox, MINE } = require('./lib/toolbox');
const { Extras } = require('./lib/extras');
const { Apps } = require('./lib/apps');
const { Servers, local } = require('./lib/servers');
const feed = require('./lib/feed');

// Whoever started the app may be gone, and then a line for the console has nowhere to go. That is no reason
// for an error on screen. A test copy closes itself, because nobody is watching it any more.
for (const s of [process.stdout, process.stderr])
  s.on('error', () => {
    if (process.env.REMAI_UNSEEN) app.exit();
  });
if (process.env.REMAI_DATA) app.setPath('userData', process.env.REMAI_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('local.remai');

const STALL = +process.env.REMAI_STALL || 120000; // a chat with no new word for this long is stuck
let win, store, ollama, chats, machine, connectors, skills, shared, search, projects, apps, servers, line;
protocol.registerSchemesAsPrivileged([{ scheme: 'remai-app', privileges: { standard: true, secure: true } }]); // each app of a model has an address of its own

const overlay = () => ({
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#adadb6' : '#5d5d66',
  height: 56
});

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 800,
    minWidth: 560,
    minHeight: 440,
    title: 'RemAI',
    icon: path.join(__dirname, 'app', 'icon.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#19191b' : '#fafafa',
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true }
  });
  win.once('ready-to-show', () => {
    if (!process.env.REMAI_UNSEEN) return win.show();
    win.setOpacity(0);
    win.setSkipTaskbar(true);
    win.setIgnoreMouseEvents(true);
    win.showInactive(); // tests stay out of the user's way
  });
  win.loadFile(path.join(__dirname, 'out', 'index.html'), { query: { theme: store.settings().theme || '' } });
  // Links in replies open in the normal browser, never inside the app.
  const openOutside = url => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  // The split screen may show apps and pages of this PC, and nothing else.
  win.webContents.on('will-frame-navigate', e => {
    if (!e.isMainFrame && !/^(remai-app:|about:blank)/.test(e.url) && !local(e.url)) e.preventDefault();
  });
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    openOutside(url);
  });
}

nativeTheme.on('updated', () => win && !win.isDestroyed() && win.setTitleBarOverlay(overlay()));
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());

// Closing the app gives the graphics memory back.
let cleaned = false;
app.on('before-quit', e => {
  if (cleaned || !ollama) return;
  e.preventDefault();
  cleaned = true;
  chats.stopAll();
  machine.stop();
  Promise.race([
    Promise.all([
      ollama.unloadUsed().then(async () => {
        if (!(await line.busy())) await ollama.room.end();
      }),
      servers.stopAll(),
      connectors.close(),
      search.web.close()
    ]),
    new Promise(r => setTimeout(r, 2000))
  ]).finally(() => app.quit());
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  store = new Store(app.getPath('userData'));
  try {
    const gone = store.tidy();
    if (gone) log('app', `Removed the token views of ${gone} old replies.`);
  } catch (e) {
    log('app', e);
  }
  nativeTheme.themeSource = store.settings().theme || 'system'; // follows Windows until one is chosen
  ollama = new Ollama();
  const fits = (ollama.fit = new Fit(app.getPath('userData')));
  ollama.shares(() => store.settings());
  const front = id => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      send({ type: 'show', id });
    },
    notes = new Set();
  // Windows shows messages only of programs with a shortcut in the Start menu that carries their two ids.
  const TOAST = '{6E0C6B0E-6C0B-4F0B-9C0D-52454D414901}';
  app.setToastActivatorCLSID?.(TOAST);
  if (app.isPackaged && !process.env.REMAI_DATA)
    try {
      const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'RemAI.lnk'),
        had = shell.readShortcutLink(link);
      if (
        (had.appUserModelId !== 'local.remai' || had.toastActivatorClsid !== TOAST) &&
        path.resolve(had.target).toLowerCase() === process.execPath.toLowerCase()
      )
        shell.writeShortcutLink(link, 'update', { ...had, appUserModelId: 'local.remai', toastActivatorClsid: TOAST });
    } catch {
      /* there is no shortcut */
    }
  // Without such a shortcut, or started with "npm start", Windows would call the sender of a message Electron. This gives the id a name of its own.
  if (process.platform === 'win32' && !process.env.REMAI_DATA)
    execFile(
      'reg',
      ['add', 'HKCU\\Software\\Classes\\AppUserModelId\\local.remai', '/v', 'DisplayName', '/t', 'REG_SZ', '/d', 'RemAI', '/f'],
      { windowsHide: true },
      e => e && log('app', `The name for messages from Windows could not be set: ${e.message}`)
    );
  const tell = new Tell({
    wants: () => store.settings().tell,
    looking: () => !process.env.REMAI_DATA && !!win && !win.isDestroyed() && win.isFocused(),
    show: m => {
      if (process.env.REMAI_DATA) return send({ type: 'told', ...m });
      if (!Notification.isSupported()) return;
      const n = new Notification({ title: m.title, body: m.body, icon: path.join(__dirname, 'app', 'icon.ico') });
      notes.add(n);
      n.on('click', () => {
        notes.delete(n);
        front(m.id);
      });
      n.on('close', () => notes.delete(n));
      n.show();
    }
  });
  tell.start(store.items.values());
  const send = event => {
    if (win && !win.isDestroyed()) win.webContents.send('event', event);
  };
  const emit = event => {
    send(event);
    if (event.type === 'done') {
      setTimeout(() => receive(), 100);
      const c = store.get(event.id);
      if (c) tell.reply(c, event.reply);
    } else if (event.type === 'step') {
      const c = store.get(event.id);
      if (c) tell.step(c, event.part);
    }
  };
  const openUrl = url => (process.env.REMAI_DATA ? emit({ type: 'open-url', url }) : shell.openExternal(url)); // tests sign in by themselves
  skills = new Skills(app.getPath('userData'));
  if (!process.env.REMAI_DATA || process.env.REMAI_GIFTS) gifts.give(skills, store); // tests begin without them

  connectors = new Connectors(app.getPath('userData'), {
    vault: { seal: t => safeStorage.encryptString(t).toString('base64'), open: t => safeStorage.decryptString(Buffer.from(t, 'base64')) },
    openUrl,
    changed: () => emit({ type: 'connectors' }),
    ...(process.env.REMAI_DATA ? {} : { files: path.join(app.getPath('documents'), 'RemAI') })
  });
  shared = new Shared(app.getPath('userData'));
  projects = new Projects(app.getPath('userData'));
  const claude = new Claude(app.getPath('userData'));
  if (!fs.existsSync(projects.file))
    for (const f of shared.folders()) if (projects.fromClaude().some(p => p.folder.toLowerCase() === f.toLowerCase())) projects.add(f);
  search = new Search(app.getPath('userData'), connectors.vault, status => emit({ type: 'search', status }));
  line = new Line(app.getPath('userData'));
  // The split screen next to the chat: small apps of the models, and pages of programs that run in a project.
  apps = new Apps(store.root);
  servers = new Servers(() => emit({ type: 'servers', list: servers.list() }));
  protocol.handle('remai-app', r => apps.answer(r.url));
  // What runs in the split screen gets no camera, no microphone, no place and no messages.
  session.defaultSession.setPermissionRequestHandler((_w, what, ok, about) =>
    ok(/^file:/.test(about.requestingUrl || '') || /^(fullscreen|pointerLock)$/.test(what))
  );
  const heard = new Map(),
    stage = {
      show: async (chat, page, signal) => {
        if (!page.app) {
          send({ type: 'stage', chat, page });
          return null;
        }
        // It says what goes wrong while it loads. Nothing comes back when the user looks at another chat.
        const said = new Promise(ok => {
          heard.set(page.app, ok);
          setTimeout(ok, 6000, null);
          signal?.addEventListener('abort', () => ok(null), { once: true });
        });
        send({ type: 'stage', chat, page });
        try {
          return await said;
        } finally {
          heard.delete(page.app);
        }
      }
    };
  const give = async (folder, wish) => {
    return ask({ give: { folder, wish } });
  };
  chats = new Chats(
    store,
    ollama,
    new Toolbox({
      store,
      connectors,
      skills,
      shared,
      search,
      projects,
      extras: new Extras({ store, skills, connectors }),
      apps,
      stage,
      servers,
      give
    }),
    emit,
    { take: o => line.together(o), busy: () => line.busy() },
    STALL
  );
  // Claude Code hears what the user writes here, and answers into the chat. See lib/feed.js and bridge/hear.js.
  chats.claude = claude;
  fs.mkdirSync(path.join(store.root, 'answers'), { recursive: true });
  const receive = () => {
    for (const c of chats.receive()) {
      send({ type: 'outside', chat: c, working: false });
      tell.say('done', 'Claude answered', c.title, c.id);
    }
  };
  for (const [dir, does] of [
    ['answers', receive],
    ['', () => send({ type: 'heard' })]
  ]) {
    let wait;
    fs.watch(path.join(store.root, dir), (_e, name) => {
      if (!dir && !/^(seen|told)\.json$/.test(name || '')) return;
      clearTimeout(wait);
      wait = setTimeout(does, 80);
    });
  }
  store.watch(
    id => chats.running.has(id),
    chat => {
      send({ type: 'outside', chat, working: Store.working(chat) });
      tell.job(
        chat,
        [...store.items.values()].some(c => c.id !== chat.id && /^(waiting|running)$/.test(c.job?.state) && Store.working(c))
      );
    },
    () => send({ type: 'heard' })
  );

  machine = new Machine(chats.emit);
  // A game or Unreal gets the card back from a model that nobody is using.
  new Idle({
    ollama,
    working: async () => !!line.group || chats.running.size > 0 || (await line.busy()),
    mine: () => [...ollama.used],
    freed: names => emit({ type: 'freed', names })
  }).watch();

  const handle = (name, fn) => ipcMain.handle(name, (_e, ...args) => fn(...args));
  // What the groups of handlers in ipc/ share. win changes when the window is made anew, so it is asked for.
  const x = {
    store,
    ollama,
    fits,
    chats,
    line,
    projects,
    shared,
    claude,
    connectors,
    skills,
    search,
    emit,
    openUrl,
    advice: new Map(),
    win: () => win,
    fitting: () => null
  };
  const { first } = require('./ipc/models')(handle, x);
  handle('list', () => {
    const seen = feed.seen(store.root),
      told = feed.told(store.root);
    return store
      .list(projects.list())
      .map(x => (x.job || !x.shared ? x : { ...x, claude: feed.standing(store.root, store.get(x.id), seen, told) }));
  });
  require('./ipc/projects')(handle, x);
  handle('undoJob', id => {
    const c = store.get(id);
    if (!c?.job?.changes?.length || c.job.undone || theirs(id)) return;
    edits.undo(path.join(store.root, 'undo', c.id + '.json'));
    c.job.undone = Date.now();
    store.save(c);
  });
  // One file of a change, or one block in it. step: a change made in a chat.
  handle('review', (id, step, file, block, to) => {
    const c = store.get(id),
      holder = step ? c?.messages.flatMap(m => m.parts || []).find(p => p.id === step) : c?.job;
    if (!holder?.changes || holder.undone || theirs(id) || chats.running.has(id) || !['kept', 'undone', 'back'].includes(to)) return null;
    review(path.join(store.root, 'undo', (step || c.id) + '.json'), holder.changes, file, block ?? null, to);
    store.save(c);
    return holder.changes;
  });
  handle('queue', () => ({
    paused: line.paused,
    order: line
      .waiting()
      .filter(t => t.rank > 0)
      .map(t => t.id)
  }));
  handle('pauseQueue', on => line.pause(on));
  handle('moveJob', (id, before) => line.move(id, before));
  // Jobs are given by a program of its own, because the app itself runs none.
  const ask = o =>
    new Promise((ok, no) =>
      execFile(
        process.execPath,
        [path.join(__dirname, 'bridge', 'ask.js'), JSON.stringify(o)],
        { windowsHide: true, timeout: 60000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', REMAI_DATA: store.root } },
        (e, out) => {
          let r;
          try {
            r = JSON.parse(out.trim().split('\n').at(-1));
          } catch {
            return no(new Error('The job could not be given. Try again.'));
          }
          if (r.error) no(new Error(r.error));
          else ok(r.id);
        }
      )
    );
  const times = new Times(store.root, {
    program: [process.execPath, ...(app.isPackaged ? [] : [app.getAppPath()])],
    ...(process.env.REMAI_DATA
      ? {
          system: {
            put: async (id, xml) => fs.writeFileSync(path.join(store.root, `task-${id}.xml`), xml),
            drop: async id => fs.rmSync(path.join(store.root, `task-${id}.xml`), { force: true })
          }
        }
      : {})
  });
  handle('appSaid', (id, problems) => heard.get(String(id))?.(problems && { problems: problems.map(String).slice(0, 6) }));
  handle('runCode', (lang, text) => apps.try(crypto.randomUUID(), lang, text));
  handle('appCode', id => apps.read(String(id)));
  handle('openOutside', url => {
    const page = local(url);
    if (page) shell.openExternal(page);
  });
  handle('saveApp', async (id, name) => {
    const html = apps.read(String(id)),
      as = `${exported.nameFor({ title: String(name || 'App') })}.html`;
    const file = process.env.REMAI_TEST_SAVE
      ? path.join(process.env.REMAI_TEST_SAVE, as)
      : (
          await dialog.showSaveDialog(win, {
            title: 'Save this app',
            defaultPath: path.join(app.getPath('documents'), as),
            filters: [{ name: 'Web page', extensions: ['html'] }]
          })
        ).filePath;
    if (!file) return null;
    fs.writeFileSync(file, html);
    return path.basename(file);
  });
  handle('servers', () => servers.list());
  handle('stopServer', project => servers.stop(String(project)));
  handle('serverSaid', project => servers.said(String(project)));
  // Work the user hands over here, without Claude.
  handle('giveWork', async (id, w) => {
    const p = projects.list().find(p => p.id === id);
    if (!p) throw new Error('That project is not here any more.');
    if (w.what === 'claude') {
      await claude.check();
      return give(p.folder, {
        ...FROM,
        ...(w.task ? { note: String(w.task) } : {}),
        ...(w.check ? { check: String(w.check) } : {}),
        title: String(w.title || 'Work from Claude').slice(0, 60),
        thread: MINE
      });
    }
    if (w.what === 'review')
      return give(p.folder, {
        ...ready({ what: 'review', git: recent(p.folder), note: String(w.task || '') }, () => false),
        title: String(w.title || 'Review of what is new').slice(0, 60),
        thread: MINE
      });
    return give(p.folder, {
      ...(w.what === 'ask'
        ? { tools: 'search', kind: 'general' }
        : { tools: 'work', kind: 'code', ...(w.check ? { check: String(w.check) } : {}) }),
      title: String(w.title || w.task)
        .split('\n')[0]
        .slice(0, 60),
      task: String(w.task),
      thread: MINE
    });
  });
  handle('handover', id => feed.left(store.root, String(id)));
  handle('leaveHandover', (id, text) => {
    const p = projects.list().find(p => p.id === id);
    if (p) feed.leave(store.root, p, text, 'you');
  });
  handle('times', () => times.list());
  handle('saveTime', async t => {
    if (t.what === 'claude') await claude.check();
    return times.save(t, projects.list());
  });
  handle('turnTime', (id, on) => times.turn(String(id), !!on));
  handle('removeTime', id => times.remove(String(id)));
  handle('runTime', id => ask({ at: String(id) }));
  handle('retryJob', id => {
    if (!theirs(id)) return ask({ retry: String(id) });
  });
  handle('sayToJob', (id, text) => {
    if (theirs(id)) store.say(id, text, 'you');
  });
  handle('applyJob', id => {
    if (!theirs(id)) apply({ root: store.root, store }, id);
  });
  handle('removeProject', id => projects.remove(id));
  handle('open', id => store.get(id) || (/^[0-9a-f-]{36}$/.test(id) ? store.load(id) : null)); // a job that has just begun
  handle('rename', (id, title) => store.rename(id, String(title)));
  const theirs = id => !chats.running.has(id) && Store.working(store.get(id)); // a job Claude's connector is running
  const closed = id => theirs(id) || store.get(id)?.from === 'claude'; // work from Claude is steered from Claude
  handle('delete', id => {
    if (theirs(id)) store.askStop(id);
    chats.stop(id);
    return store.remove(id);
  });
  handle('send', req => (closed(req.id) ? null : chats.send(first(req))));
  handle('retry', req => (closed(req.id) ? null : chats.retry(first(req))));
  handle('edit', req => (closed(req.id) ? null : chats.edit(first(req))));
  handle('back', req => (closed(req.id) ? null : chats.back(req)));
  handle('forward', req => (closed(req.id) ? null : chats.forward(req)));
  handle('version', req => (theirs(req.id) ? null : chats.version(req)));
  handle('stop', id => (theirs(id) ? store.askStop(id) : chats.stop(id)));
  handle('share', (id, on) => {
    if (!theirs(id)) store.share(id, on);
  });
  handle('addFolder', async () => {
    const folder =
      process.env.REMAI_TEST_FOLDER ||
      (await dialog.showOpenDialog(win, { title: 'Pick a folder RemAI and Claude may read', properties: ['openDirectory'] })).filePaths[0];
    if (folder) shared.setFolders([...shared.folders(), folder]);
  });
  handle('removeFolder', f => shared.setFolders(shared.folders().filter(x => x !== f)));
  handle('openNotes', () => shell.openPath(shared.notes));
  handle('picture', file => {
    const d = pictures.load(store.root, String(file));
    return d && 'data:image/jpeg;base64,' + d;
  });
  // Something the user put into a message: a picture is made smaller, and a text is read as it is.
  handle('attach', async (name, bytes) => {
    name = path.basename(String(name));
    const b = Buffer.from(bytes);
    if (pictures.isPicture(name) || pictures.real(b)) {
      if (!pictures.real(b)) throw new Error(`${name} is not really a picture.`);
      if (b.length > 40e6) throw new Error(`${name} is too big.`);
      return { name, data: (await search.web.browser.ask({ kind: 'picture', data: b.toString('base64') })).data };
    }
    if (b.length > 4e6) throw new Error(`${name} is too big.`);
    const { text } = decode(b);
    if (text.includes('\0')) throw new Error(`${name} is not a text or a picture, so the models cannot read it.`);
    if (!text.trim()) throw new Error(`${name} is empty.`);
    return { name, path: name, text };
  });
  handle('save', async (id, kind) => {
    const c = store.get(id);
    if (!c) return null;
    const ext = kind === 'json' ? 'json' : 'md',
      name = `${exported.nameFor(c)}.${ext}`;
    const file = process.env.REMAI_TEST_SAVE
      ? path.join(process.env.REMAI_TEST_SAVE, name)
      : (
          await dialog.showSaveDialog(win, {
            title: 'Save this chat',
            defaultPath: path.join(app.getPath('documents'), name),
            filters: [ext === 'md' ? { name: 'Markdown', extensions: ['md'] } : { name: 'JSON', extensions: ['json'] }]
          })
        ).filePath;
    if (!file) return null;
    fs.writeFileSync(file, ext === 'md' ? exported.markdown(c) : exported.json(store.root, c));
    return path.basename(file);
  });
  handle('trace', id => chats.trace(id));
  handle('details', async model => ({ ...(await ollama.details(model)), context: chats.memory(model) }));
  handle('totals', () => ({ all: store.totals, pace: store.pace(m => fits.since(m)) }));
  handle('watch', on => machine.watch(on));
  handle('decide', (step, answer) => chats.decide(step, answer));
  require('./ipc/extras')(handle, x);
  require('./ipc/update')(handle, x);
  handle('catalog', (q, from, free) => (from === 'hugging' ? hugging.search(String(q || ''), !!free) : catalog.search(String(q || ''))));
  handle('versions', name => (String(name).includes('/') ? hugging : catalog).versions(String(name)));
  handle('removeModel', async name => {
    await ollama.remove(String(name));
    probes.keep(store.root, String(name));
  });
  handle('network', id =>
    (store.get(id)?.messages || []).filter(m => m.id).map(m => ({ reply: m.id, list: chats.trace(m.id)?.network || [] }))
  );
  handle('pc', () => pc());
  handle('tune', (model, values) => {
    const all = { ...store.settings().tuning },
      own = tuning.clean(values);
    if (Object.keys(own).length) all[model] = own;
    else delete all[model];
    store.settings({ tuning: all });
    return own;
  });
  handle('settings', patch => store.settings(patch));

  handle('theme', theme => {
    nativeTheme.themeSource = theme;
    store.settings({ theme });
  });

  receive(); // what Claude answered while the app was closed
  createWindow();
});
