// The user's own Claude: setting it up on this PC, and how much of the plan is used. See lib/claude.js.
// state: '' while nobody knows, 'missing', 'out' (not signed in), 'key' (billed by use) or 'ready'.
const CL = { state: '', plan: '', use: null, opened: '', problem: '', asking: false, triedAt: 0 };
const OLD = 10 * 60000; // numbers that are older are asked for again, while somebody looks at them
const drawClaude = () => { drawShop(); drawModels(); drawSettings(); drawBegin(); };

async function lookForClaude(picked) {
  if (CL.looking && !picked) return; CL.looking = true;
  try { const r = await remai.claudeLook(!!picked), was = CL.state; Object.assign(CL, r); if (r.state !== was) { CL.opened = ''; if (r.state === 'ready') await loadUse(); drawClaude(); } } finally { CL.looking = false; }
}
// What is missing, and the button that does something about it.
const SETUP = {
  missing: ['It is not on this PC yet. You need a Claude plan for it, such as Pro or Max.', 'Install Claude Code', 'save', () => remai.claudeInstall(), 'The installer runs in a window of its own.'],
  out: ['It is installed. Sign in once with your Claude account.', 'Sign in', 'key', () => remai.claudeSignIn(), 'Your browser opens for it.'],
  key: ['It is signed in with a key that is billed by use. RemAI only works with a Claude plan.', 'Sign in with your plan', 'key', () => remai.claudeSignIn(), 'Your browser opens for it.']
};
const planName = () => (CL.plan ? `your ${CL.plan[0].toUpperCase()}${CL.plan.slice(1)} plan` : 'your Claude plan');
// Returns the line about it, and what can be pressed or is waited for.
function claudeSetup(make = button) {
  const s = SETUP[CL.state]; if (!s) return [CL.state ? `Connected, on ${planName()}.` : 'Looking for Claude Code', []];
  const [about, word, pic, fn, then] = s;
  return [about, [answers(make(CL.opened ? `${word} again` : word, async () => { CL.opened = CL.state; await fn(); drawClaude(); }, { pic })), ...(CL.opened ? [waitingLine(`${then} RemAI goes on by itself when it is done.`)] : [])]];
}
// In the window with the models
function claudeCard() {
  const ready = CL.state === 'ready', [about, more] = claudeSetup(), row = entry('Claude Code', [about, ready && 'It can answer in your chats, and do work you start in a project.', ready && usageOfClaude(), ...more]);
  row.classList.add('claude-card'); if (ready) row.append(button('Chat with Claude', () => { shop.close(); pickClaude(); }, { pic: 'chat' })); return row;
}

/* ---------- How much of the plan is used ---------- */
const clockOf = t => new Date(t).toLocaleString('en-GB', { ...(new Date(t).toDateString() !== new Date().toDateString() ? { weekday: 'long' } : {}), hour: '2-digit', minute: '2-digit' });
async function loadUse() { CL.use = await remai.claudeUse().catch(() => null); }
async function refreshUse() {
  if (CL.asking) return; Object.assign(CL, { asking: true, problem: '', triedAt: Date.now() }); drawClaude();
  try { CL.use = await remai.claudeRefresh(); } catch (e) { CL.problem = clearError(e); }
  CL.asking = false; drawClaude();
}
// limit: where Claude stops, when that is set.
function usageOfClaude(limit) {
  const box = el('div', 'claude-use'), use = CL.use, line = el('div', 'as-of');
  if (use?.windows.length) box.append(usage(use.windows.map(w => ({ name: w.name === 'weekly' ? 'This week' : '5 hours', used: w.used, title: `Starts anew ${clockOf(w.resets)}` })), limit));
  if (CL.asking) line.append(waitLine('Asking Claude', 'small'));
  else line.append(CL.problem ? el('small', 'bad', CL.problem) : el('small', '', use?.at ? `As Claude said ${when(use.at) === clockOf(use.at) ? 'at ' : ''}${clockOf(use.at)}` : 'How much is used is not known yet'), iconButton('retry', 'Ask Claude how much is used now', refreshUse));
  box.append(line); return box;
}
const seesUse = () => !document.hidden && (shop.open || $('project-settings').open);
// Work of Claude changes the numbers, and so does what the user does elsewhere, which only Claude knows.
setInterval(async () => {
  if (!seesUse() || CL.state !== 'ready' || CL.asking) return;
  if (Date.now() - Math.max(CL.use?.at || 0, CL.triedAt) > OLD) return refreshUse();
  const was = JSON.stringify(CL.use); await loadUse(); if (JSON.stringify(CL.use) !== was) drawClaude();
}, 2000);
// Somebody who installs it or signs in does that outside of RemAI, so it looks again by itself.
setInterval(() => { if (!document.hidden && CL.state && CL.state !== 'ready' && (shop.open || $('project-settings').open || beginning())) lookForClaude(); }, 3000);

/* ---------- A chat goes on in Claude Desktop ---------- */
$('in-claude').onclick = async () => {
  const b = $('in-claude'); b.disabled = true; setTimeout(() => { b.disabled = false; }, 4000);
  try { await remai.openInClaude(S.id); } catch (e) { notice(clearError(e)); }
};
