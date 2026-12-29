// Runs last, when both the chat and the panel are defined.
(async () => {
  const prefs = await remai.settings();
  S.think = prefs.think ?? true; S.levels = prefs.levels || {};
  T.wide = prefs.stage || 0;
  S.openThought = !!prefs.openThought; S.openCode = !!prefs.openCode;
  S.defaults = prefs; S.prompts = prefs.prompts || null;
  S.shut = new Set(prefs.shut || []);
  S.model = prefs.model || prefs.jobModel || null;
  P.views = prefs.views || {};
  if (prefs.side === false) document.body.classList.add('no-side');
  W.projects = await remai.projects();
  showChat(); grow(); refreshList(); drawExtras();
  remai.pc().then(pc => { P.pc = pc; });
  await connect();
  drawPanel(true);
  setInterval(() => { if (!document.hidden && S.list.some(c => c.job?.state === 'running' || c.job?.state === 'waiting')) refreshList(); }, 1000);
})();
