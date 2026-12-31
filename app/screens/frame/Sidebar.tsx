// The list on the left: projects with their threads and chats, and the chats without a project.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConfirmButton, EmptyState, Icon, IconButton, MenuItem, Tag } from '../../components';
import { remai } from '../../state/api';
import { dropDraft, newChat, open, refreshList } from '../../state/chats';
import { fmt, when } from '../../state/format';
import { openShop } from '../../state/models';
import { loadExtras } from '../../state/extras';
import { get, set, useApp, usePick, withItem } from '../../state/store';
import type { Project, Row } from '../../state/types';
import { active, chatsOf, go, projectName, removeProject, threadsOf } from '../../state/work';
import { closeMenu, openMenu } from './Menu';
import { SpeedRow } from './Speed';
import { UpdateRow } from '../windows/Update';

const THREADS = 6, CHATS = 4; // shown under a project before "All"

/** What works has a glow, and all of them beat together. */
export function useBeat(busy: boolean) {
  return useMemo(() => (busy ? { '--beat': `-${Math.round(performance.now() % 4000)}ms` } as object : undefined), [busy]);
}
const names = (...all: unknown[]) => all.filter(Boolean).join(' ');

/* ---------- Your chats ---------- */
function ChatMenu({ c }: { c: Row }) {
  const forget = async () => {
    closeMenu(); await remai.delete(c.id);
    set(s => ({ busy: withItem(s.busy, c.id, false) })); dropDraft(c.id);
    if (get().id === c.id) await go('work');
    refreshList();
  };
  const share = async () => {
    closeMenu(); await remai.share(c.id, !c.shared); await refreshList();
    set(s => (s.id === c.id && s.chat ? { chat: { ...s.chat, shared: !c.shared } } : {}));
  };
  return <>
    <MenuItem pic="rename" onClick={() => set({ menu: null, renaming: c.id })}>Rename</MenuItem>
    <MenuItem pic="share" title={c.shared ? '' : 'Claude can then read this chat. What Claude reads leaves this PC.'} onClick={share}>{c.shared ? 'Stop sharing' : 'Share with Claude'}</MenuItem>
    <ConfirmButton pic="trash" className="bad" words="Delete for good?" onConfirm={forget}>Delete</ConfirmButton>
  </>;
}
function Rename({ c }: { c: Row }) {
  const over = useRef(false), box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { box.current!.focus(); box.current!.select(); }, []);
  const end = async (name?: string) => {
    if (over.current) return;
    over.current = true;
    if (name != null) await remai.rename(c.id, name);
    await refreshList();
    set(s => { const title = s.list.find(x => x.id === c.id)?.title; return { renaming: null, ...(s.id === c.id && s.chat && title ? { chat: { ...s.chat, title } } : {}) }; });
  };
  return <input ref={box} defaultValue={c.title} onBlur={e => end(e.target.value)} onKeyDown={e => {
    if (e.key === 'Enter') end(e.currentTarget.value);
    if (e.key === 'Escape') { e.stopPropagation(); end(); }
  }} />;
}
/** One chat of the user, by itself or under its project. */
function ChatRow({ c, under }: { c: Row; under?: boolean }) {
  const { id, busy, asking, renaming } = usePick('id', 'busy', 'asking', 'renaming'), works = busy.has(c.id), asks = asking.has(c.id), beat = useBeat(works);
  const row = useRef<HTMLDivElement>(null), menu = (at: Element) => openMenu(at, 'chat ' + c.id, <ChatMenu c={c} />);
  return (
    <div ref={row} style={beat} className={names('item', c.id === id && 'on', works && 'busy', asks && 'asks', under && 'sub')} onContextMenu={e => { e.preventDefault(); menu(row.current!); }}>
      {renaming === c.id ? <Rename c={c} /> : <>
        <button title={asks ? `${c.title} (waiting for your answer)` : c.title} onClick={() => open(c.id)}>
          {under ? <Icon name="chat" className="mark" /> : c.shared && !c.job && <Icon name="share" className="mark" />}{c.title}
        </button>
        <time>{when(c.updatedAt)}</time>
        <IconButton act="more" label="Rename or delete" className="more" onClick={e => { e.stopPropagation(); menu(e.currentTarget); }} />
      </>}
    </div>
  );
}

/* ---------- Projects ---------- */
function Sub({ on, busy = false, title, onClick, children }: { on?: boolean; busy?: boolean; title?: string; onClick: () => void; children: string }) {
  const beat = useBeat(busy);
  return <div style={beat} className={names('item sub', on && 'on', busy && 'busy')}><button title={title ?? children} onClick={onClick}>{children}</button></div>;
}
function ProjectRows({ p, here }: { p: Project; here: unknown }) {
  const { list, place, thread, id, peek } = usePick('list', 'place', 'thread', 'id', 'peek');
  const jobs = list.filter(c => c.job?.project === p.id), chats = chatsOf(list, p.id), threads = threadsOf(jobs), now = id ? list.find(c => c.id === id)?.job : null;
  const open = peek[p.id] ?? here === p.id, inside = threads.length + chats.length > 0, works = jobs.some(c => active(c.job!)), beat = useBeat(works), row = useRef<HTMLDivElement>(null);
  return <>
    <div ref={row} style={beat} className={names('item project', place === p.id && !thread && 'on', works && 'busy')}
      onContextMenu={e => { e.preventDefault(); openMenu(row.current!, 'project ' + p.id, <RemoveProject p={p} className="bad" />); }}>
      <button title={p.folder} onClick={() => go(p.id)}><Icon name="folder" /><span>{p.name}</span></button>
      <IconButton act="plus" label={`New chat about ${p.name}`} className="fresh" onClick={() => newChat(p.id)} />
      {inside && <IconButton act="down" label={`${open ? 'Hide' : 'Show'} what is in ${p.name}`} className="fold" aria-expanded={open} onClick={() => set({ peek: { ...peek, [p.id]: !open } })} />}
    </div>
    {open && inside && (
      <div className="threads">
        {chats.slice(0, CHATS).map(c => <ChatRow key={c.id} c={c} under />)}
        {chats.length > CHATS && <Sub onClick={() => go(p.id)}>{`All ${chats.length} chats`}</Sub>}
        {threads.slice(0, THREADS).map(t => (
          <Sub key={'t' + t.name} busy={t.jobs.some(c => active(c.job!))} on={(place === p.id && thread === t.name) || (now?.project === p.id && now.thread === t.name)} onClick={() => go(p.id, t.name)}>{t.name}</Sub>
        ))}
        {threads.length > THREADS && <Sub onClick={() => go(p.id)}>{`All ${threads.length} threads`}</Sub>}
      </div>
    )}
  </>;
}
/** Takes a project off the list, from its settings or its menu. Its jobs stay. */
export function RemoveProject({ p, className }: { p: Project; className?: string }) {
  return <ConfirmButton pic="trash" className={className} words="Remove? Jobs are kept" title="Its jobs are kept under Work from Claude" onConfirm={() => removeProject(p)}>Remove from RemAI</ConfirmButton>;
}

/* ---------- The list ---------- */
// The names of both parts stay in sight while the list moves below them, and a press goes there.
function Part({ name, n, children }: { name: string; n: number; children?: ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null);
  const there = () => {
    const h = head.current!, list = h.parentElement!, before = h.previousElementSibling as HTMLElement | null;
    list.scrollTo({ top: before ? before.offsetTop + before.offsetHeight - (list.firstElementChild as HTMLElement).offsetHeight : 0, behavior: 'smooth' });
  };
  return <h3 ref={head} className="part"><button type="button" onClick={there}>{name}<span>{fmt.n(n)}</span></button>{children}</h3>;
}
/** A shade says that there is more above, below the names that stay, or below. */
function useEdges() {
  const list = useRef<HTMLElement>(null), [more, setMore] = useState(false);
  const look = () => {
    const l = list.current;
    if (!l) return;
    const parts = [...l.querySelectorAll<HTMLElement>('.part')], { top, bottom } = l.getBoundingClientRect();
    const stuck = l.scrollTop > 4 ? parts.findLast((p, i) => p.getBoundingClientRect().top <= top + i * p.offsetHeight + 2) : null;
    for (const p of parts) p.classList.toggle('under', p === stuck);
    setMore(l.scrollHeight - l.scrollTop - l.clientHeight > 4 && !(parts[1] && parts[1].getBoundingClientRect().bottom > bottom - 2));
  };
  useLayoutEffect(look);
  useEffect(() => { const watch = new ResizeObserver(look); watch.observe(list.current!); return () => watch.disconnect(); }, []);
  return { list, look, more };
}
/** The name, and on hover which commit this is, so that a report can say it. */
function Brand() {
  const [about, setAbout] = useState<{ commit: string; number: number; at: number; folder: string } | null>(null);
  useEffect(() => { remai.about().then(setAbout).catch(() => {}); }, []);
  const other = about && about.folder && about.folder !== about.commit;
  const title = about ? `Version ${about.number || ''} (${about.commit})${about.at ? `, built ${when(about.at)}` : ''}${other ? `. Claude's connector runs version ${about.folder}, so one of the two is behind.` : ''}` : undefined;
  return <span className="brand" title={title}>RemAI{!!about?.number && <small id="version">{about.number}</small>}</span>;
}
export function Sidebar() {
  const { list, projects, search, place, paused, id, chat, project, within } = usePick('list', 'projects', 'search', 'place', 'paused', 'id', 'chat', 'project', 'within');
  const { list: box, look, more } = useEdges(), q = search.trim().toLowerCase(), count = list.filter(c => c.job && active(c.job)).length;
  // Unfolded is the project you are in. The arrow looks into another one, until you go somewhere else.
  const row = id ? list.find(c => c.id === id) : null, here = id ? row?.job?.project || row?.project || chat?.project : place ? (projectName(place) ? place : '') : project;
  useLayoutEffect(() => { if (within !== here) set({ within: here, peek: {} }); }, [here, within]);
  // Jobs live in their projects. A search finds everything.
  const items = list.filter(c => (q ? `${c.title} ${c.job?.thread || ''} ${c.job?.was || ''}`.toLowerCase().includes(q) : !c.job && !projectName(c.project)));
  return (
    <aside id="sidebar">
      <div className="bar drag"><Brand /></div>
      <button id="new" className="row" onClick={() => newChat()}><Icon name="plus" />New chat</button>
      <label className="field"><Icon name="search" /><input id="search" type="text" placeholder="Search" aria-label="Search work and chats" spellCheck={false} value={search} onChange={e => set({ search: e.target.value })} /></label>
      <button id="home" className={names('row', place === 'work' && 'on')} onClick={() => go('work')}><Icon name="tray" />Work from Claude</button>
      <button id="queue" className={names('row', place === 'queue' && 'on')} onClick={() => go('queue')}><Icon name="queue" />Queue{paused && <Tag id="paused">Paused</Tag>}{count > 0 && <span id="count">{count}</span>}</button>
      <nav id="list" ref={box} aria-label="Claude's projects and your chats" onScroll={look}>
        {!q && <>
          <Part name="Projects" n={projects.length}><IconButton id="add-project" act="plus" label="Add a project" onClick={() => set({ adding: true })} /></Part>
          {projects.map(p => <ProjectRows key={p.id} p={p} here={here} />)}
          {!projects.length && <p>Add a folder you or Claude work in.</p>}
          {items.length > 0 && <Part name="Your chats" n={items.length} />}
        </>}
        {items.map(c => <ChatRow key={c.id} c={c} />)}
        {q && !items.length && <EmptyState pic="search" name="Nothing found">No work or chat has “{search.trim()}” in its name.</EmptyState>}
      </nav>
      <div id="below" role="group" aria-label="Models and connectors" className={more ? 'more' : undefined}>
        <UpdateRow />
        <SpeedRow />
        <button id="open-models" className="row" onClick={() => openShop()}><Icon name="cpu" />Models</button>
        <button id="open-extras" className="row" onClick={() => { set({ extrasOpen: true }); loadExtras(); }}><Icon name="plug" />Connectors and skills</button>
      </div>
    </aside>
  );
}
