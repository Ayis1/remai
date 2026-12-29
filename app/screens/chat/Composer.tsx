// The message box with everything around it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Alive, Button, Icon, IconButton, MenuItem } from '../../components';
import { remai } from '../../state/api';
import { fromClaude, send } from '../../state/chats';
import { attach, heldOf, promptsOf, setHeld } from '../../state/compose';
import { clock, fmt } from '../../state/format';
import { asksClaude, atProject, beginning, CLOUD, focusInput, itself, levelName, levelOf, modelName, MOST, openModels, setLevel, settleChoice, talkId, talkOf, thinker } from '../../state/models';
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
  const { text, prompts } = usePick('text', 'prompts'), [at, setAt] = useState(0), [shut, setShut] = useState(true);
  const m = /^\/(\S*)$/.exec(text), list = m ? promptsOf(prompts).filter(p => p.name.startsWith(m[1].toLowerCase())) : [], open = !shut && !!m && (list.length > 0 || !m[1]);
  const rows: Suggestion[] = [
    ...list.map(p => ({ name: '/' + p.name, about: p.text.replace(/\s+/g, ' ').replace('{details}', '…'), take: () => { set({ text: `/${p.name} ` }); setShut(true); focusInput(); } })),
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
function ProjectButton() {
  const { project, menu, projects } = usePick('project', 'menu', 'projects'), at = projects.find(p => p.id === project)?.name;
  const choose = (id: About) => { set({ project: id, menu: null }); settleChoice(); focusInput(); };
  const items = () => {
    const loose = get().extras?.folders.some((f: string) => !projects.some(p => p.folder.toLowerCase() === f.toLowerCase()));
    const one = (words: string, id: About, under?: string): ReactNode => <MenuItem key={String(id)} under={under} on={project === id} onClick={() => choose(id)}>{words}</MenuItem>;
    return <>{one('No project', '')}{projects.map(p => one(p.name, p.id))}{loose && one('All shared folders', true, 'Every project and folder you shared')}<hr /><MenuItem pic="plus" onClick={() => set({ menu: null, adding: true })}>Add a project</MenuItem></>;
  };
  return (
    <button id="project" className="chip" aria-pressed={!!project} aria-haspopup="true" aria-expanded={menu?.owner === 'project'} title="The project this chat is about. The model can then work in its folder, and the chat is kept under it."
      onClick={e => { e.stopPropagation(); openMenu(e.currentTarget, 'project', items()); }}>
      <Icon name="folder" /><span id="project-name">{at || (project ? 'All shared folders' : 'Project')}</span><Icon name="down" />
    </button>
  );
}
function ThinkButton() {
  const s = usePick('model', 'models', 'think', 'levels', 'defaults', 'menu'), m = thinker(), now = levelOf(m);
  if (!m?.thinking) return null;
  const cloud = m === CLOUD, one = (words: string, on: boolean, small: string, fn: () => void) => <MenuItem key={words} small={small} on={on} onClick={fn}>{words}</MenuItem>;
  const small = (l: string) => (itself(m) ? (l === m.usual ? 'usual' : '') : MOST[l] ? `up to ${fmt.n(MOST[l])} tokens` : 'as long as it needs');
  const items = <>
    {cloud ? one('Usual', !now, 'as Claude decides', () => setLevel(true, '')) : !m.always && one('Off', !now, '', () => setLevel(false))}
    {(itself(m) ? m.levels! : Object.keys(MOST)).map(l => one(levelName(l), l === now, small(l), () => setLevel(true, l)))}
  </>;
  return (
    <button id="think" className="chip" aria-pressed={!!now} aria-haspopup="true" aria-expanded={s.menu?.owner === 'think'} title="How much the model thinks before it answers. More is slower, and better on hard questions."
      onClick={e => { e.stopPropagation(); openMenu(e.currentTarget, 'think', items); }}>
      <Icon name="bulb" /><span>Think <span id="think-level">{now ? levelName(now) : cloud ? 'Usual' : 'Off'}</span></span><Icon name="down" />
    </button>
  );
}
function ModelButton() {
  const s = usePick('model', 'models', 'loading', 'modelsOpen', 'projects'), state = s.loading?.model === s.model ? 'loading' : s.models.find(m => m.name === s.model)?.loaded ? 'on' : '';
  const words = { loading: 'Loading into memory', on: 'In memory, ready', '': 'Loads with your next message' }[state];
  return (
    <button id="model" className="chip" aria-haspopup="true" aria-expanded={s.modelsOpen} title="Switch model"
      onClick={e => { e.stopPropagation(); if (s.modelsOpen) set({ modelsOpen: false }); else { openModels(); loadProjects(); } }}>
      <i id="ready" className={state} hidden={asksClaude() || !!talkId()} title={words} /><span id="model-name">{modelName() || 'Choose a model'}</span><Icon name="down" />
    </button>
  );
}

/* ---------- Where the message goes ---------- */
function footOf(s: State) {
  const at = projectName(s.project), p = atProject(s);
  if (talkId(s)) {
    const t = talkOf(talkId(s), s);
    return `This goes to “${modelName(s)}” in Claude${!t?.open ? ', which reads it when you open it again' : t.busy ? ', which reads it when it is done with what it does now' : ', which reads it at once'}. Its answer comes back here.`;
  }
  if (asksClaude(s)) return `Claude answers here, on your Claude plan. ${at ? `It can look into ${at}, and what it reads leaves this PC.` : 'This chat goes to Claude and leaves this PC.'}`;
  const tools = s.models.find(m => m.name === s.model)?.tools, online = tools && !s.defaults.noWeb, still = liveMessage()?.model; // a reply stays with the model it was sent to
  return [
    still && still !== s.model && `${still} finishes this reply. ${s.model} takes your next message.`,
    s.model && /\bclaude\b/i.test(s.text) ? `This goes to ${s.model}. ${heardBy(p)}` : p?.linked && 'Name Claude in a message, and Claude Code gets it.',
    at && !tools && `${s.model} cannot use tools, so it cannot look into ${at}.`,
    online && (s.extras?.search.until ? `Web search is out until ${clock(s.extras.search.until)}. The model answers from what it knows.` : 'The model runs on this PC, and searches the web when a question needs it.'),
    tools && s.extras?.connectors.some((c: any) => c.on) && 'Connectors can send what they need to their own service.'
  ].filter(Boolean).join(' ') || 'Runs on this PC. Nothing you type leaves it.';
}
function Notice() {
  const n = useApp(s => s.notice);
  return <div id="notice" hidden={!n}>{n?.text}{n?.again && <Button onClick={n.again}>Try again</Button>}</div>;
}

export function Composer() {
  const { id, chat, place, text, busy, plan, modelsOpen } = usePick('id', 'chat', 'place', 'text', 'busy', 'plan', 'modelsOpen');
  const first = useApp(s => beginning(s) && !s.id), foot = useApp(footOf), reading = useApp(s => heldOf(s.id, s.held).some(x => x.reading)), some = useApp(s => heldOf(s.id, s.held).length > 0);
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
        <textarea id="input" ref={input} rows={1} aria-label="Message" value={text} placeholder={some ? 'What should the model do with it?' : 'Write a message, or / for a shortcut'}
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
          <button id="attach" className="icon" title="Add files or pictures" aria-label="Add files or pictures" onClick={() => files.current!.click()}><Icon name="plus" /></button>
          <input id="files" ref={files} type="file" multiple hidden onChange={async e => { const box = e.currentTarget; await attach([...box.files!]); box.value = ''; focusInput(); }} />
          <ProjectButton />
          <button id="plan" className="chip" aria-pressed={plan} title="Let the model make a plan first. It changes nothing until you say so." onClick={() => set({ plan: !plan })}><Icon name="list" /><span>Plan</span></button>
          <span className="grow" />
          <ThinkButton />
          <ModelButton />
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
