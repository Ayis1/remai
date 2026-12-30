// Projects, their jobs, and the queue.
import { remai } from './api';
import { leaveOpening, keepDraft, refreshList, show } from './chats';
import { clearError, fmt, plural, when } from './format';
import { loadUse, lookForClaude } from './claude';
import { settleChoice } from './models';
import { get, same, set } from './store';
import { stageFor } from './stage';
import type { Changed, Job, Project, Row } from './types';

export const projectName = (id: unknown) => get().projects.find(p => p.id === id)?.name;
export const active = (j: Job) => j.state === 'running' || j.state === 'waiting';
export const KIND: Record<string, string> = { general: 'Everyday', code: 'Coding', audit: 'Auditing' };
export const STATEWORD: Record<string, string> = { waiting: 'Waiting for its turn', running: 'Working', done: 'Done', failed: 'Did not work', stopped: 'Stopped by you', lost: 'Broke off' };
export const workOf = (j: Job) => (j.tools === 'search' ? 'Searching' : j.tools === 'web' ? 'Web research' : KIND[j.kind ?? '']);
export const asksUser = (j: Job) => !!j.doing && !!j.question && !j.question.answer;
export const chatsOf = (list: Row[], project: string) => list.filter(c => !c.job && c.project === project);
export function threadsOf(jobs: Row[]) {
  const map = new Map<string, Row[]>();
  for (const c of jobs) map.set(c.job!.thread, [...map.get(c.job!.thread) || [], c]);
  return [...map].map(([name, its]) => ({ name, jobs: its }));
}

export async function loadProjects() { const projects = await remai.projects(); set(s => ({ projects: same(s.projects, projects) })); settleChoice(); }
export async function loadQueue() {
  const [q, times] = await Promise.all([remai.queue().catch(() => ({})), remai.times().catch(() => [])]);
  set(s => ({ paused: q.paused ?? s.paused, order: same(s.order, q.order ?? s.order), times: same(s.times, times) }));
}

/** place: 'work', 'queue' or a project. With a thread, only the work of that thread. */
export async function go(place: string, thread?: string | null) {
  leaveOpening(); keepDraft();
  show(null, { id: null, place, thread: thread || null, note: '', page: 0, problem: '', noClaude: '', hand: null, menu: null, settings: null, giving: null, adding: false, queueSettings: false }, 'top');
  stageFor(null); loadProjects();
  if (projectName(place)) { const hand = await remai.handover(place); if (get().place === place) set({ hand }); }
}
export async function removeProject(p: Project) {
  set({ menu: null });
  await remai.removeProject(p.id);
  if (get().place === p.id) go('work'); else { set({ settings: null }); await loadProjects(); refreshList(); }
}
export function openSettings(p: Project) { lookForClaude(); loadAdvice(p.id); set({ settings: p.id, noClaude: '' }); }
export async function loadAdvice(id: string) { const a = await remai.advice(id).catch(() => null); set(s => ({ advice: { ...s.advice, [id]: a } })); }
/** The user's own Claude does the work that is started here, up to a part of their limits. Off until they switch it on. */
export async function setClaude(p: Project, how: object) {
  set({ noClaude: '' });
  try { await remai.setClaude(p.id, how); await loadUse(); } catch (e) { set({ noClaude: clearError(e) }); lookForClaude(true); }
  await loadProjects();
}
export async function connectClaude(p: Project) {
  set({ problem: '' });
  try { await remai.linkProject(p.id); set({ note: 'Connected. Start a session of Claude Code that is already open in this folder again once.' }); } catch (e) { set({ problem: clearError(e) }); }
  await loadProjects();
}
/** The project in Claude Desktop that works in the same folder. One chat leads it, and gets what the user writes to Claude here. */
export const passes = (p?: Project) => !!p?.leads && p.hears && !p.talk;

/* ---------- Where a chat stands with Claude Code ---------- */
export type Standing = [words: string, tone: 'good' | 'own' | 'soon', about: string];
/** Only what really happened, see lib/feed.js. */
export function standing(c: Row | null | undefined, projects: Project[]): Standing | null {
  if (!c?.shared || c.job) return null;
  const p = projects.find(p => p.id === c.project), s = c.claude || {}, at = s.at ? when(s.at) : '';
  if (s.state === 'answered') return ['Claude answered', 'good', `Claude answered here, ${at}.`];
  if (p && !p.linked) return ['Claude is not connected', 'soon', 'Claude Code does not hear of this chat. Connect it on the page of the project, or choose Claude next to the send button to ask it now.'];
  if (s.to && s.state === 'waiting') {
    const t = projects.flatMap(p => p.talks || []).find(t => t.id === s.to);
    if (t?.lead || /^lead-/.test(s.to)) return ['Waiting for Claude', 'soon', t?.open ? `A thread of your Claude project ${t.title} passes it on ${t.busy ? 'when it is done with what it does now' : 'in a moment'}.` : 'Your Claude project gets it as soon as one of its threads is open on this PC.'];
    return ['Waiting for Claude', 'soon', `“${t?.title || 'The conversation'}” gets it ${!t?.open ? 'when you open it in Claude again' : t.busy ? 'when it is done with what it does now' : 'in a moment'}.`];
  }
  const silent = s.asked ? ', and has not answered yet' : '';
  if (s.state === 'read') return ['Claude read it', 'own', `Claude read this chat, ${at}${silent}.`];
  if (s.state === 'told') return [s.asked ? 'Claude got your message' : 'Claude was told', 'own', `A session of Claude Code got this, ${at}${silent}.`];
  if (s.asked) return ['Waiting for Claude', 'soon', p?.hears ? 'No session of Claude Code took it yet. One that is open in this project wakes up by itself. Otherwise the next one you start gets it first.' : 'Claude Code hears of it when it next starts in this project.'];
  return ['Shared with Claude', 'own', 'Claude Code can read this chat. Write its name in a message when you want an answer from it.'];
}
/** Who hears a message that names Claude, said before it is sent. */
export function heardBy(p?: Project) {
  if (passes(p)) return `Claude gets it too, and passes it on to the main chat of ${p!.leads.name}. To have Claude answer here now, choose it next to the send button.`;
  return p?.linked ? `Claude Code gets it too${p.hears ? '' : ' when it next starts in this project'}. To have Claude answer here now, choose it next to the send button.` : 'To ask Claude, choose it next to the send button.';
}

/* ---------- Work at set times ---------- */
export const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WEEK = [1, 2, 3, 4, 5, 6, 0];
export const TIMED: Record<string, string> = { goal: 'Change something', ask: 'Answer a question', review: 'Review what is new', claude: 'Get work from Claude' };
/** More than once a day, in minutes. See lib/times.js. */
export const OFTEN: [number, string][] = [[0, 'Once a day'], [480, 'Every 8 hours'], [240, 'Every 4 hours'], [120, 'Every 2 hours'], [60, 'Every hour'], [30, 'Every 30 minutes']];
const daysOf = (d: number[]) => (d.length === 7 ? 'Every day' : d.length === 5 && WEEK.slice(0, 5).every(x => d.includes(x)) ? 'Monday to Friday' : WEEK.filter(x => d.includes(x)).map(x => DAYNAMES[x]).join(', '));
export const timesOf = (t: { every?: number; days: number[]; at?: string }) => (t.every
  ? `${daysOf(t.days)}, ${OFTEN.find(([n]) => n === +t.every!)![1].toLowerCase()} from ${t.at || '…'} to midnight` : `${daysOf(t.days)} at ${t.at || '…'}`);

/* ---------- Lines put in and taken out ---------- */
const lineCount = (t?: string) => (t ? t.split('\n').length : 0);
export function plusMinus(files: Pick<Changed, 'blocks'>[]): [plus: string, minus: string] {
  const blocks = files.flatMap(f => f.blocks), sum = (k: 'now' | 'old') => blocks.reduce((n, b) => n + lineCount(b[k]), 0);
  return [`+${fmt.n(sum('now'))}`, `−${fmt.n(sum('old'))}`];
}
export const filesChanged = (files: Changed[]) => `${plural(files.length, 'file')} ${plusMinus(files).join(' ')}`;
