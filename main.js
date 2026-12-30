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
const { Ollama, HALF } = require('./lib/ollama');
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
const { Projects, modelFor, KINDS, bridge } = require('./lib/projects');
const tuning = require('./lib/tuning');
const { Fit } = require('./lib/fit');
const { Rules } = require('./lib/rules');
const { lessons } = require('./lib/lessons');
const { apply } = require('./bridge/work');
const { Skills, homeOf } = require('./lib/skills');
const catalog = require('./lib/catalog');
const library = require('./lib/library');
const edits = require('./lib/edits');
const { review } = require('./lib/partly');
const { likely: likelyFormats } = require('./lib/tidy');
const exported = require('./lib/export');
const { decode } = require('./lib/files');
const { Times, FROM, recent } = require('./lib/times');
const { ready } = require('./lib/ready');
const { Tell } = require('./lib/tell');
const unreal = require('./lib/unreal');
const desktop = require('./lib/desktop');
const { talks, leads, lead } = require('./lib/talks');
const { log, watch } = require('./lib/log');
const { version, stamp, head } = require('./lib/version');

watch('app');
process.on('unhandledRejection', e => log('app', e));
const { advise, gather, keep: keepAdvice } = require('./lib/advise');
const { Claude } = require('./lib/claude');
const { draft } = require('./lib/draft');
const { Toolbox, badAddress, MINE } = require('./lib/toolbox');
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
  handle('status', () => ollama.ensureRunning());
  handle('models', () => ollama.models());
  handle('broke', text => log('window', text));
  handle('about', () => ({ commit: version(), at: stamp()?.at || 0, folder: head(path.dirname(bridge())) }));
  handle('unload', () => ollama.unloadAll());
  handle('spread', name => ollama.spread(String(name)).catch(() => null));
  // A model from Hugging Face is tried once before jobs may use it.
  const testing = new Set();
  const test = async name => {
    if (testing.has(name)) return;
    testing.add(name);
    chats.emit({ type: 'probed', name });
    try {
      const end = await line.together();
      try {
        probes.keep(store.root, name, await probes.probe(ollama, name));
      } finally {
        end();
      }
    } catch {
      /* it can be tried again */
    } finally {
      testing.delete(name);
      chats.emit({ type: 'probed', name });
    }
  };
  handle('pull', async name => {
    name = String(name);
    const problem = await ollama.pull(name, p => chats.emit({ type: 'pull', name, ...p }));
    if (!problem && probes.mine(name)) test(name);
    return problem;
  });
  handle('testModel', name => {
    test(String(name));
  });
  handle('probes', () => ({ done: probes.all(store.root), now: [...testing] }));
  // Finds how much of a model goes on the card best, for the memory of a chat and for the larger one of big jobs.
  let fitting = null;
  const fitted = () => ({
    best: fits.all().best,
    usual: ollama.context,
    now: fitting && { model: fitting.model, doing: fitting.doing, share: fitting.share, part: fitting.part },
    bad: fitted.bad
  });
  handle('fits', async () => {
    await fits.complete(ollama);
    return fitted();
  });
  handle('stopFit', () => fitting?.halt.abort());
  // The user's own message goes first, and two things on the card at once would only disturb each other.
  const first = req => {
    if (fitting && !/^claude/i.test(req.model || '')) {
      fitted.bad = {
        model: fitting.model,
        why: 'It stopped, because you wrote a message. Fit it again when you do not need the models for a few minutes.'
      };
      fitting.halt.abort();
    }
    return req;
  };
  chats.held = () => !!fitting;
  chats.watched = id => {
    const v = store.settings().views?.[id];
    return !!v?.open && v.tab === 'tokens';
  };
  handle('findFit', async model => {
    if (fitting) throw new Error(`${fitting.model} is being tried now.`);
    if (chats.running.size || [...advice.values()].some(a => a.state === 'working'))
      throw new Error('A model is answering now. Fit this one when it is done.');
    model = String(model);
    const mine = (fitting = { model, doing: 'Waiting for its turn', halt: new AbortController() }),
      say = (t, share = 0) => {
        mine.doing = t;
        mine.share = share;
        chats.emit({ type: 'fit' });
      };
    fitted.bad = null;
    say(mine.doing);
    (async () => {
      const end = await line.together({ signal: mine.halt.signal });
      try {
        const usual = tuning.tuning(store.settings(), model).context || ollama.context;
        const sizes = [...new Set([usual, 32768])];
        const signal = mine.halt.signal,
          of = sizes.length + 1;
        let found, near;
        for (const [i, context] of sizes.entries()) {
          mine.part = { at: i + 1, of, context, big: i > 0 };
          const r = await fits.measure(ollama, model, context, { signal, near, say: (t, share) => say(t, (i + share) / of) });
          found ||= r;
          if (r.layers && !r.crowded) near = { layers: r.layers, each: r.each, context };
        }
        mine.part = { at: of, of, context: usual, speeds: true };
        await fits.rest(ollama, model, usual, {
          signal,
          half: HALF,
          full: found.speed || found.was,
          say: (t, share) => say(t, (of - 1 + share) / of)
        });
      } finally {
        end();
      }
    })()
      .catch(e => {
        if (!mine.halt.signal.aborted) fitted.bad = { model, why: e.message };
      })
      .finally(() => {
        fitting = null;
        chats.emit({ type: 'fit' });
      });
  });
  handle('forgetFit', model => {
    fits.forget(String(model));
    return fitted();
  });
  handle('cancelPull', () => ollama.cancelPull());
  handle('list', () => {
    const seen = feed.seen(store.root),
      told = feed.told(store.root);
    return store
      .list(projects.list())
      .map(x => (x.job || !x.shared ? x : { ...x, claude: feed.standing(store.root, store.get(x.id), seen, told) }));
  });
  handle('projects', () => {
    const setup = projects.claudeSetup();
    const usual = p =>
      Object.fromEntries(Object.keys(KINDS).map(k => [k, modelFor(k, { models: { ...p.models, [k]: '' } }, store.settings())])); // what holds when the project says nothing
    return projects.list().map(p => {
      const linked = projects.linked(p.folder, setup),
        hears = projects.hears(p.folder),
        of = leads(p.folder);
      return {
        ...p,
        linked,
        hears,
        leads: of,
        usual: usual(p),
        talks: linked
          ? [
              ...(hears ? lead(store.root, p.folder, p.id, of) : []),
              ...talks(store.root, p.folder, s => projects.threadTitle(s, p.folder), p.talk)
            ]
          : []
      };
    });
  });
  handle('projectModel', (id, kind, name) => projects.setModel(id, kind, name));
  handle('claudeProjects', () => {
    const have = projects.list();
    return projects.fromClaude().filter(p => !have.some(h => h.folder.toLowerCase() === p.folder.toLowerCase()));
  });
  // Adding a project lets Claude and the local model read its folder.
  handle('addProject', async folder => {
    folder ||=
      process.env.REMAI_TEST_FOLDER ||
      (await dialog.showOpenDialog(win, { title: 'Pick the folder of the project', properties: ['openDirectory'] })).filePaths[0];
    const p = folder && fs.statSync(folder).isDirectory() ? projects.add(folder, true) : null;
    if (p && !shared.folders().includes(p.folder)) shared.setFolders([...shared.folders(), p.folder]);
    return p;
  });
  handle('linkProject', id => {
    const p = projects.list().find(p => p.id === id);
    return p && projects.link(p.folder);
  });
  handle('renameProject', (id, name) => projects.rename(id, name));
  handle('allowEdits', (id, on) => projects.allowEdits(id, on));
  const rulesOf = id => {
    const p = projects.list().find(p => p.id === id);
    if (!p) throw new Error('That project is not here any more.');
    return new Rules(app.getPath('userData'), p);
  };
  handle('rules', id => {
    const r = rulesOf(id);
    return { items: r.items, log: r.data.log.slice(-20).reverse(), stale: r.stale() };
  });
  handle('writeRules', (id, change) => {
    rulesOf(id).write(change, 'you');
  });
  // A model reads the documents of a project and suggests rules and settings. The user picks, see lib/advise.js.
  const advice = new Map(),
    told = id => {
      const a = advice.get(id);
      return a ? { state: a.state, model: a.model, items: a.items, why: a.why, n: a.n, waiting: a.waiting } : null;
    };
  handle('advice', id => told(id));
  handle('advise', async (id, picked) => {
    if (advice.get(id)?.state === 'working') return;
    if (fitting) throw new Error(`${fitting.model} is being fitted now. Try again when that is done.`);
    const p = projects.list().find(p => p.id === id);
    if (!p) return;
    const names = (await ollama.models()).map(m => m.name),
      model = names.includes(picked) ? picked : modelFor('general', p, store.settings(), names);
    if (!names.includes(model)) throw new Error('There is no model on this PC yet. Add one under Models.');
    const a = { state: 'working', model, items: [], n: 0, waiting: true, halt: new AbortController() },
      say = () => chats.emit({ type: 'advice', id });
    advice.set(id, a);
    say();
    (async () => {
      const end = await line.together({ signal: a.halt.signal });
      a.waiting = false;
      say();
      try {
        const likely = projects.likely(p.folder),
          rules = rulesOf(id),
          long = gather(p, rules, likely).text.length / 3.2 + 4500,
          r = await advise({
            ollama,
            model,
            project: p,
            rules,
            likely,
            context: Math.max(chats.memory(model), long > 16384 ? 32768 : 0),
            signal: a.halt.signal,
            say: n => {
              a.n = n;
              say();
            }
          });
        Object.assign(a, { state: 'ready', items: r.items });
      } finally {
        end();
      }
    })()
      .catch(e => {
        if (a.halt.signal.aborted) {
          if (advice.get(id) === a) advice.delete(id);
        } /* a new one can run already */ else Object.assign(a, { state: 'bad', why: e.message });
      })
      .finally(say);
  });
  handle('endAdvice', id => {
    advice.get(id)?.halt.abort();
    advice.delete(id);
  });
  handle('takeAdvice', (id, picks) => {
    const a = advice.get(id);
    if (a?.state !== 'ready') return;
    keepAdvice(
      projects,
      rulesOf(id),
      id,
      a.items.filter((_, i) => picks.includes(i)),
      a.model
    );
    advice.delete(id);
  });
  handle('undoRule', (id, entry) => rulesOf(id).undo(entry));
  handle('lessons', id =>
    lessons(
      [...store.items.values()].filter(c => c.job),
      id,
      rulesOf(id).data.settled
    )
  );
  handle('settleLesson', (id, ids, text) => {
    const r = rulesOf(id);
    if (text) r.write({ add: [{ kind: 'rule', text }] }, 'you', 'The same correction kept coming back');
    r.settle(ids);
  });
  handle('likelyChecks', id => projects.likely(projects.list().find(p => p.id === id)?.folder || ''));
  handle('setTalk', (id, session) => projects.setTalk(id, session));
  handle('openLeads', id => {
    const p = projects.list().find(p => p.id === id),
      to = p && leads(p.folder);
    if (to) return openUrl(`claude://claude.ai/code/project/${to.id}`);
  });
  handle('claudeLook', async picked => {
    const r = await claude.look();
    if (picked && r.state === 'ready') claude.note({ bad: null });
    return r;
  });
  handle('claudeInstall', () => claude.install());
  handle('claudeSignIn', () => claude.signIn());
  handle('claudeRefresh', () => claude.ask());
  handle('openInClaude', id => {
    const s = store.get(id)?.claude;
    if (!s) throw new Error('Claude has not answered in this chat yet.');
    claude.desktop(s.session, s.folder);
  });
  handle('desktop', () => desktop.state());
  handle('testLink', id => {
    const p = projects.list().find(p => p.id === id);
    if (!p) throw new Error('This project was removed.');
    return require('./lib/linktest').test(projects, p);
  });
  handle('linkDesktop', on => desktop.link(bridge(), !!on));
  handle('claudeUse', () => claude.state());
  handle('setClaude', async (id, o) => {
    if (o.on === true) await claude.check();
    projects.setClaude(id, o);
  });
  handle('setCommands', (id, level) => projects.setCommands(id, level));
  handle('setFormat', (id, format) => projects.setFormat(id, format));
  handle('likelyFormats', id => {
    const p = projects.list().find(p => p.id === id);
    return p ? likelyFormats(p.folder) : [];
  });
  // What can say that a piece of work is finished: what is allowed already, and what this project probably has.
  handle('proofs', id => {
    const p = projects.list().find(p => p.id === id);
    if (!p) return { ready: [], likely: [] };
    const ready = [
      ...(unreal.find(p.folder) ? ['test', 'build'] : []),
      ...(p.checks || []).filter(c => c.state === 'yes').map(c => c.command)
    ];
    return { ready, likely: projects.likely(p.folder).filter(c => !ready.includes(c)), unreal: !!unreal.find(p.folder) };
  });
  handle('setCheck', (id, command, state) => projects.setCheck(id, command, state, 'you'));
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
  handle('extras', () => ({
    desktop: desktop.state(),
    connectors: connectors.list(),
    projects: projects.list().map(p => ({ id: p.id, name: p.name })),
    skills: skills.list().map(s => ({
      ...s,
      home: homeOf(s, projects.list(), store.settings().skillFor),
      on: !!s.own || !(store.settings().skillsOff || []).includes(s.name)
    })),
    allowed: store.settings().allowed || [],
    search: search.status(),
    folders: shared.folders()
  }));
  handle('readConnector', (name, text) =>
    Object.entries(Connectors.parse(name, text)).map(([n, c]) => ({
      name: n,
      url: c.url,
      command: c.command && [c.command, ...c.args].join(' '),
      secrets: Object.keys({ ...c.env, ...c.headers })
    }))
  );
  handle('addConnector', (name, text) => connectors.add(Connectors.parse(name, text)));
  handle('removeConnector', async name => {
    await connectors.remove(name);
    store.settings({ allowed: (store.settings().allowed || []).filter(k => !k.startsWith(name + '/')) });
  });
  handle('toggleConnector', (name, on) => connectors.toggle(name, on));
  handle('nearby', () => ({
    unreal: projects
      .list()
      .map(p => unreal.find(p.folder))
      .filter(Boolean)
      .map(p => p.name),
    claude: Object.entries(projects.claudeServers()).map(([name, c]) => ({
      name,
      where: c.url || [c.command, ...(c.args || [])].join(' '),
      secrets: Object.keys({ ...c.env, ...c.headers })
    }))
  }));
  handle('addOwn', name => connectors.addOwn(String(name)));
  handle('addFromClaude', name => {
    const c = projects.claudeServers()[name];
    if (!c) throw new Error('Claude no longer has that connector.');
    return connectors.addFromClaude(name, c);
  });
  handle('undoEdit', (id, step) => {
    const c = store.get(id),
      part = c?.messages.flatMap(m => m.parts || []).find(p => p.id === step);
    if (!part?.changes || part.undone || chats.running.has(id)) return;
    edits.undo(path.join(store.root, 'undo', step + '.json'));
    part.undone = Date.now();
    store.save(c);
  });
  handle('connect', name => connectors.connect(name, true));
  handle('allowTool', (key, on) => {
    const rest = (store.settings().allowed || []).filter(k => k !== key);
    store.settings({ allowed: on ? [...rest, key] : rest });
  });
  handle('toggleSkill', (name, on) => {
    if (skills.list().some(s => s.own && s.name === name)) return;
    const off = (store.settings().skillsOff || []).filter(n => n !== name);
    store.settings({ skillsOff: on ? off : [...off, name] });
  });
  handle('skillHome', (name, id) => {
    store.settings({ skillFor: { ...store.settings().skillFor, [name]: String(id || '') } });
  });
  handle('addSkill', async () => {
    const folder =
      process.env.REMAI_TEST_SKILL ||
      (await dialog.showOpenDialog(win, { title: 'Pick a skill folder, the one with SKILL.md in it', properties: ['openDirectory'] }))
        .filePaths[0];
    return folder ? skills.add(folder) : null;
  });
  // The library, and making your own
  handle('findConnectors', q => library.connectors(q));
  handle('addFound', (e, name, values) =>
    connectors.add(Connectors.parse(name, JSON.stringify({ [name || e.name]: library.setup(e, values) })))
  );
  handle('skillSources', () => library.SOURCES);
  handle('findSkillRepos', q => library.repos(q));
  handle('findSkills', repo => library.skills(repo));
  handle('fetchSkill', (repo, dir) => library.fetchSkill(repo, dir, folder => skills.add(folder)));
  let drafting = null;
  handle('draft', async ({ kind, wish, url, model }) => {
    drafting?.abort();
    const mine = (drafting = new AbortController());
    let page = '';
    if (url) {
      const bad = badAddress(url);
      if (bad) throw new Error(bad);
      page = await search.run({ url, max: 24000 }, mine.signal).catch(() => {
        throw new Error('That page could not be read. Leave the address empty, or paste the important part above.');
      });
    }
    const end = await line.together({ signal: mine.signal });
    try {
      return await draft(
        { kind: kind === 'skill' ? 'skill' : 'connector', wish: String(wish), page },
        { ollama, model, signal: mine.signal }
      );
    } finally {
      end();
    }
  });
  handle('stopDraft', () => drafting?.abort());
  handle('makeSkill', s => skills.write(s));
  handle('makeConnector', (d, key) => connectors.addMade(d, key));
  handle('removeSkill', name => {
    const f = skills.remove(name);
    return f && shell.trashItem(f);
  });
  handle('searchKey', (id, key) => {
    search.key(id, String(key).trim());
  });
  handle('searchBackup', on => {
    search.backup(!!on);
  });
  handle('searchAgain', id => search.wake(id));
  handle('openSkills', () => shell.openPath(skills.dir));
  handle('openFiles', name => {
    const dir = connectors.folder(String(name));
    if (!dir || !fs.existsSync(dir)) throw new Error('That folder is not here any more.');
    if (process.env.REMAI_DATA) return emit({ type: 'open-folder', dir });
    return shell.openPath(dir);
  });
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
