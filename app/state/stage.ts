// The split screen next to the chat. It shows small apps a model wrote, code from an answer, and pages on this
// PC, such as the one npm run dev serves. See lib/apps.js for what an app may do.
import { remai } from './api';
import { notice } from './chats';
import { clearError } from './format';
import { panelOpen, showPanel } from './panel';
import { get, set, type State } from './store';
import type { Page } from './types';
import { projectName } from './work';

export const changeStage = (more: Partial<State['stage']>) => set(s => ({ stage: { ...s.stage, ...more } }));

let of: string | null = null; // the chat it belongs to
const pages = new Map<string | null, Page | null>();

export function openStage(page: Page | null = get().stage.page) {
  if (!page) return;
  of = get().id;
  changeStage({ open: true, ...(page === get().stage.page ? {} : { page, problems: [], note: '' }) });
  if (panelOpen()) showPanel(false);
}
export const closeStage = () => changeStage({ open: false });
/** Each chat has its own. Going to another one closes it, and coming back opens it again. */
export function stageFor(id: string | null) {
  if (id && id === of) return;
  const { open, page } = get().stage;
  pages.set(of, open ? page : null); of = id;
  const own = id ? pages.get(id) : null;
  if (own) openStage(own); else changeStage({ open: false, page: null });
}
/** A new chat gets its number with the first message, and what is shown stays with it. */
export const stageStays = (id: string) => { of = id; };

/** What this chat can show: what stood here before, the newest app or runnable code in it, or the running page of its project. */
function offer(s = get()): (() => void) | null {
  if (s.stage.page) return () => openStage(s.stage.page);
  const last = [...document.querySelectorAll<HTMLElement>('#thread [data-run]')].at(-1);
  if (last) return () => last.click();
  const server = pageRunning(s);
  return server ? () => openStage({ url: server.url, name: projectName(server.project) || 'Page', project: server.project }) : null;
}
export const pageRunning = (s: State) => s.servers.find(v => v.url && !v.over && v.project === (s.chat?.project || s.project));
export const toggleStage = () => (get().stage.open ? closeStage() : offer()?.());

export function stageEvent(e: any) {
  if (e.type === 'servers') return set({ servers: e.list });
  if (e.chat && e.chat !== get().id) { if (e.page.app) remai.appSaid(e.page.app, null); return; } // the user looks at something else
  changeStage({ turn: get().stage.turn + 1, page: e.page, problems: [], note: '' }); openStage();
}
export async function runCode(lang: string, text: string) {
  try { openStage({ app: await remai.runCode(lang, text), name: 'Code from the answer', loose: true }); } catch (e) { notice(clearError(e)); }
}
export const canRun = (lang: string, text: string) => /^(html?|svg|js|javascript|mjs)$/i.test(lang || '') || /^\s*(<!doctype html|<html|<svg)[\s>]/i.test(text);
export const addressOf = (p: Page) => (p.app ? `remai-app://${p.app}/` : p.url || '');
