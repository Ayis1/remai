// The panel on the right: what the model and the PC are doing. It never changes a chat.
import { remai } from './api';
import { loadPace, refreshModels } from './models';
import { get, set, type State } from './store';
import { closeStage } from './stage';
import type { Message } from './types';

/** Stats belong to a chat, a job or a thread. Other pages have none. */
export const panelOf = (s: Pick<State, 'chat' | 'place' | 'thread'> = get()) => (s.chat ? 'chat' : s.place && s.thread ? 'thread' : '');
const viewKey = (s: State) => (s.chat ? s.id! : s.place && s.thread ? `${s.place}/${s.thread}` : '');
export const panelOpen = (s = get()) => !!panelOf(s) && !!s.views[viewKey(s)]?.open;
export const panelTab = (s = get()) => s.views[viewKey(s)]?.tab || 'stats';
/** The model behind the reply being looked at. What is picked for the next message says nothing about it. */
export const modelShown = (s = get()): string | null => s.trace?.model || s.chat?.messages.find(m => m.id && m.id === s.replyId)?.model || (s.chat && s.list.find(c => c.id === s.id)?.job?.model) || null;

export function keepView(change: { open?: boolean; tab?: string }) {
  const key = viewKey(get());
  if (!key) return;
  const { [key]: was, ...rest } = get().views;
  const views = Object.fromEntries([...Object.entries(rest).slice(-300), [key, { ...was, ...change }]]);
  set({ views }); remai.settings({ views });
}
export function showPanel(on: boolean) {
  keepView({ open: on });
  if (on) loadDetails();
}
export function togglePanel() {
  if (!panelOf()) return;
  if (get().stage.open && !panelOpen()) closeStage();
  showPanel(!panelOpen());
}

export async function inspect(message?: Message) {
  const id = message?.id || null;
  set(s => ({ replyId: id, trace: s.trace?.id === id ? s.trace : null }));
  if (id) {
    const trace = await remai.trace(id);
    if (get().replyId !== id) return;
    if (trace) for (const e of missed(id)) addTokens(trace, e);
    set(s => ({ trace, traceTick: s.traceTick + 1 }));
  }
  if (modelShown() !== get().detailsOf) loadDetails();
}
export async function loadDetails() {
  await loadPace();
  const name = modelShown();
  set({ detailsOf: name });
  const details = name ? await remai.details(name).catch(() => null) : null;
  if (get().detailsOf === name) set({ details }); // or another reply is looked at by now
}

/* ---------- Requests to the internet ---------- */
export async function loadNetwork() {
  const id = get().id, replies = id ? await remai.network(id) : [];
  if (get().id === id) set({ net: { id, replies } });
}
export function netEvent(e: any) {
  if (e.id !== get().id) return;
  set(({ net }) => {
    const known = net.replies.some(r => r.reply === e.reply), all = known ? net.replies : [...net.replies, { reply: e.reply, list: [] }];
    return { net: { ...net, replies: all.map(r => { if (r.reply !== e.reply) return r; const list = [...r.list]; list[e.index] = e.entry; return { ...r, list }; }) } };
  });
}

/* ---------- Events ---------- */
// A reply that is being written is fetched as it is at one moment, while its next pieces are on their way already.
// So the last pieces are kept, and each says how much there was with it. What is known already is not added twice.
const KEEP = 300, pieces: any[] = [];
export function keepPiece(e: any) { pieces.push(e); if (pieces.length > KEEP) pieces.shift(); }
export const missed = (reply: string) => pieces.filter(e => e.reply === reply);
function addTokens(trace: any, e: any) {
  if (e.type === 'delta' && e.total > trace.tokens.length) trace.tokens.push(...e.tokens.slice(-(e.total - trace.tokens.length)));
}
const grown = () => set(s => ({ traceTick: s.traceTick + 1 }));
let queued = false, checked = 0;
export function panelEvent(e: any) {
  if (e.type === 'machine') {
    set({ machine: e });
    if (panelOpen() && Date.now() - checked > 5000) { checked = Date.now(); refreshModels(); }
    return;
  }
  const { trace } = get();
  if (!trace || (e.reply !== trace.id && e.reply?.id !== trace.id)) return;
  if (e.type === 'request') {
    Object.assign(trace, { request: e.request, toolMs: e.toolMs });
    (trace.rounds ||= [])[e.start ? trace.rounds.length : 0] = e.start;
    grown();
  }
  if (e.type === 'delta') {
    addTokens(trace, e);
    if (!queued) { queued = true; setTimeout(() => { queued = false; grown(); }, 120); }
  }
  if (e.type === 'done') { Object.assign(trace, { final: e.final, endedMs: e.endedMs, toolMs: e.toolMs }); grown(); }
}
