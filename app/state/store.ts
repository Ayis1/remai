// Everything the interface knows, in one store. The files next to this one change it, and the screens draw it.
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { ReactNode } from 'react';
import type { About, Chat, Held, Model, Page, Project, Row, Time, Trace } from './types';

const START = {
  /* ---------- What is on screen ---------- */
  id: null as string | null,            // the chat, null for a new one
  chat: null as Chat | null,
  place: 'work' as string | null,       // the page when there is no chat: 'work', 'queue' or a project
  thread: null as string | null,        // the thread of that project, when only its work is shown
  shown: { n: 0, at: 'bottom' as 'bottom' | 'top' | 'stay' }, // counts up when a chat is shown anew, and where in it
  down: false,                          // the reader moved up, so there is a way back to the end
  side: true,
  away: false,                          // in another program, where nothing moves for its own sake
  menu: null as null | { owner: string; at: DOMRect; items: ReactNode },
  modelsOpen: false,
  search: '',
  renaming: null as string | null,
  peek: {} as Record<string, boolean>,  // projects folded or unfolded by hand, until the next one is entered
  within: '' as About | undefined,

  /* ---------- Chats ---------- */
  list: [] as Row[],
  loaded: false,
  busy: new Set<string>(),              // chats that are answering
  asking: new Set<string>(),            // chats waiting for a yes or no
  text: '',                             // the message being written
  held: {} as Record<string, Held[]>,   // files and pictures for the next message, chat by chat
  notice: null as null | { text: string; again?: () => void },
  openThought: false,
  openCode: false,

  /* ---------- How the next reply is made ---------- */
  model: null as string | null,
  own: null as string | null,           // the model before a conversation of Claude was picked
  think: true,
  levels: {} as Record<string, string>,
  project: '' as About,
  plan: false,
  prompts: null as null | { name: string; text: string }[], // the user's shortcuts, null for the ones it starts with
  defaults: {} as Record<string, any>,  // the settings, such as the model for each kind of work

  /* ---------- Models ---------- */
  models: [] as Model[],
  pull: null as any,
  pace: {} as Record<string, number>,
  totals: {} as Record<string, any>,
  fits: null as any,
  probes: { done: {}, now: [] } as { done: Record<string, any>; now: string[] },
  tuned: {} as Record<string, any>,
  pc: null as null | { vram: number; ram: number },
  ollama: '' as '' | 'ready' | 'missing' | 'failed',
  counted: false,                       // the models were counted once
  skipBegin: false,
  shop: null as null | { tuning?: string | null; adding?: boolean; split?: boolean; claude?: boolean },

  /* ---------- Projects and work ---------- */
  projects: [] as Project[],
  paused: false,
  order: [] as string[],
  times: [] as Time[],
  problem: '',
  note: '',
  hand: null as any,
  page: 0,
  folded: new Set<string>(),
  stopping: null as string | null,
  settings: null as string | null,      // the project whose settings are open
  noClaude: '',
  advice: {} as Record<string, any>,
  lessons: {} as Record<string, any[]>,
  giving: null as null | { project?: string; time?: Time },
  gave: {} as Record<string, any>,      // what was filled in so far, project by project
  adding: false,
  queueSettings: false,
  update: null as null | { sha: string; state: string; news: string[]; from?: string; to?: string; doing?: string; problem?: string }, // a newer version of RemAI
  updateOpen: false,
  promptsOpen: false,

  /* ---------- The user's own Claude ---------- */
  // state: '' while nobody knows, 'missing', 'out' (not signed in), 'key' (billed by use) or 'ready'
  claude: { state: '', plan: '', use: null as any, opened: '', problem: '', asking: false, triedAt: 0 },

  /* ---------- Connectors and skills ---------- */
  extras: null as any,
  extrasOpen: false,

  /* ---------- The panel ---------- */
  views: {} as Record<string, { open?: boolean; tab?: string }>, // each chat, job and thread has its own
  replyId: null as string | null,
  trace: null as Trace | null,
  traceTick: 0,                         // the trace grows in place, and this says so
  machine: null as any,
  details: null as any,
  detailsOf: null as string | null,
  net: { id: null as string | null, replies: [] as { reply: string; list: any[] }[] },

  /* ---------- The split screen ---------- */
  stage: { page: null as Page | null, open: false, turn: 0, problems: [] as string[], note: '', wide: 0 },
  servers: [] as any[]
};
export type State = typeof START;

export const useApp = create<State>()(() => START);
export const get = useApp.getState;
export const set = useApp.setState;

/** Some of the state by name. The screen is drawn again only when one of these changed. */
export function usePick<K extends keyof State>(...keys: K[]): Pick<State, K> {
  return useApp(useShallow(s => Object.fromEntries(keys.map(k => [k, s[k]])) as Pick<State, K>));
}
export const withItem = <T>(all: Set<T>, item: T, on: boolean) => {
  if (all.has(item) === on) return all;
  const next = new Set(all); if (on) next.add(item); else next.delete(item);
  return next;
};
/** What was there before when nothing in it changed, so that nothing is drawn for no reason. */
export const same = <T>(was: T, now: T): T => (JSON.stringify(was) === JSON.stringify(now) ? was : now);

/** The reply that is being written grows in place, many times a second. Only what shows it listens to this. */
export const useLive = create(() => ({ tick: 0 }));
let queued = false;
export function paint() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; useLive.setState(s => ({ tick: s.tick + 1 })); });
}
setInterval(() => { if (!document.hidden && liveMessage()) paint(); }, 500); // the running time goes on
export function liveMessage(id = get().id) {
  const { chat, busy } = get(), last = chat?.messages.at(-1);
  return chat && id && chat.id === id && busy.has(id) && last?.role === 'assistant' ? last : null;
}
