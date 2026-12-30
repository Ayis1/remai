// A reply as its parts in order: thinking, tool steps and text.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Answers, Button, Icon, Alive, type IconName } from '../../components';
import { remai } from '../../state/api';
import { notice, open as openChat } from '../../state/chats';
import { clearError, fileName, fmt, plural } from '../../state/format';
import { atProject } from '../../state/models';
import { openStage } from '../../state/stage';
import { get, set, useApp } from '../../state/store';
import type { Message, Part } from '../../state/types';
import { ChangesPart } from '../work/Changes';
import { Coloured, Highlighted, Markdown } from './Markdown';
import { ASKED, langFor, STEP, through } from './tools';

export const running = (m: Message) => { const s = Math.floor((Date.now() - (m.at ?? Date.now())) / 1000); return s > 0 ? `${s} s` : ''; };

export function Parts({ list, message, writing }: { list: Part[]; message: Message; writing?: boolean }) {
  const once = list.filter(p => p.kind === 'thinking').length === 1;
  const written = useRef(new Set<number>()); // a request that was opened while it was written stays open as a step
  return (
    <div className="parts">
      {list.map((p, i) => {
        const now = !!writing && i === list.length - 1;
        if (p.kind === 'text') return <div key={i} className="md text"><Markdown text={p.text!} writing={writing} run /></div>;
        if (p.kind === 'thinking') return <Thought key={i} part={p} message={message} now={now} writing={writing} once={once} />;
        if (p.kind === 'writing') { written.current.add(i); return <Writing key={'w' + i} part={p} />; }
        return <Step key={i} part={p} seen={written.current.has(i)} />;
      })}
    </div>
  );
}

/* ---------- Thinking ---------- */
// Many models put a short title above each part of their thinking. The latest one says what it is busy with.
function headline(text: string) {
  const t = [...text.matchAll(/^[ \t]*(?:\*\*([^*\n]{3,70})\*\*:?|#{1,4} ([^\n]{3,70}))[ \t]*$/gm)].at(-1);
  return (t?.[1] || t?.[2] || 'Thinking').replace(/[*_`:]+/g, '').trim();
}
/** One line that folds its text out. The choice holds for the next replies too. */
function Line({ open, title, time, children, onFlip }: { open: boolean; title: string; time: string; children: ReactNode; onFlip: () => void }) {
  return <button className="line" aria-expanded={open} title={open ? 'Fold' : title} onClick={onFlip}><Alive /><span>{children}</span><Icon name="down" /><time>{time}</time></button>;
}
// Folded, the last lines glide by while it thinks and one line is left after. Opened, every word is there.
function Thought({ part, message, now, writing, once }: { part: Part; message: Message; now: boolean; writing?: boolean; once: boolean }) {
  const [open, setOpen] = useState(get().openThought), body = useRef<HTMLDivElement>(null);
  const flip = () => { setOpen(!open); set({ openThought: !open }); remai.settings({ openThought: !open }); };
  const stats = once && message.stats?.thinking ? message.stats : null;
  const ms = stats ? stats.thinkMs : part.to - part.from, tokens = stats ? stats.thinking : part.tokens;
  useLayoutEffect(() => { if (now && body.current) body.current.scrollTop = body.current.scrollHeight; }); // folded, it shows the newest lines
  return (
    <div className={`thought${now ? '' : ' over'}${open ? ' open' : ''}`}>
      <Line open={open} title="Show everything it thought" onFlip={flip} time={now ? running(message) : tokens ? `${fmt.n(tokens)} tokens` : ''}>
        {now ? headline(part.text!) : tokens ? `Thought for ${fmt.s(ms)}` : 'Thought process'}
      </Line>
      <div className="md" ref={body}><Markdown text={part.text!} writing={writing} /></div>
    </div>
  );
}

/* ---------- A request that is being written ---------- */
// Folded, the last lines glide by. Opened, everything is there, and it stays open when the step is done.
function Writing({ part }: { part: Part }) {
  const open = useApp(s => s.openCode), pre = useRef<HTMLPreElement>(null), below = useRef(true);
  const flip = () => { set({ openCode: !open }); remai.settings({ openCode: !open }); };
  const args = part.args as Record<string, string>, own = STEP[part.tool!];
  const [key, all] = Object.entries(args).sort((a, b) => b[1].length - a[1].length)[0] || ['', ''], rows = all.split('\n');
  const name = args.name || args.title || args.path || '', text = open ? all : rows.slice(-12).join('\n'), lang = langFor(part.tool!, key, args.path);
  // It follows, unless somebody scrolled up to read.
  useLayoutEffect(() => { if (below.current || !open) pre.current!.scrollTop = pre.current!.scrollHeight; }, [text, open]);
  return (
    <div className={`thought writing${open ? ' open' : ''}`}>
      <Line open={open} title="Show what it writes" onFlip={flip} time={plural(rows.length, 'line')}>
        {[own ? own[1] : `Preparing ${part.tool}`, key !== 'name' && name].filter(Boolean).join(': ')}
      </Line>
      <pre ref={pre} onScroll={e => { const p = e.currentTarget; below.current = p.scrollHeight - p.scrollTop - p.clientHeight < 40; }}>
        <code>{text.length < 40000 ? <Highlighted text={text} lang={lang} /> : text}</code>
      </pre>
    </div>
  );
}

/* ---------- A step with a tool ---------- */
// What the model asked a tool for: short things as a list, code as code. What a change did to a file is shown below it already.
function AskedFor({ part }: { part: Part }) {
  const short: [string, string][] = [], blocks: ReactNode[] = [];
  for (const [k, v] of Object.entries<any>(part.args || {})) {
    if (part.changes?.length && /^(old|new)$/.test(k)) continue;
    const name = ASKED[k] || k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()), solid = v && typeof v === 'object', text = solid ? JSON.stringify(v, null, 2) : String(v);
    if (solid ? text.length > 80 : text.includes('\n') || text.length > 400 || k === 'html') blocks.push(<Coloured key={k} name={name} text={text} lang={solid ? 'json' : langFor(part.tool!, k, part.args.path)} />);
    else short.push([name, solid ? JSON.stringify(v) : v === true ? 'Yes' : v === false ? 'No' : text || 'Nothing']);
  }
  if (!short.length && !blocks.length) return null;
  return <><h4>Asked for</h4>{short.length > 0 && <dl className="asks">{short.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{v}</dd>])}</dl>}{blocks}</>;
}
// What a search found, one card for each page, so it is clear where one ends.
function pagesIn(text: string) {
  const all = text.replace(/\s*\[(?:Found|Read) with [^\n]+\]\s*$/, '').split(/\n\n(?=Title: )/).map(t => /^Title: (.*)\nURL: (\S+)\n?([\s\S]*)$/.exec(t.trim()));
  return all.length && all.every(Boolean) ? all.map(m => ({ title: m![1], url: m![2], words: m![3].trim() })) : null;
}
function hostOf(url: string) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } }
function CameBack({ text, tool }: { text: string; tool?: string }) {
  const pages = tool === 'web_search' ? pagesIn(text) : null;
  if (pages) return (
    <><h4>Came back, {plural(pages.length, 'page')}</h4>
      <ol className="found-pages">{pages.map((p, i) => (
        <li key={i}><Button kind="bare" title={`Open ${p.url}`} onClick={() => { if (/^https?:/.test(p.url)) window.open(p.url); }}>{p.title || hostOf(p.url)}</Button><small>{hostOf(p.url)}</small><p>{p.words}</p></li>
      ))}</ol></>
  );
  let data = '';
  if (/^\s*[[{]/.test(text)) try { data = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not data after all */ }
  return <><h4>Came back</h4>{data ? <Coloured name="Data" text={data} lang="json" /> : <pre>{text}</pre>}</>;
}
/** Pictures of a message or from a connector. A click makes them big. */
export function Pictures({ list }: { list: { name: string; file: string; path?: string }[] }) {
  const [big, setBig] = useState(false);
  return <span className={`seen${big ? ' big' : ''}`}>{list.map((p, i) => <Picture key={i} {...p} onClick={() => setBig(!big)} />)}</span>;
}
function Picture({ name, file, path, onClick }: { name: string; file: string; path?: string; onClick: () => void }) {
  const [src, setSrc] = useState<string | null | undefined>();
  useLayoutEffect(() => { remai.picture(file).then(d => setSrc(d || null)); }, [file]);
  return src === null ? <small>{name}</small> : <img alt={name} title={path || name} src={src} onClick={onClick} />;
}
// A path in the project of the chat without the folder, which every line would begin with, so the name of the file is not cut off.
function inProject(t: string) {
  const f = atProject()?.folder, low = (s: string) => s.replaceAll('/', '\\').toLowerCase();
  return f && low(t).startsWith(low(f) + '\\') ? t.slice(f.length + 1) : t;
}
const ENDS: Record<string, string> = { failed: 'did not work', refused: 'blocked', denied: 'you said no', stopped: 'stopped' };

function Step({ part: p, seen }: { part: Part; seen: boolean }) {
  const [, again] = useState(0); // what the user does with the changes is kept in the part itself
  const [open, setOpen] = useState(() => seen && get().openCode);
  const own = p.type !== 'connector' && STEP[p.tool!], a = p.args || {};
  const [pic, doing, did, wish]: [IconName, string, string, string] = own || ['plug', `Using ${p.server || 'a tool'}`, `Used ${p.server || 'a tool'}`, `Use ${p.server}`];
  if (p.status === 'asking') return <div className="step"><AskCard part={p} pic={pic} title={own ? `${wish}?` : `${wish}: ${p.tool}?`} /></div>;
  const what = own ? String(a.query ?? a.url ?? a.path ?? a.command ?? a.text ?? a.pattern ?? p.app?.name ?? a.name ?? a.title ?? a.id ?? a.question ?? '') : p.tool!;
  const way = own && /^(web_search|open_page)$/.test(p.tool!) ? through(p.result) : null;
  return (
    <div className="step">
      <details className={p.status} open={open} onToggle={e => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
        <summary title={what}>
          <Icon name={pic} /><b>{p.status === 'done' ? did : p.status === 'running' ? doing : own || p.server ? wish : 'Unknown tool'}</b>
          <span className="what">{p.type === 'add' ? what.replace(/^pasted (.+)-[0-9a-f]{6}$/, '$1') : inProject(what)}</span>
          <span className="end">{ENDS[p.status!] || (p.ms ? fmt.s(p.ms) : '')}</span>
        </summary>
        <AskedFor part={p} />
        {way && <><h4>{p.tool === 'open_page' ? 'Read by' : 'Found by'}</h4><p className="by">{way.name}{way.why && `. ${way.why}`}</p></>}
        {p.result && <CameBack text={p.result} tool={p.tool} />}
      </details>
      {p.pictures?.length > 0 && <Pictures list={p.pictures} />}
      {p.files?.length > 0 && <Button className="shown" pic="folder" title={`Opens the folder with ${p.files.join(', ')}`} onClick={() => remai.openFiles(p.server).catch(e => notice(clearError(e)))}>{p.files.length === 1 ? `Show ${p.files[0]}` : `Show ${p.files.length} files`}</Button>}
      {p.app ? <Button className="shown" pic="play" data-run="" onClick={() => openStage({ app: p.id, name: p.app.name })}>Open {p.app.name}</Button>
        : p.job && <Button className="shown" pic="tray" onClick={() => openChat(p.job)}>Open the job</Button>}
      {p.changes && <ChangesPart changes={p.changes} undone={p.undone} name={p.id}
        undo={async () => { await remai.undoEdit(get().id, p.id); p.undone = Date.now(); again(n => n + 1); }}
        act={async (path, block, to) => { p.changes = await remai.review(get().id, p.id, path, block, to) || p.changes; again(n => n + 1); }} />}
    </div>
  );
}

// Nothing here is shortened: what is shown is exactly what would be sent.
// Characters that cannot be seen are spelled out, so nothing can hide in them.
const visible = (s: string) => s.replace(/[\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu, c => `\\u{${c.codePointAt(0)!.toString(16)}}`);
function AskCard({ part: p, title, pic }: { part: Part; title: string; pic: IconName }) {
  const [said, setSaid] = useState(false), add = p.type === 'add', asked = Object.entries<any>(add ? {} : p.args);
  const answer = (id: string) => ({ 'data-act': 'answer', 'data-answer': id, 'data-step': p.id, onClick: () => { setSaid(true); remai.decide(p.id, id); } });
  return (
    <div className="ask" inert={said}>
      <h4><Icon name={pic} />{title}</h4>
      <p>{visible(p.why)}</p>
      {asked.length > 0 && <dl>{asked.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{visible(typeof v === 'string' ? v : JSON.stringify(v, null, 2))}</dd>])}</dl>}
      <Answers>
        <Button kind="primary" {...answer('once')}>{add ? 'Add' : 'Allow once'}</Button>
        {p.always && <Button kind="edged" {...answer('always')}>Always allow</Button>}
        <Button kind="edged" {...answer('no')}>{add ? 'Do not add' : 'Do not allow'}</Button>
      </Answers>
    </div>
  );
}
export const FileTags = ({ list }: { list: { path: string; label?: string }[] }) =>
  <span className="files">{list.map((x, i) => <small key={i} title={x.label || x.path}>{fileName(x.label || x.path)}</small>)}</span>;
