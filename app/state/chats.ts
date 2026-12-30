// Opening chats, sending messages, and what the main process says meanwhile.
import { writePart } from '../../lib/measure.js';
import { remai } from './api';
import { attached, filled, setHeld } from './compose';
import { loadExtras } from './extras';
import { clearError } from './format';
import { talkOf, talkId, options, pickTalk, refreshModels, loadPace, lookAtFits, lookAtProbes, settleChoice, focusInput } from './models';
import { inspect, keepPiece, loadDetails, loadNetwork, missed, netEvent, panelEvent } from './panel';
import { get, liveMessage, paint, same, set, withItem, type State } from './store';
import { stageEvent, stageFor, stageStays } from './stage';
import type { About, Chat, Message } from './types';
import { loadAdvice, loadProjects, loadQueue, projectName } from './work';

const drafts = new Map<string | null, string>();
export const dropDraft = (id: string | null) => drafts.delete(id);
export const keepDraft = () => drafts.set(get().id, get().text);
export const fromClaude = (s = get()) => s.chat?.from === 'claude'; // work from Claude is steered from Claude, so it is only watched here
export const notice = (text: string, again?: () => void) => set({ notice: text ? { text, again } : null });

/** Puts a chat on screen, or shows it anew after it changed. at: where in it one stands then. */
export function show(chat: Chat | null, more: Partial<State> = {}, at: State['shown']['at'] = 'bottom') {
  const last = chat?.messages.at(-1);
  if (last?.id && last.role === 'assistant' && !last.stats) for (const e of missed(last.id)) if (e.type === 'delta' && !e.call) addPiece(last, e); // what came while it was fetched
  set({ ...more, chat, shown: { n: get().shown.n + 1, at } });
  document.title = chat ? `${chat.title} - RemAI` : 'RemAI';
  inspect(chat?.messages.findLast(m => m.role === 'assistant'));
  loadNetwork();
}

let turn = 0; // another chat can be picked while one is read from disk
export const leaveOpening = () => { turn++; };
export async function open(id: string | null, project: About = '') {
  const mine = ++turn;
  const chat: Chat | null = id ? await remai.open(id) : null;
  if (mine !== turn) return;
  keepDraft();
  const to = chat?.messages.findLast(m => m.role === 'user')?.to;
  show(chat, { id, place: null, thread: null, project: chat ? chat.project || !!chat.all : project, text: drafts.get(id) || '', menu: null }, chat?.job?.changes ? 'top' : 'bottom'); // what changed stands at the top
  if (to && talkOf(to)) pickTalk(to); else if (talkId()) set(s => ({ model: s.own || s.models[0]?.name || null }));
  settleChoice(); stageFor(id); focusInput();
}
/** From the page of a project it is about that project. */
export const newChat = (project?: About) => open(null, project ?? (projectName(get().place) ? get().place! : ''));

export function begin(chat: Chat | null) {
  if (!chat) return;
  leaveOpening(); drafts.delete(get().id); stageStays(chat.id);
  // Sent to a conversation in Claude, no model answers.
  const busy = chat.messages.at(-1)?.to ? get().busy : withItem(get().busy, chat.id, true);
  show(chat, { id: chat.id, place: null, thread: null, busy });
  refreshList();
}
export async function send(text: string) {
  const { id, model, busy } = get(), held = attached();
  if (!model || (id && busy.has(id))) return;
  setHeld(id, []); notice('');
  let sent: Chat;
  try {
    sent = await remai.send({ ...options(), id, text: filled(text), title: text, files: held.filter(x => x.text), images: held.filter(x => x.data) });
    if (!sent) throw new Error('This chat is still being worked on. Send your message when that is done.');
  } catch (e) {
    setHeld(id, held);
    if (get().id !== id) { drafts.set(id, text); return; }
    set({ text }); notice(clearError(e)); return;
  }
  if (get().id === id) begin(sent);
}

/* ---------- The list ---------- */
const theirs = new Set<string>(); // chats a connector of Claude is writing in
export async function refreshList() {
  const [list] = await Promise.all([remai.list(), loadQueue()]);
  set(s => ({ list: same(s.list, list), loaded: true }));
  for (const c of get().list) if (theirs.has(c.id) && !c.working) {
    theirs.delete(c.id); set(s => ({ busy: withItem(s.busy, c.id, false) }));
    if (get().id === c.id && get().chat) show(get().chat);
  }
  const { projects } = get(); // Claude opened a new one
  if (list.some((c: any) => c.job && c.project && !projects.some(p => p.id === c.project))) set({ projects: await remai.projects() });
  if (get().modelsOpen || get().shop) loadPace();
}
// A connector that was closed halfway says nothing any more, so its silence has to be noticed here.
setInterval(() => { if (theirs.size || (get().place === 'queue' && !document.hidden)) refreshList(); }, 3000);
setInterval(() => { if (!document.hidden && get().list.some(c => c.job?.state === 'running' || c.job?.state === 'waiting')) refreshList(); }, 1000);

/* ---------- Events ---------- */
// Claude's connector wrote to a chat while this window was open.
function outsideChange(e: { chat: Chat; working: boolean }) {
  if (e.working) theirs.add(e.chat.id); else theirs.delete(e.chat.id);
  const { id, chat, replyId } = get(), was = liveMessage();
  set(s => ({ busy: withItem(s.busy, e.chat.id, e.working) }));
  if (id === e.chat.id && chat) {
    if (was && e.chat.messages.length === chat.messages.length) { // only the reply grew
      const last = e.chat.messages.at(-1)!;
      set({ chat: e.chat }); paint(); refreshList(); loadNetwork();
      if (!replyId || replyId === last.id) inspect(last);
      return;
    }
    show(e.chat, {}, 'stay');
  }
  refreshList();
}

const own: Record<string, (e: any) => void> = {
  show: e => { if (get().id !== e.id) open(e.id); },
  told: () => {},
  heard: () => { refreshList(); },
  stage: stageEvent,
  servers: stageEvent,
  advice: e => { if (get().settings === e.id) loadAdvice(e.id); },
  fit: () => { lookAtFits(); },
  probed: () => { lookAtProbes(); },
  pull: e => set({ pull: e }),
  loading: e => {
    set(s => ({ loading: e.on ? { model: e.model, since: Date.now() } : s.loading?.model === e.model ? null : s.loading }));
    if (e.problem) notice(`${e.model} could not be loaded. ${e.problem}`);
    refreshModels();
  },
  connectors: () => { loadExtras(); },
  net: netEvent,
  line: e => { const m = liveMessage(e.id); if (m) { m.waiting = e.waiting; if (!e.waiting) m.at = Date.now(); paint(); } },
  crowd: e => { const m = liveMessage(e.id); if (m) { m.crowd = e.crowd; paint(); } },
  search: e => set(s => ({ extras: s.extras && { ...s.extras, search: e.status } })),
  outside: outsideChange
};
/** Adds a piece to a reply that is being written, unless it holds it already. */
function addPiece(m: Message, e: any) {
  if (e.type === 'step') { m.parts![e.index] = e.part; if (e.content != null) m.content = e.content; delete m.writing; return; }
  if ((e.text || e.thinking) && e.size <= m.content.length + (m.thinking || '').length) return;
  if (e.thinking) writePart(m, 'thinking', e.thinking, e.count, e.at);
  if (e.text) writePart(m, 'text', e.text, e.count, e.at);
  if (e.call) m.writing = (m.writing || '') + e.call;
}
export const listen = () => remai.onEvent(e => {
  if (own[e.type]) return own[e.type](e);
  if (e.type === 'step') set(s => ({ asking: withItem(s.asking, e.id, e.part.status === 'asking') }));
  if (e.type === 'delta' || e.type === 'step') keepPiece(e);
  panelEvent(e);
  const m = liveMessage(e.id);
  if ((e.type === 'delta' || e.type === 'step') && m) { addPiece(m, e); paint(); }
  if (e.type === 'done') {
    set(s => {
      const chat = s.chat && s.id === e.id ? { ...s.chat, messages: [...s.chat.messages.slice(0, -1), e.reply], ...(e.claude ? { claude: e.claude } : {}) } : s.chat;
      return { busy: withItem(s.busy, e.id, false), asking: withItem(s.asking, e.id, false), chat };
    });
    refreshList(); refreshModels(); loadDetails();
  }
});
