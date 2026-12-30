// What the window asks about projects: adding and connecting them, their rules, checks and settings, and Claude's part in them.
const fs = require('fs');
const { app, dialog } = require('electron');
const { modelFor, KINDS, bridge } = require('../lib/projects');
const { Rules } = require('../lib/rules');
const { lessons } = require('../lib/lessons');
const { likely: likelyFormats } = require('../lib/tidy');
const unreal = require('../lib/unreal');
const desktop = require('../lib/desktop');
const { talks, leads, lead } = require('../lib/talks');
const { advise, gather, keep: keepAdvice } = require('../lib/advise');

/** @param {(name: string, fn: (...args: any[]) => any) => void} handle @param {object} x what main.js shares, see there */
module.exports = (handle, x) => {
  const { store, ollama, chats, line, projects, shared, claude, openUrl, advice } = x;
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
      (await dialog.showOpenDialog(x.win(), { title: 'Pick the folder of the project', properties: ['openDirectory'] })).filePaths[0];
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
  const told = id => {
    const a = advice.get(id);
    return a ? { state: a.state, model: a.model, items: a.items, why: a.why, n: a.n, waiting: a.waiting } : null;
  };
  handle('advice', id => told(id));
  handle('advise', async (id, picked) => {
    if (advice.get(id)?.state === 'working') return;
    if (x.fitting()) throw new Error(`${x.fitting().model} is being fitted now. Try again when that is done.`);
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
    return require('../lib/linktest').test(projects, p);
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
};
