// Runs last, when both the chat and the panel are defined.
(async () => {
  const prefs = await remai.settings();
  S.think = prefs.think ?? true;
  S.web = !!prefs.web; S.project = !!prefs.project;
  S.showThought = prefs.showThought ?? true;
  S.model = prefs.model || null;
  P.tab = prefs.tab || 'stats';
  if (prefs.side === false) document.body.classList.add('no-side');
  showChat(); grow(); refreshList(); drawExtras();
  remai.pc().then(pc => { P.pc = pc; });
  await connect();
  showPanel(prefs.panel ?? true);
  $('input').focus();
})();
