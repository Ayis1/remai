// The models on this PC, which one answers next, and how much it thinks.
import { remai } from './api';
import { loadUse, lookForClaude } from './claude';
import { notice } from './chats';
import { fmt, gb } from './format';
import { get, same, set, type State } from './store';
import type { Model } from './types';
import { projectName } from './work';

// At once for the next key, and once more when what was pressed is gone from the page.
export function focusInput() { const go = () => document.getElementById('input')?.focus(); go(); setTimeout(go); }

/* ---------- Who answers ---------- */
/** Claude can answer in a chat like a model of this PC. It is the user's own Claude Code, see lib/claude.js. */
export const CLAUDE = 'Claude';
export const asksClaude = (s = get()) => s.model === CLAUDE;
/** A conversation the user has in Claude Code can take the message instead: 'claude:' and its number. See lib/talks.js */
export const talkId = (s: Pick<State, 'model'> = get()) => (/^claude:/.test(s.model || '') ? s.model!.slice(7) : '');
export const talkOf = (id: string, s: Pick<State, 'projects'> = get()) => s.projects.flatMap(p => p.talks || []).find(t => t.id === id);
export const atProject = (s = get()) => s.projects.find(p => p.id === (s.chat ? s.chat.project : s.project));
/** The Claude project that works in the folder of this chat, when a message can reach it. */
export const leadOf = (s = get()) => atProject(s)?.talks?.find(t => t.lead);
export const modelName = (s = get()) => (talkId(s) ? talkOf(talkId(s), s)?.title || CLAUDE : s.model);
export const fromHugging = (name: string) => /^hf\.co\//.test(name);

const usual = (s: State) => s.own || s.models[0]?.name || null;
/** What was picked can be gone: a project that was removed, or a conversation that belongs to another project. */
export function settleChoice() {
  const s = get();
  if (!s.projects.length) return;
  if (talkId(s) && !atProject(s)?.talks?.some(t => t.id === talkId(s))) set({ model: usual(s) });
  if (s.project && s.project !== true && !projectName(s.project)) set({ project: '' });
}
/** Only the choice. The model is loaded by the next message to it. */
export const pick = (name: string) => {
  set({ model: name, modelsOpen: false, notice: null });
  remai.settings({ model: name });
};
export function pickTalk(id: string) {
  const s = get();
  set({ model: 'claude:' + id, modelsOpen: false, notice: null, ...(talkId(s) || asksClaude(s) ? {} : { own: s.model }) });
}
/** Back to the model from before. */
export const leaveTalk = () => { set(s => ({ model: usual(s) })); focusInput(); };
/** Claude is asked only when it is picked, and that is never kept as the usual model. */
export async function pickClaude() {
  const was = get().model;
  set({ model: CLAUDE, modelsOpen: false, notice: null }); focusInput();
  await lookForClaude(true);
  if (get().claude.state === 'ready' || !asksClaude()) return;
  set(s => ({ model: was === CLAUDE ? s.models[0]?.name || null : was }));
  openShop({ claude: true }); // what is missing stands there, with a button
}

/* ---------- How much it thinks ---------- */
// How much Claude thinks is its own matter, until the user picks a level.
export const CLOUD = { name: CLAUDE, thinking: true, levels: ['low', 'medium', 'high', 'xhigh', 'max'] } as Model;
export const thinker = (s = get()) => (asksClaude(s) ? CLOUD : s.models.find(m => m.name === s.model));
const LEVEL: Record<string, string> = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high', max: 'Maximum' };
export const levelName = (l: string) => LEVEL[l] || l;
export const nearest = (m: Model, want?: string) => (m.levels!.includes(want!) ? want : want === 'low' ? m.levels![0] : want === 'high' ? m.levels!.at(-1) : m.usual) as string;
/** A model that only knows on and off gets its levels from RemAI: after so many tokens it has to answer from its thoughts so far. */
export const MOST: Record<string, number> = { low: 1000, medium: 4000, high: 0 };
export const itself = (m?: Model) => !!m?.levels?.length;
/** What was picked for it here, else what its settings say, else what it does by itself. */
export function levelOf(m: Model | undefined, s = get()): string {
  const picked = s.levels[m?.name ?? ''];
  if (m === CLOUD) return picked || '';
  if (!m?.thinking) return '';
  if (!s.think) return m.always ? m.levels![0] : '';
  if (itself(m)) return nearest(m, picked || s.defaults.tuning?.[m.name]?.think);
  return picked in MOST ? picked : 'high';
}
export function setLevel(on: boolean, level?: string) {
  const m = thinker(), cloud = m === CLOUD;
  set(s => ({ menu: null, think: cloud ? s.think : on, levels: level || cloud ? { ...s.levels, [m!.name]: level || '' } : s.levels }));
  remai.settings({ think: get().think, levels: get().levels });
}
/** How the next reply is made, as the buttons under the message say. */
export function options() {
  const s = get(), m = thinker(s), level = levelOf(m, s);
  return {
    model: s.model, think: m === CLOUD ? level : s.think && (itself(m) ? level : true),
    ...(level && !itself(m) && MOST[level] ? { limit: MOST[level] } : {}), web: true, project: s.project, plan: s.plan
  };
}

/* ---------- The list ---------- */
export async function refreshModels() {
  let models: Model[] = [];
  try { models = await remai.models(); } catch { /* Ollama is not there */ }
  set(s => ({ models: same(s.models, models), ...(!asksClaude(s) && !talkId(s) && !models.some(m => m.name === s.model) ? { model: models[0]?.name || null } : {}) }));
}
export async function loadPace() {
  const { all, pace } = await remai.totals();
  set(s => ({ totals: same(s.totals, all), pace: same(s.pace, pace) }));
}
export const lookAtProbes = async () => { const probes = await remai.probes(); set(s => ({ probes: same(s.probes, probes) })); };
/** How much of a model goes on the graphics card, tried out by RemAI. See lib/fit.js. */
export const lookAtFits = async () => { const fits = await remai.fits(); set(s => ({ fits: same(s.fits, fits) })); loadPace(); };
export function openModels() {
  set({ modelsOpen: true, menu: null });
  lookForClaude(); loadPace(); refreshModels(); lookAtFits();
}
/** tuning: the model whose settings are shown at once. split: goes to how it sits on the card. adding: goes straight to the list of models to download. */
export function openShop(how: NonNullable<State['shop']> = {}) {
  set({ shop: how, modelsOpen: false });
  loadPace(); lookForClaude(); loadUse(); lookAtProbes(); lookAtFits();
  remai.settings({}).then(s => set({ tuned: s.tuning || {} }));
}
export async function download(name: string) {
  set({ pull: { name, total: 0, completed: 0 } });
  const problem = await remai.pull(name);
  set({ pull: { finished: true, message: problem || `${name} is ready.` } });
  await refreshModels();
}

/* ---------- What is said about a model ---------- */
/** Of its last answers, and only of those since it was fitted. See pace in lib/store.js */
export const speedOf = (name: string, pace: State['pace']) => (pace[name] ? ` · ${fmt.speed(pace[name])} tokens/s here` : '');
export type Room = [tone: 'good' | 'mid' | 'bad', words: string];
/** A model needs its own size plus some room for the chat. No model is refused for its size: what does not fit in memory is read from the disk, which is slow. */
export function roomFor(size: number, pc: State['pc']): Room {
  const card = pc?.vram || 0, ram = pc?.ram || 0, need = size * 1.1 + 1e9;
  if (need <= card) return ['good', 'Fits your graphics card'];
  if (need <= card + ram * 0.5) return ['mid', card ? 'Partly in normal memory, slower' : 'Runs in normal memory, slower'];
  return ['bad', 'Bigger than the memory of this PC, very slow'];
}
export const memoryOf = (model: string, s: Pick<State, 'tuned' | 'fits'>): number => s.tuned[model]?.context || s.fits?.usual || 16384;
export const sizeOf = (m: Model) => gb(m.size);

/* ---------- Connecting to Ollama ---------- */
export async function connect() {
  const before = get().notice, waiting = { text: 'Starting Ollama.' }, slow = setTimeout(() => set({ notice: waiting }), 700);
  const ollama = await remai.status();
  clearTimeout(slow);
  const now = get().notice; // something else may have been said meanwhile
  if (ollama === 'ready') { if (now === waiting || (now?.again && now === before)) notice(''); }
  else notice(ollama === 'missing' ? 'Ollama, the program that runs the models, is not installed. Get it from ollama.com.' : 'Ollama did not start. Open it from the Start menu.', connect);
  set({ ollama });
  await refreshModels();
  const first = !get().counted;
  set({ counted: true });
  return first;
}
/** The first steps stand on the start page while Ollama or a model is missing. */
export const beginning = (s = get()) => !!s.ollama && !s.skipBegin && (s.ollama !== 'ready' || (s.counted && !s.models.length));
// Somebody who installs Ollama does that outside of RemAI, so it looks again by itself.
let looking = false;
setInterval(async () => {
  if (get().ollama !== 'missing' || document.hidden || looking) return;
  looking = true;
  try { if (await remai.status() !== 'missing') await connect(); } finally { looking = false; }
}, 3000);
