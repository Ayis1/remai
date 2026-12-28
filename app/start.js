// Runs last, when both the chat and the panel are defined.
(async () => {
  const prefs = await remai.settings();
  S.think = prefs.think ?? true;
  S.web = !!prefs.web; S.project = !!prefs.project;
  S.openThought = !!prefs.openThought;
  S.defaults = prefs;
  S.shut = new Set(prefs.shut || []);
  S.model = prefs.model || prefs.jobModel || null;
  P.tab = prefs.tab || 'stats';
  P.open = prefs.panel ?? true;
  if (prefs.side === false) document.body.classList.add('no-side');
  W.projects = await remai.projects();
  showChat(); grow(); refreshList(); drawExtras();
  remai.pc().then(pc => { P.pc = pc; });
  await connect();
  showPanel(P.open);
  setInterval(() => { if (!document.hidden && S.list.some(c => c.job?.state === 'running' || c.job?.state === 'waiting')) refreshList(); }, 1000);
})();
