// The user's own Claude: setting it up on this PC, and how much of the plan is used. See lib/claude.js.
import { remai } from './api';
import { clearError } from './format';
import { beginning } from './models';
import { get, same, set, type State } from './store';

const OLD = 10 * 60000; // numbers that are older are asked for again, while somebody looks at them
export const change = (more: Partial<State['claude']>) => set(s => ({ claude: same(s.claude, { ...s.claude, ...more }) }));

let looking = false;
export async function lookForClaude(picked?: boolean) {
  if (looking && !picked) return;
  looking = true;
  try {
    const was = get().claude.state, r = await remai.claudeLook(!!picked);
    change(r);
    if (r.state !== was) { change({ opened: '' }); if (r.state === 'ready') await loadUse(); }
  } finally { looking = false; }
}
export async function loadUse() { change({ use: await remai.claudeUse().catch(() => null) }); }
export async function refreshUse() {
  if (get().claude.asking) return;
  change({ asking: true, problem: '', triedAt: Date.now() });
  try { change({ use: await remai.claudeRefresh() }); } catch (e) { change({ problem: clearError(e) }); }
  change({ asking: false });
}
export const planName = (plan: string) => (plan ? `your ${plan[0].toUpperCase()}${plan.slice(1)} plan` : 'your Claude plan');

const seen = () => !document.hidden && (!!get().shop || !!get().settings);
// Work of Claude changes the numbers, and so does what the user does elsewhere, which only Claude knows.
setInterval(() => {
  const c = get().claude;
  if (!seen() || c.state !== 'ready' || c.asking) return;
  if (Date.now() - Math.max(c.use?.at || 0, c.triedAt) > OLD) refreshUse(); else loadUse();
}, 2000);
// Somebody who installs it or signs in does that outside of RemAI, so it looks again by itself.
setInterval(() => {
  const { state } = get().claude;
  if (!document.hidden && state && state !== 'ready' && (seen() || beginning())) lookForClaude();
}, 3000);
