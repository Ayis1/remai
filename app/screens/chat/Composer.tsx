// The message box with everything around it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Alive, Button, Icon, IconButton, MenuItem } from '../../components';
import { remai } from '../../state/api';
import { fromClaude, send } from '../../state/chats';
import { attach, heldOf, promptsOf, setHeld, skillsOn } from '../../state/compose';
import { clock, fmt } from '../../state/format';
import { asksClaude, atProject, beginning, focusInput, leadOf, leaveTalk, levelName, levelOf, modelName, openModels, settleChoice, talkId, talkOf, thinker } from '../../state/models';
import { get, liveMessage, set, useApp, usePick, type State } from '../../state/store';
import type { About } from '../../state/types';
import { heardBy, loadProjects, projectName } from '../../state/work';
import { openMenu } from '../frame/Menu';
import { Begin } from '../windows/Begin';
import { ModelsMenu } from './ModelsMenu';

export async function submit() {
  const { id, busy, text, model } = get();
  if (id && busy.has(id)) return remai.stop(id);
  if (!text.trim()) return;
  if (!model) return openModels();
  if (heldOf(id).some(x => x.reading)) return;
  set({ text: '' });
  await send(text);
}

/* ---------- What goes with the message ---------- */
function Held() {
  const { id, held, model, models } = usePick('id', 'held', 'model', 'models'), list = heldOf(id, held);
  const blind = list.some(x => x.data) && model && (asksClaude() || models.find(m => m.name === model)?.sees === false);
  return (
    <div id="held" hidden={!list.length}>
      {list.map((x, i) => (
        <span key={i} className={x.data ? 'one picture' : 'one'} title={x.name}>
          {x.reading ? <Alive /> : x.data && <img alt={x.name} src={'data:image/jpeg;base64,' + x.data} />}
          <b>{x.name}</b>{x.text && <small>about {fmt.n(Math.round(x.text.length / 3.2))} tokens</small>}
          <IconButton act="close" label={`Take out ${x.name}`} onClick={() => { setHeld(id, list.filter(y => y !== x)); focusInput(); }} />
        </span>
      ))}
      {blind && <small className="bad">{model} cannot see pictures here. Pick a model that can.</small>}
    </div>
  );
}
/** Files can be dropped anywhere on the window. */
function useDrop() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let deep = 0;
    const has = (e: DragEvent) => e.dataTransfer?.types.includes('Files'), able = () => !document.getElementById('dock')!.hidden && !document.querySelector('dialog[open]');
    const off = () => { deep = 0; setOver(false); };
    const on: [string, (e: any) => void][] = [
      ['dragenter', e => { if (has(e)) { deep++; if (able()) setOver(true); } }],
      ['dragleave', e => { if (has(e) && --deep <= 0) off(); }],
      ['dragover', e => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = able() ? 'copy' : 'none'; } }],
      ['drop', e => { if (!has(e)) return; e.preventDefault(); off(); if (able()) { attach([...e.dataTransfer.files]); focusInput(); } }]
    ];
    for (const [what, fn] of on) addEventListener(what, fn);
    return () => { for (const [what, fn] of on) removeEventListener(what, fn); };
  }, []);
  return over;
}

/* ---------- Shortcuts that open with a slash ---------- */
interface Suggestion { name: string; about: string; take: () => void }
function useShortcuts() {
  const { text, prompts, extras } = usePick('text', 'prompts', 'extras'), [at, setAt] = useState(0), [shut, setShut] = useState(true);
  const m = /^\/(\S*)$/.exec(text), list = m ? promptsOf(prompts).filter(p => p.name.startsWith(m[1].toLowerCase())) : [];
  const skills = m ? skillsOn(extras).filter(s => s.name.toLowerCase().startsWith(m[1].toLowerCase()) && !promptsOf(prompts).some(p => p.name === s.name.toLowerCase())) : [];
  const open = !shut && !!m && (list.length + skills.length > 0 || !m[1]);
  const rows: Suggestion[] = [
    ...list.map(p => ({ name: '/' + p.name, about: p.text.replace(/\s+/g, ' ').replace('{details}', '…'), take: () => { set({ text: `/${p.name} ` }); setShut(true); focusInput(); } })),
    ...skills.map(s => ({ name: '/' + s.name, about: `Skill: ${s.description || ''}`.replace(/\s+/g, ' '), take: () => { set({ text: `/${s.name} ` }); setShut(true); focusInput(); } })),
    { name: 'Change your shortcuts', about: 'Add, change or remove one', take: () => { set({ text: '', promptsOpen: true }); setShut(true); } }
  ];
  useEffect(() => { setAt(0); }, [text]);
  const key = (e: KeyboardEvent) => {
    if (!open) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') rows[at].take();
    else if (e.key === 'Escape') setShut(true);
    else return false;
    e.preventDefault(); e.stopPropagation();
    return true;
  };
  return { open, rows, at, key, setShut };
}
function Slash({ open, rows, at }: { open: boolean; rows: Suggestion[]; at: number }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }); }, [at, open]);
  return (
    <div id="slash" className="menu" hidden={!open} ref={box}>
      {open && rows.map((r, i) => [
        i === rows.length - 1 && <hr key="line" />,
        <button key={r.name} className={i === at ? 'at' : undefined} onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); r.take(); }}><span><b>{r.name}</b><small className="cut">{r.about}</small></span></button>
      ])}
    </div>
  );
}

/* ---------- The buttons below it ---------- */
// The project is always in sight. A plan stands next to it only when one was asked for.
const choose = (id: About) => { set({ project: id, menu: null }); settleChoice(); focusInput(); };
function projectItems() {
  const { project, projects, extras } = get(), loose = extras?.folders.some((f: string) => !projects.some(p => p.folder.toLowerCase() === f.toLowerCase()));
  const one = (words: string, id: About, under?: string): ReactNode => <MenuItem key={String(id)} under={under} on={project === id} onClick={() => choose(id)}>{words}</MenuItem>;
  return <>{one('No project', '')}{projects.map(p => one(p.name, p.id))}{loose && one('All shared folders', true, 'Every project and folder you shared')}<hr /><MenuItem pic="plus" onClick={() => set({ menu: null, adding: true })}>Add a project</MenuItem></>;
}
function AddButton({ onFiles }: { onFiles: () => void }) {
  const { menu } = usePick('menu');
  const open = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const { plan } = get();
    openMenu(e.currentTarget, 'add', <>
      <MenuItem pic="save" under="Or drop or paste them here" onClick={() => { set({ menu: null }); onFiles(); }}>Add files or pictures</MenuItem>
      <MenuItem pic="list" on={plan} under="It changes nothing until you say so" onClick={() => { set({ plan: !plan, menu: null }); focusInput(); }}>Make a plan first</MenuItem>
    </>);
  };
  return <button id="more-of" className="icon" title="Files, plan" aria-label="Files, plan" aria-haspopup="true" aria-expanded={menu?.owner === 'add'} onClick={open}><Icon name="plus" /></button>;
}
function Chosen() {
  const { project, menu, projects, plan } = usePick('project', 'menu', 'projects', 'plan'), at = projects.find(p => p.id === project)?.name;
  return <>
    {
      <button id="project" className={project ? 'chip picked' : 'chip'} aria-haspopup="true" aria-expanded={menu?.owner === 'project'} title="The project this chat is about. The model can work in its folder, and the chat is kept under it."
        onClick={e => { e.stopPropagation(); openMenu(e.currentTarget, 'project', projectItems()); }}>
        <Icon name="folder" /><span id="project-name">{at || (project ? 'All shared folders' : 'Choose a project')}</span><Icon name="down" />
      </button>
    }
    {plan && <button id="plan" className="chosen" title="It makes a plan first, and changes nothing until you say so. Press to switch it off." onClick={() => { set({ plan: false }); focusInput(); }}><Icon name="list" /><span>Plan</span><Icon name="close" /></button>}
  </>;
}
/** On the way to a conversation in Claude no model answers, so its name stands where the model does. */
function TalkButton() {
  usePick('model', 'projects', 'own');
  return <button id="writes-to" className="chosen" title="Your message goes to this conversation in Claude. Press to write to a model again." onClick={leaveTalk}><Icon name="chat" /><span className="cut">{modelName()}</span><Icon name="close" /></button>;
}
function ModelButton() {
  const s = usePick('model', 'models', 'modelsOpen', 'projects', 'think', 'levels', 'defaults'), m = thinker(), level = m?.thinking ? levelOf(m) : '', state = s.models.find(m => m.name === s.model)?.loaded ? 'on' : '';
  const words = { on: 'In memory, ready', '': 'Loads with your next message' }[state];
  return (
    <button id="model" className="chip" aria-haspopup="true" aria-expanded={s.modelsOpen} title="The model, and how much it thinks"
      onClick={e => { e.stopPropagation(); if (s.modelsOpen) set({ modelsOpen: false }); else { openModels(); loadProjects(); } }}>
      <i id="ready" className={state} hidden={asksClaude()} title={words} /><span id="model-name">{modelName() || 'Choose a model'}</span>{level && <span id="think-level">{levelName(level)}</span>}<Icon name="down" />
    </button>
  );
}

/* ---------- Where the message goes ---------- */
function footOf(s: State) {
  const at = projectName(s.project), p = atProject(s);
  if (talkId(s)) {
    const t = talkOf(talkId(s), s);
    if (t?.lead) return `This goes to the main chat of your Claude project ${t.title}${!t.open ? ', as soon as one of its threads is open on this PC' : t.busy ? '. A thread passes it on when it is done with what it does now' : '. A thread that is open on this PC passes it on'}. The answer comes back here.`;
    return `This goes to “${modelName(s)}” in Claude${!t?.open ? ', which reads it when you open it again' : t.busy ? ', which reads it when it is done with what it does now' : ', which reads it at once'}. Its answer comes back here.`;
  }
  if (asksClaude(s)) return `Claude answers here, on your Claude plan${leadOf(s) ? `, and not in your Claude project ${leadOf(s)!.title}` : ''}. ${at ? `It can look into ${at}, and what it reads leaves this PC.` : 'This chat goes to Claude and leaves this PC.'}`;
  const tools = s.models.find(m => m.name === s.model)?.tools, online = tools && !s.defaults.noWeb, still = liveMessage()?.model; // a reply stays with the model it was sent to
  // One thing at a time: what matters most now.
  return [
    still && still !== s.model && `${still} finishes this reply. ${s.model} takes your next message.`,
    s.model && /\bclaude\b/i.test(s.text) ? `This goes to ${s.model}. ${heardBy(p)}` : p?.linked && 'Name Claude in a message, and Claude Code gets it.',
    at && !tools && `${s.model} cannot use tools, so it cannot look into ${at}.`,
    online && (s.extras?.search.until ? `Web search is out until ${clock(s.extras.search.until)}. The model answers from what it knows.` : 'Runs on this PC, and searches the web when a question needs it.'),
    tools && s.extras?.connectors.some((c: any) => c.on) && 'Connectors can send what they need to their own service.'
  ].find(Boolean) || 'Runs on this PC. Nothing you type leaves it.';
}
function Notice() {
  const n = useApp(s => s.notice);
  return <div id="notice" hidden={!n}>{n?.text}{n?.again && <Button onClick={n.again}>Try again</Button>}</div>;
}

export function Composer() {
  const { id, chat, place, text, busy, modelsOpen } = usePick('id', 'chat', 'place', 'text', 'busy', 'modelsOpen');
  const to = useApp(s => talkId(s)), first = useApp(s => beginning(s) && !s.id), foot = useApp(footOf), reading = useApp(s => heldOf(s.id, s.held).some(x => x.reading)), some = useApp(s => heldOf(s.id, s.held).length > 0);
  const input = useRef<HTMLTextAreaElement>(null), files = useRef<HTMLInputElement>(null), slash = useShortcuts(), over = useDrop();
  const hidden = chat ? fromClaude() : !!place, works = !!id && busy.has(id);
  // As high as its text. Hidden, it has no height to take over.
  useLayoutEffect(() => { const i = input.current!; i.style.height = 'auto'; if (i.scrollHeight) i.style.height = i.scrollHeight + 'px'; }, [text, hidden, first]);
  return (
    <div id="dock" hidden={hidden} className={first ? 'beginning' : undefined}>
      <div id="begin" hidden={!first}>{first && !hidden && <Begin />}</div>
      <h2 id="hello">What's on your mind?</h2>
      <Notice />
      <div id="composer" className={over ? 'drop' : undefined}>
        <Held />
        <textarea id="input" ref={input} rows={1} aria-label="Message" value={text} placeholder={to ? 'Write to this conversation in Claude' : some ? 'What should the model do with it?' : 'Write a message, or / for a shortcut'}
          onChange={e => { set({ text: e.target.value }); slash.setShut(false); }} onBlur={() => slash.setShut(true)}
          onKeyDown={e => {
            if (slash.key(e)) return;
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!works) submit(); }
          }}
          onPaste={e => {
            const list = [...e.clipboardData.files];
            if (!list.length || e.clipboardData.getData('text/plain')) return;
            e.preventDefault();
            attach(list.map(f => (/^image\.png$/.test(f.name) ? new File([f], `Pasted ${clock(Date.now()).replace(/:/g, '.')}.png`, { type: f.type }) : f)));
          }} />
        <div className="tools">
          <AddButton onFiles={() => files.current!.click()} />
          <input id="files" ref={files} type="file" multiple hidden onChange={async e => { const box = e.currentTarget; await attach([...box.files!]); box.value = ''; focusInput(); }} />
          <Chosen />
          <span className="grow" />
          {to ? <TalkButton /> : <ModelButton />}
          <button id="send" className={`btn primary${works ? ' stop' : ''}`} aria-label={works ? 'Stop' : 'Send'} disabled={!works && (!text.trim() || reading)} onClick={submit}>
            <Icon name="send" /><svg className="i halt" viewBox="0 0 24 24"><rect className="fill" x="6.500" y="6.500" width="11" height="11" rx="2.500" /></svg>
          </button>
        </div>
        {modelsOpen ? <ModelsMenu /> : <div id="models" className="menu" hidden />}
        <Slash open={slash.open} rows={slash.rows} at={slash.at} />
      </div>
      <p id="foot">{foot}</p>
    </div>
  );
}
