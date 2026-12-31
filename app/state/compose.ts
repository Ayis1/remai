// What stands around the message box: files and pictures for the model, saved prompts, and the way back.
import { remai } from './api';
import { notice, show } from './chats';
import { clearError, fileName } from './format';
import { focusInput } from './models';
import { get, set } from './store';
import type { Held, Message } from './types';

/* ---------- Files and pictures ---------- */
const NONE: Held[] = [];
export const heldOf = (id: string | null, held = get().held) => held[id ?? ''] || NONE;
export const attached = () => heldOf(get().id);
export const setHeld = (id: string | null, list: Held[]) => set(s => ({ held: { ...s.held, [id ?? '']: list } }));

export async function attach(files: File[]) {
  const id = get().id, wrong: string[] = [];
  notice('');
  for (const f of files) {
    const mark: Held = { name: f.name || 'Picture', reading: true };
    setHeld(id, [...heldOf(id), mark]);
    const swap = (to: Held[]) => setHeld(id, heldOf(id).flatMap(x => (x === mark ? to : [x])));
    try {
      if (heldOf(id).filter(x => x.data).length >= 6 && /^image\//.test(f.type)) throw new Error('A message can have 6 pictures.');
      if (f.size > 40e6) throw new Error(`${mark.name} is too big.`);
      swap([await remai.attach(mark.name, new Uint8Array(await f.arrayBuffer()))]);
    } catch (e: any) {
      swap([]);
      wrong.push(e.name === 'NotFoundError' || e.name === 'NotReadableError' ? `${mark.name} is a folder or cannot be opened.` : clearError(e));
    }
  }
  if (wrong.length) notice([...new Set(wrong)].join(' '));
}

/* ---------- The user's own shortcuts: /name puts a saved prompt in ---------- */
const STARTERS = [
  { name: 'explain', text: 'Explain this in plain words, for somebody who knows programming but not this code. Start with what it is for, then how it works, then what is easy to get wrong.\n\n{details}' },
  { name: 'review', text: 'Look for real faults in this: wrong results, crashes, forgotten cases. For each one say where it is, when it goes wrong, and how to fix it. Leave out matters of taste. When you find nothing, say so.\n\n{details}' },
  { name: 'shorter', text: 'Write this shorter and plainer, without losing a fact. Keep my way of writing.\n\n{details}' }
];
export const promptsOf = (own: null | { name: string; text: string }[]) => own || STARTERS;
/** The message as the model gets it. Details go where {details} stands, or behind the text. */
/** The skills that are switched on. Each one is a shortcut too: /name gives the model its instructions with the message. */
export const skillsOn = (extras: any): { name: string; description: string }[] => (extras?.skills || []).filter((s: any) => s.on);
export async function filled(text: string) {
  const m = /^\/(\S+)\s*([^]*)$/.exec(text.trim()), p = m && promptsOf(get().prompts).find(p => p.name === m[1].toLowerCase());
  const skill = m && !p && skillsOn(get().extras).find(s => s.name.toLowerCase() === m[1].toLowerCase());
  if (m && skill) return `Follow these instructions. They are the skill "${skill.name}".\n\n${await remai.readSkill(skill.name)}\n\nWhat to use them on: ${m[2].trim() || 'what we are working on in this chat.'}`;
  if (!p) return text;
  return (p.text.includes('{details}') ? p.text.split('{details}').join(m[2]) : `${p.text}\n\n${m[2]}`).trim();
}

/* ---------- Going back ---------- */
export const changedIn = (messages: Message[]) => [...new Set(messages.flatMap(m => m.parts || []).filter(p => p.changes && !p.undone).flatMap(p => p.changes!.filter(f => !f.undone).map(f => f.path)))];
export function stayed(list?: string[]) {
  if (!list?.length) return;
  const many = list.length > 1;
  notice(`${list.map(fileName).join(', ')} ${many ? 'were' : 'was'} changed by somebody else since, so ${many ? 'they stay as they are' : 'it stays as it is'}.`);
}
export async function goBack(index: number, m: Message, files: boolean) {
  const id = get().id;
  const c = await remai.back({ id, index, files });
  if (!c || get().id !== id) return;
  notice('');
  if (!get().text.trim()) set({ text: m.content });
  const texts = (m.files || []).filter((f: any) => f.text).map((f: any) => ({ name: f.label || f.path, text: f.text, path: f.path, label: f.label }));
  const pictures = await Promise.all((m.pictures || []).map(async (x: any) => ({ name: x.name, data: (await remai.picture(x.file) || '').replace(/^data:[^,]*,/, '') })));
  const put = [...texts, ...pictures].filter(x => x.text || x.data);
  if (put.length && !attached().length) setHeld(id, put);
  show(c); stayed(c.left.stay); focusInput();
}
export async function goForward() {
  const c = await remai.forward({ id: get().id });
  if (!c) return;
  notice(''); show(c); stayed(c.stay);
}
