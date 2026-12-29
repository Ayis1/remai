// Every model Ollama offers, and those on Hugging Face.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, EmptyState, Icon, LoadingCards, Pressed, SearchField, WaitLine } from '../../components';
import { remai } from '../../state/api';
import { gb, listed } from '../../state/format';
import { download, roomFor } from '../../state/models';
import { usePick } from '../../state/store';

type Site = 'ollama' | 'hugging';
const SITES: Record<Site, string> = { ollama: 'ollama.com', hugging: 'Hugging Face' };
interface Found { name: string; about: string; can: string[]; updated?: string; downloads?: string; hugging?: boolean }
interface Look { q: string; from: Site; free: boolean }
let known: { look: Look; list: Found[] } | null = null; // the last list, for when the window opens again
export const keepList = (list: Found[]) => { known = { look: { q: '', from: 'ollama', free: false }, list }; };

/** drawn: said after it changed its size. toTop: goes to where the download stands. */
export function Catalog({ drawn, toTop }: { drawn: () => void; toTop: () => void }) {
  const [look, setLook] = useState<Look>(known?.look ?? { q: '', from: 'ollama', free: false }), [text, setText] = useState(look.q), [list, setList] = useState<Found[] | null>(known?.list ?? null);
  const [looking, setLooking] = useState(!list), [problem, setProblem] = useState(''), [open, setOpen] = useState<string | null>(null), turn = useRef(0), typing = useRef(0);
  const find = async (next: Look) => {
    const mine = ++turn.current;
    clearTimeout(typing.current); setLook(next); setProblem(''); setLooking(true);
    let l: Found[] = [], why = '';
    try { l = await remai.catalog(next.q, next.from, next.free); if (!l.length && !next.q) why = `The list on ${SITES[next.from]} could not be read.`; } catch { why = 'The list could not be fetched. Check the internet connection.'; }
    if (mine !== turn.current) return;
    known = l.length ? { look: next, list: l } : null;
    setList(l); setProblem(why); setLooking(false);
  };
  useEffect(() => { if (!list) find(look); return () => { turn.current = -1; clearTimeout(typing.current); }; }, []);
  useLayoutEffect(drawn);
  const type = (v: string) => { const next = { ...look, q: v.trim() }; setText(v); setLook(next); setLooking(true); clearTimeout(typing.current); typing.current = window.setTimeout(() => find(next), 350); };
  const { q, from, free } = look;
  return <>
    <div className="title to-add"><h3>Add models</h3><small>{q || free ? 'Search results' : from === 'hugging' ? 'Popular now' : 'Newest first'}</small></div>
    <div className="picks sites">
      {(Object.keys(SITES) as Site[]).map(k => <Pressed key={k} on={from === k} onClick={() => { if (from !== k) { setOpen(null); find({ ...look, from: k }); } }}>{SITES[k]}</Pressed>)}
      {from === 'hugging' && <Pressed on={free} onClick={() => find({ ...look, free: !free })}>Only uncensored</Pressed>}
    </div>
    <SearchField id="find-model" label="Search all models" place="Search all models, for example coder" value={text} looking={looking} onText={type} />
    {from === 'hugging' && <p className="quiet">Anyone can put a model here. RemAI tests a model for chat and tools after the download, before jobs can use it.</p>}
    {looking ? <LoadingCards>{q ? `Looking for ${q} on ${SITES[from]}` : 'Fetching the list'}</LoadingCards>
      : problem ? <EmptyState pic="globe" name="No list to show" actions={[['Try again', 'retry', () => find(look)]]}>{problem}</EmptyState>
        : !list?.length ? <EmptyState pic="search" name={`No model found for “${q}”`}>Try a shorter name, or a word such as coder, vision or small.</EmptyState>
          // About five at a time, and the rest by scrolling inside the list.
          : <div className="found">{list.map(m => <One key={m.name} m={m} open={open === m.name} flip={() => setOpen(open === m.name ? null : m.name)} toTop={toTop} />)}</div>}
  </>;
}
function One({ m, open, flip, toTop }: { m: Found; open: boolean; flip: () => void; toTop: () => void }) {
  return (
    <div className="entry model">
      <button aria-expanded={open} onClick={flip}><b>{m.name}</b><small>{m.about}</small><small>{listed(m.can.join(', '), m.updated && `updated ${m.updated}`, m.downloads && `${m.downloads} downloads`)}</small></button>
      <Icon name="down" />
      {open && <Versions m={m} toTop={toTop} />}
    </div>
  );
}
interface Version { tag: string; size: number; sees?: boolean }
const versions = new Map<string, Version[]>();
function Versions({ m, toTop }: { m: Found; toTop: () => void }) {
  const { pc, models, pull } = usePick('pc', 'models', 'pull'), [list, setList] = useState(versions.get(m.name));
  useEffect(() => { if (!list) remai.versions(m.name).catch(() => []).then((l: Version[]) => { if (l.length) versions.set(m.name, l); setList(l); }); }, []);
  return (
    <div className="versions">
      {!list ? <WaitLine>Fetching the sizes</WaitLine> : !list.length && <p className="quiet">{m.hugging ? 'Ollama cannot load this one. It is often cut into several files, which Ollama does not take.' : 'There is no version that runs on this PC.'}</p>}
      {list?.map(x => {
        const [tone, words] = roomFor(x.size, pc), have = models.some(y => y.name === x.tag);
        return (
          <div key={x.tag}>
            <div><b>{x.tag.split(':')[1]}</b><small>{gb(x.size)}{x.sees ? ', sees pictures' : ''}</small><small className={`fit ${tone}`}>{words}</small></div>
            <Button kind="primary" disabled={have || tone === 'bad' || (!!pull && !pull.finished)} onClick={() => { toTop(); download(x.tag); }}>{have ? 'Installed' : 'Download'}</Button>
          </div>
        );
      })}
    </div>
  );
}
