// The library: connectors from the MCP registry, and skills from GitHub.
import { create } from 'zustand';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Answers, Button, Cut, EmptyState, Entry, Labelled, LoadingCards, Pressed, SearchField, ButtonGroup, Tag, TextField } from '../../components';
import { remai } from '../../state/api';
import { loadExtras } from '../../state/extras';
import { clearError, fmt, listed, plural } from '../../state/format';
import { goTo, useWhere } from './where';

// What was looked for stays while the app is open. done: what was added. busy: what is being added now.
const useLibrary = create(() => ({ q: '', list: null as any[] | null, near: null as null | { unreal: string[]; claude: any[] }, sources: [] as { repo: string; about: string }[], skills: null as any[] | null, from: '', done: '', problem: '', busy: '' }));
const put = useLibrary.setState;
remai.skillSources().then(sources => put({ sources }));

const adder = (id: string, title: string, words: string, fn: () => Promise<unknown>) => async () => {
  put({ busy: id, problem: '', done: '' });
  try { await fn(); put({ done: `${title} ${words}` }); } catch (e) { put({ problem: clearError(e) }); }
  put({ busy: '' }); loadExtras();
};
const CONNECTED = 'is added. How it connected stands under Yours.';
/** For what is added with one press. */
function Add({ id, have, doing, onClick }: { id: string; have: boolean; doing: string; onClick: () => unknown }) {
  const { busy } = useLibrary();
  return <Button kind={have ? 'plain' : 'primary'} disabled={have || !!busy} busy={busy === id && doing} onClick={onClick}>{have ? 'Added' : 'Add'}</Button>;
}

export function Browse({ d }: { d: any }) {
  const { browse } = useWhere(), { done, problem } = useLibrary(), [open, setOpen] = useState<string | null>(null);
  useEffect(() => { put({ done: '', problem: '' }); }, []);
  return <>
    <ButtonGroup label="What to browse" options={[['connectors', 'Connectors'], ['skills', 'Skills']]} now={browse} onPick={browse => { goTo({ browse, wish: '' }); setOpen(null); put({ done: '', problem: '' }); }} />
    {done && <p className="quiet good">{done}</p>}
    {browse === 'connectors' ? <FindConnectors d={d} open={open} setOpen={id => { setOpen(id); put({ done: '', problem: '' }); }} /> : <FindSkills d={d} />}
    {problem && !open && <p className="bad">{problem}</p>}
  </>;
}

/* ---------- Connectors ---------- */
function FindConnectors({ d, open, setOpen }: { d: any; open: string | null; setOpen: (id: string | null) => void }) {
  const { q, list } = useLibrary(), [text, setText] = useState(q), [looking, setLooking] = useState(!list), [down, setDown] = useState(false), turn = useRef(0), timer = useRef(0);
  const find = async (q: string) => {
    const mine = ++turn.current;
    clearTimeout(timer.current); setLooking(true);
    const l = await remai.findConnectors(q).catch(() => null);
    if (mine !== turn.current) return;
    put({ list: l || [] }); setDown(!l); setLooking(false);
  };
  useEffect(() => {
    if (!list) find(q);
    if (!useLibrary.getState().near) remai.nearby().then(near => put({ near }));
    return () => { turn.current = -1; clearTimeout(timer.current); };
  }, []);
  const type = (v: string) => { setText(v); put({ q: v.trim() }); setLooking(true); turn.current++; clearTimeout(timer.current); timer.current = window.setTimeout(() => find(v.trim()), 350); };
  return <>
    <SearchField data-keep="find" label="Search connectors" place="Search, for example postgres or calendar" value={text} looking={looking} onText={type} />
    <Nearby d={d} />
    {looking ? <LoadingCards>{q ? `Looking for ${q} in the MCP registry` : 'Fetching the list'}</LoadingCards>
      : down ? <EmptyState pic="globe" name="The library could not be reached" actions={[['Try again', 'retry', () => find(q)]]}>Check the internet connection and try again.</EmptyState>
        : !list?.length ? (
          <EmptyState pic="search" name={`No connector found for “${q}”`} actions={[['Look in skills', 'book', () => goTo({ browse: 'skills', wish: q })], ['Make your own', 'plus', () => goTo({ tab: 'make', make: 'connector', wish: q })]]}>Try a shorter or different word. It may also exist as a skill, or you can make a connector yourself.</EmptyState>
        ) : <>
          <p className="quiet">{q ? 'From the official MCP registry. Anyone can publish there, so look at who made it.' : 'Run by the services themselves. Search to find thousands more.'}</p>
          {list.map(e => <Connector key={e.id} e={e} have={d.connectors.some((c: any) => c.where === e.url || c.where === e.command)} open={open === e.id} setOpen={setOpen} />)}
        </>}
  </>;
}
/** What fits this PC: the connector for an Unreal project, and what Claude already uses here. */
function Nearby({ d }: { d: any }) {
  const { q, near } = useLibrary(), low = q.toLowerCase(), rows: ReactNode[] = [], have = (name: string) => d.connectors.some((c: any) => c.name === name);
  if (near?.unreal.length && 'unreal engine editor'.includes(low)) {
    rows.push(
      <Entry key="unreal" name="Unreal Engine" about={[`Opens ${near.unreal.join(' and ')} in the editor and works in it, and builds, tests and plays it.`, 'Comes with RemAI, uses the connector Epic ships with Unreal 5.9']}>
        <Add id="own:unreal" have={have('unreal')} doing="Connecting" onClick={adder('own:unreal', 'Unreal Engine', CONNECTED, () => remai.addOwn('unreal'))} />
      </Entry>
    );
  }
  for (const c of near?.claude || []) {
    if (!c.name.toLowerCase().includes(low)) continue;
    rows.push(
      <Entry key={'claude ' + c.name} name={c.name} about={[`Claude uses this on your PC. It is added with the same setup${c.secrets.length ? `, including ${c.secrets.join(', ')}.` : '.'}`, c.where]}>
        <Add id={'claude:' + c.name} have={have(c.name)} doing="Connecting" onClick={adder('claude:' + c.name, c.name, CONNECTED, () => remai.addFromClaude(c.name))} />
      </Entry>
    );
  }
  return rows.length > 0 && <><h3>For this PC</h3>{rows}<h3>From the internet</h3></>;
}
interface Need { name: string; about: string; required?: boolean; secret?: boolean; preset?: string }
function Connector({ e, have, open, setOpen }: { e: any; have: boolean; open: boolean; setOpen: (id: string | null) => void }) {
  return (
    <Entry name={<b>{e.title}{e.known && <Tag>Official</Tag>}</b>} about={[<Cut key="a" two>{e.about}</Cut>, listed(`by ${e.by}`, e.url ? 'online' : 'runs on this PC', e.sign && 'you sign in', e.needs.some((n: Need) => n.required) && 'needs a key or setting')]}>
      <Button kind={have || open ? 'plain' : 'primary'} disabled={have} onClick={() => setOpen(open ? null : e.id)}>{have ? 'Added' : open ? 'Cancel' : 'Add'}</Button>
      {open && !have && <Setup e={e} close={() => setOpen(null)} />}
    </Entry>
  );
}
function Setup({ e, close }: { e: any; close: () => void }) {
  const { busy, problem } = useLibrary(), [values, setValues] = useState<Record<string, string>>({}), [all, setAll] = useState(false);
  const wanted = [...e.needs as Need[]].sort((a, b) => +!!b.required - +!!a.required), shown = all ? wanted : wanted.filter(n => n.required || n.secret);
  const add = async (ev: FormEvent) => {
    ev.preventDefault();
    await adder(e.id, e.title, CONNECTED, () => remai.addFound(e, e.name, values))();
    const { done } = useLibrary.getState();
    if (done) { close(); put({ done }); }
  };
  return (
    <form className="details" onSubmit={add}>
      <p>{e.url ? 'This sends what the model asks for to this address:' : 'This downloads and runs a program on your PC with the same rights as you. It can read your files and use the internet. Only add it if you trust who made it:'}</p>
      <pre>{e.url || e.command}</pre>
      {shown.map((n, i) => <Labelled key={n.name} name={n.name} about={n.about}><TextField data-keep={`need${i}`} secret={n.secret} place={n.preset || (n.required ? 'Needed' : 'Optional')} value={values[n.name] ?? ''} onText={v => setValues({ ...values, [n.name]: v })} /></Labelled>)}
      {wanted.length > 0 && <p className="quiet">Saved encrypted on this PC.</p>}
      <Answers>
        <Button kind="primary" type="submit" disabled={!!busy} busy={busy === e.id && 'Connecting'}>Add connector</Button>
        {shown.length < wanted.length && <Button onClick={() => setAll(true)}>{plural(wanted.length - shown.length, 'more setting')}</Button>}
        {e.site && <a href={e.site} target="_blank">Read about it</a>}
      </Answers>
      {problem && <p className="bad">{problem}</p>}
    </form>
  );
}

/* ---------- Skills ---------- */
const isPlace = (v: string) => /\/|github\.com/.test(v);
function FindSkills({ d }: { d: any }) {
  const { sources, skills, from } = useLibrary(), { wish } = useWhere(), [text, setText] = useState(wish), [repo, setRepo] = useState(from || 'all'), [down, setDown] = useState(''), [looking, setLooking] = useState(!skills);
  const [repos, setRepos] = useState<any[] | null>([]), [reposDown, setReposDown] = useState(''), turn = useRef(0), repoTurn = useRef(0), timer = useRef(0), q = text.trim(), low = q.toLowerCase();
  /** One place, or all known places together. */
  const read = async (from: string) => {
    const mine = ++turn.current;
    setRepo(from); setDown(''); setLooking(true); put({ problem: '', skills: null });
    const got = await Promise.allSettled((from === 'all' ? useLibrary.getState().sources.map(s => s.repo) : [from]).map(r => remai.findSkills(r)));
    if (mine !== turn.current) return;
    put({ skills: got.flatMap(g => (g.status === 'fulfilled' ? g.value : [])), from }); setLooking(false);
    if (got.every(g => g.status === 'rejected')) setDown(clearError((got[0] as PromiseRejectedResult | undefined)?.reason ?? ''));
  };
  /** More places on GitHub, for what the known ones do not have. */
  const findRepos = async (q: string) => {
    const mine = ++repoTurn.current;
    setReposDown('');
    if (q.length < 3) return setRepos([]);
    setRepos(null);
    let l: any[] = [], why = '';
    try { l = await remai.findSkillRepos(q); } catch (e) { why = clearError(e); }
    if (mine === repoTurn.current) { setRepos(l); setReposDown(why); }
  };
  const lookIn = (from: string) => { setText(''); setRepos([]); read(from); };
  useEffect(() => { if (!skills) read(repo); if (wish) findRepos(wish); return () => { turn.current = repoTurn.current = -1; clearTimeout(timer.current); }; }, []);
  const type = (v: string) => {
    const word = v.trim();
    setText(v); setRepos(null); repoTurn.current++; clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { if (isPlace(word)) lookIn(word); else findRepos(word); }, isPlace(word) ? 900 : 500);
  };
  const places = [{ repo: 'all', about: 'Every place in this row' }, ...sources, ...(repo !== 'all' && !sources.some(s => s.repo === repo) ? [{ repo, about: '' }] : [])];
  const nameOf = (r: string) => (r === 'all' ? 'All' : r.replace(/^https?:\/\/github\.com\//, '').split('/')[sources.some(s => s.repo === r) ? 0 : 1] || r);
  const hits = (skills || []).filter(s => `${s.name} ${s.about}`.toLowerCase().includes(low)).sort((a, b) => b.name.includes(low) - a.name.includes(low));
  return <>
    <SearchField data-keep="skill" label="Search skills" place="Search skills, or paste a GitHub address" value={text} looking={looking || (!!q && !repos)} onText={type} />
    <div className="places">{places.map(s => <Pressed key={s.repo} on={repo === s.repo} title={s.about || undefined} onClick={() => read(s.repo)}>{nameOf(s.repo)}</Pressed>)}</div>
    {looking ? <LoadingCards>{repo === 'all' ? 'Reading the skills in every place' : `Reading the skills in ${repo}`}</LoadingCards>
      : down ? <EmptyState pic="globe" name="The skills could not be read" actions={[['Try again', 'retry', () => read(repo)], ...(repo === 'all' ? [] : [['Back to all', 'before', () => lookIn('all')] as [string, 'before', () => void]])]}>{down}</EmptyState>
        : <>
          {hits.length > 0 && <p className="quiet">RemAI reads the instructions of a skill and never runs scripts that come with it.</p>}
          {hits.map(s => <Skill key={s.repo + s.dir} s={s} have={d.skills.some((x: any) => x.name === s.name)} />)}
          {low && !repos ? <LoadingCards n={2}>{`Looking for ${q} on GitHub`}</LoadingCards>
            : low && repos!.length ? <>
              <h3>On GitHub</h3><p className="quiet">Anyone can publish there. Stars say how many people saved it, not that it is safe.</p>
              {repos!.map(r => <Entry key={r.repo} name={r.repo} about={[<Cut key="a" two>{r.about || ''}</Cut>, `${fmt.n(r.stars)} stars`]}><Button onClick={() => lookIn(r.repo)}>Look inside</Button></Entry>)}
            </> : !hits.length && (
              <EmptyState pic="book" name={low ? `No skill found for “${q}”` : 'There are no skills in this place'} actions={[['Make your own', 'plus', () => goTo({ tab: 'make', make: 'skill', wish: q })]]}>{reposDown || 'Try another word, or let a model on this PC write the skill with you.'}</EmptyState>
            )}
        </>}
  </>;
}
function Skill({ s, have }: { s: any; have: boolean }) {
  const id = s.repo + s.dir;
  return (
    <Entry name={s.name} about={[<Cut key="a" two>{s.about}</Cut>, `github.com/${s.repo}`, s.scripts && <small key="s" className="fit mid">Leans on scripts, so only the written part helps</small>].filter(Boolean)}>
      <Add id={id} have={have} doing="Adding" onClick={adder(id, s.name, 'is ready. The model reads it when a task fits.', () => remai.fetchSkill(s.repo, s.dir))} />
    </Entry>
  );
}
