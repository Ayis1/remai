// What the window asks about connectors and skills: those that are set up, the library, making your own, and the web search.
const fs = require('fs');
const path = require('path');
const { dialog, shell } = require('electron');
const { Connectors } = require('../lib/connectors');
const { homeOf } = require('../lib/skills');
const library = require('../lib/library');
const edits = require('../lib/edits');
const unreal = require('../lib/unreal');
const desktop = require('../lib/desktop');
const { draft } = require('../lib/draft');
const { badAddress } = require('../lib/toolbox');

/** @param {(name: string, fn: (...args: any[]) => any) => void} handle @param {object} x what main.js shares, see there */
module.exports = (handle, x) => {
  const { store, ollama, chats, line, projects, shared, connectors, skills, search, emit } = x;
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
      (await dialog.showOpenDialog(x.win(), { title: 'Pick a skill folder, the one with SKILL.md in it', properties: ['openDirectory'] }))
        .filePaths[0];
    return folder ? skills.add(folder) : null;
  });
  // The library, and making your own
  handle('findConnectors', q => library.connectors(q));
  handle('addFound', (e, name, values) =>
    connectors.add(Connectors.parse(name, JSON.stringify({ [name || e.name]: library.setup(e, values) })))
  );
  handle('readSkill', name => skills.read(String(name)));
  handle('codeRules', () =>
    require('../lib/lazy')
      .LAZY.split('\n')
      .slice(1)
      .map(l => l.replace(/^- /, ''))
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
};
