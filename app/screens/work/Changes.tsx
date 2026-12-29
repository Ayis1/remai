// Code, as lines taken out and put in.
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Answers, Button, Icon, type IconName } from '../../components';
import { clearError, fileName, fmt, listed, plural } from '../../state/format';
import type { Block, Changed, Row } from '../../state/types';
import { plusMinus } from '../../state/work';

export type Act = (path: string, block: number | null, to: 'kept' | 'undone' | 'back') => Promise<unknown>;

interface Line { block: number; node: 'i' | 'del' | 'ins'; text: string; gone?: boolean }
const linesOf = (blocks: Block[]): Line[] => blocks.flatMap((b, block) => [
  ...(b.line ? [{ block, node: 'i' as const, text: `Line ${b.line}` }] : []),
  ...([['del', b.old], ['ins', b.now]] as const).flatMap(([node, t]) => (t ? t.split('\n').map(l => ({ block, node, text: l || ' ', gone: b.undone })) : []))
]);
/** marks: what stands beside the line number, when the user can decide about each block. */
function CodeLines({ lines, marks }: { lines: Line[]; marks?: (block: number) => ReactNode }) {
  return <pre>{lines.map(({ block, node: Tag, text, gone }, i) => <Tag key={i} className={gone ? 'gone' : undefined}>{text}{Tag === 'i' && marks?.(block)}</Tag>)}</pre>;
}
const PlusMinus = ({ of }: { of: { blocks: Block[] }[] }) => { const [plus, minus] = plusMinus(of); return <><span className="plus">{plus}</span><span className="minus">{minus}</span></>; };

/** The code in a reply, also while it is still being written. The form is the one in lib/edits.js. */
export function CodeWritten({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let words: string[] = [], file = '', b: { old: string[]; now: string[] } | null = null, at: 'old' | 'now' = 'old';
  const said = () => { const t = words.join('\n').trim(); words = []; if (t) out.push(<p key={out.length}>{t}</p>); };
  const show = (whole: boolean) => {
    let { old, now } = b!;
    b = null;
    if (whole) while (old.length && now.length && old[0].trimEnd() === now[0].trimEnd()) { old = old.slice(1); now = now.slice(1); }
    if (whole) while (old.length && now.length && old.at(-1)!.trimEnd() === now.at(-1)!.trimEnd()) { old = old.slice(0, -1); now = now.slice(0, -1); }
    const blocks = [{ old: old.join('\n'), now: now.join('\n') }];
    out.push(
      <details key={out.length} className="file" open>
        <summary title={file || 'Code'}><Icon name="down" /><b>{fileName(file || 'Code')}</b><small /><PlusMinus of={[{ blocks }]} /></summary>
        <CodeLines lines={linesOf(blocks)} />
      </details>
    );
  };
  for (const l of text.replace(/\r\n/g, '\n').split('\n')) {
    const name: RegExpExecArray | null | false = !b && /^[ \t#*`]*FILE:[ \t]*[`"*]*([^`"*]+)/.exec(l);
    if (name) { said(); file = name[1].trim(); }
    else if (!b && /^<{5,9} ?OLD/.test(l)) { said(); b = { old: [], now: [] }; at = 'old'; }
    else if (!b) { if (!/^\s*```/.test(l)) words.push(l); }
    else if (at === 'old' && /^={5,9}[ \t]*$/.test(l)) at = 'now';
    else if (at === 'now' && /^>{5,9} ?NEW/.test(l)) show(true);
    else (b as { old: string[]; now: string[] })[at].push(l);
  }
  if (b) show(false);
  said();
  return <>{out}</>;
}

/* ---------- Changed files, the way a commit shows them ---------- */
export interface FileChanges { path: string; made?: boolean; about?: string; list: Changed[] }
const FEW = 8, SHORT = 26; // files and lines, before they are cut
const partsOf = (path: string) => path.replaceAll('\\', '/').split('/');
const shared = (lists: string[][]) => { let n = 0; while (lists.every(l => l.length > n && l[n] === lists[0][n])) n++; return n; }; // folders at the start that all have in common
const picked = new Map<string, string>(), unfolded = new Set<string>(); // these hold when the page is left and opened again

/** Remembers whether something is unfolded, also after the page was left. */
function useUnfolded(name: string): [boolean, (on: boolean) => void] {
  const [, again] = useState(0);
  return [unfolded.has(name), on => { if (on) unfolded.add(name); else unfolded.delete(name); again(n => n + 1); }];
}

// One file in full. Long ones are cut, and open with one click.
function View({ file: f, name, act, onFold }: { file: FileChanges; name: string; act?: Act; onFold: () => void }) {
  const [open, setOpen] = useUnfolded(`${name}\n${f.path}`), [problem, setProblem] = useState(''), one = f.list[0];
  const lists = f.list.map(x => ({ title: x.title, lines: linesOf(x.blocks), blocks: x.blocks })), total = lists.reduce((n, x) => n + x.lines.length, 0), long = total > SHORT * 1.4;
  const press = (pic: IconName, words: string, block: number | null, to: 'kept' | 'undone' | 'back') => (
    <Button className="small" kind="bare" pic={pic} label={`${words}, ${block == null ? 'the whole file' : `line ${one.blocks[block].line}`}`}
      onClick={async () => { setProblem(''); try { await act!(f.path, block, to); } catch (e) { setProblem(clearError(e)); } }}>{words}</Button>
  );
  const marks = (x: { undone?: boolean; kept?: boolean }, block: number | null) => (x.undone ? <><em>Undone</em>{press('retry', 'Put it back', block, 'back')}</>
    : x.kept ? <><em className="fine">Kept</em>{press('undo', 'Undo', block, 'undone')}</> : <>{press('check', 'Keep', block, 'kept')}{press('undo', 'Undo', block, 'undone')}</>);
  const less = <Button kind="bare" className="more" onClick={() => { setOpen(false); onFold(); }}>Show less</Button>;
  let room = long && !open ? SHORT : Infinity;
  return (
    <div className="view">
      <header title={f.path}>
        <b>{fileName(f.path)}</b><small>{listed(f.made && 'new file', f.about)}</small><PlusMinus of={f.list} />
        {long && open && less /* the header stays in sight while the code goes by */}
        {act && <span className="marks">{marks(one, null)}</span>}
      </header>
      {problem && <p className="bad">{problem}</p>}
      <div className="lines">
        {lists.map((x, i) => {
          const lines = x.lines.slice(0, room);
          room -= x.lines.length;
          return lines.length > 0 && [
            x.title && <p key={`by${i}`} className="by">{x.title}</p>,
            <CodeLines key={i} lines={lines} marks={act && x.blocks.length > 1 ? block => marks(x.blocks[block], block) : undefined} />
          ];
        })}
      </div>
      {long && (open ? less : <Button kind="bare" className="more" onClick={() => setOpen(true)}>Show all {fmt.n(total)} lines</Button>)}
    </div>
  );
}
/** The files at the side, and the one that is picked in full. Nothing in it scrolls up or down by itself, so the page never gets stuck on it.
 *  name: where the picked file is remembered. act: keeps or takes back a file or one block in it. */
export function CommitView({ files, name, act }: { files: FileChanges[]; name: string; act?: Act }) {
  const box = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null), [all, setAll] = useUnfolded(name), [, again] = useState(0);
  const now = files.find(f => f.path === picked.get(name)) || files[0], base = shared(files.map(f => partsOf(f.path).slice(0, -1)));
  const pick = (f: FileChanges) => { picked.set(name, f.path); again(n => n + 1); };
  const inSight = () => { if (box.current!.getBoundingClientRect().top < 0) box.current!.scrollIntoView({ block: 'start' }); }; // the place where it stood
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], rows = [...side.current!.children].filter(b => !(b as HTMLElement).hidden) as HTMLElement[];
    const to = step && rows[rows.indexOf(document.activeElement as HTMLElement) + step];
    if (to) { e.preventDefault(); to.focus(); to.click(); }
  };
  return (
    <div ref={box} className={`commit${files.length === 1 ? ' one' : ''}`}>
      {files.length > 1 && (
        <div className="side">
          <div ref={side} className="names" role="tablist" aria-label="Changed files" onKeyDown={keys}>
            {files.map((f, i) => {
              const parts = partsOf(f.path);
              return (
                <button key={f.path} role="tab" title={f.path} aria-selected={f === now} hidden={i >= FEW && !all && f !== now} onClick={() => pick(f)}>
                  <span><b>{parts.at(-1)}</b><small>{parts.slice(base, -1).join('/') || (f.made ? 'new file' : '')}</small></span>
                  {act && f.list[0].undone ? <small>Undone</small> : act && f.list[0].kept ? <Icon name="check" /> : <PlusMinus of={f.list} />}
                </button>
              );
            })}
          </div>
          {files.length > FEW + 1 && (
            <button className="more" aria-expanded={all} onClick={() => { setAll(!all); if (all) inSight(); else setTimeout(() => (side.current!.children[FEW] as HTMLElement).focus()); }}>
              {all ? 'Show fewer files' : `Show all ${files.length} files`}<Icon name="down" />
            </button>
          )}
        </div>
      )}
      <View key={now.path} file={now} name={name} act={act} onFold={inSight} />
    </div>
  );
}

/** Every file the jobs of a thread changed, with what each job did to it. */
export function ThreadCode({ jobs, name }: { jobs: Row[]; name: string }) {
  const files = new Map<string, Changed[]>();
  for (const c of [...jobs].reverse()) if (!c.job!.undone) for (const f of c.job!.changes || []) {
    if (!f.undone) files.set(f.path, [...files.get(f.path) || [], { ...f, title: c.title, blocks: f.blocks.filter(b => !b.undone) }]);
  }
  if (!files.size) return null;
  return (
    <section className="changes">
      <h3>{plural(files.size, 'file')} changed in this thread {plusMinus([...files.values()].flat()).join(' ')}</h3>
      <CommitView name={name} files={[...files].map(([path, list]) => ({ path, made: list[0].made, about: plural(list.length, 'job'), list }))} />
    </section>
  );
}
/** What a job or a step did to the files, line by line, and the way back. */
export function ChangesPart({ changes, undone, name, undo, act }: { changes: Changed[]; undone?: unknown; name: string; undo: () => Promise<unknown>; act?: Act }) {
  const [problem, setProblem] = useState('');
  if (!changes.length) return <section className="changes"><p>It looked at the files and changed nothing.</p></section>;
  const open = !undone && changes.some(f => !f.kept && !f.undone && !f.blocks.every(b => b.kept || b.undone));
  const keepAll = async () => {
    for (const f of changes) for (const k of f.blocks.some(b => b.undone) ? f.blocks.keys() : [null]) if (!(k == null ? f : f.blocks[k]).undone) await act!(f.path, k, 'kept');
  };
  const undoAll = async () => { setProblem(''); try { await undo(); } catch (e) { setProblem(clearError(e)); } };
  return (
    <section className="changes">
      <Answers>
        <b>{undone ? `${plural(changes.length, 'file')} changed, then undone` : `${plural(changes.length, 'file')} changed ${plusMinus(changes).join(' ')}`}</b>
        {act && open && changes.length > 1 && <Button pic="check" doing="Keeping" onClick={keepAll}>Keep all</Button>}
        {act && !open && !undone && <span className="fine">You looked at all of it</span>}
        {!undone && !changes.every(f => f.undone) && <Button pic="retry" doing="Undoing" onClick={undoAll}>Undo these changes</Button>}
      </Answers>
      <CommitView name={name} act={undone ? undefined : act} files={changes.map(f => ({ path: f.path, made: f.made, list: [f] }))} />
      {problem && <p className="bad">{problem}</p>}
    </section>
  );
}
