// The pages without a chat: all work from Claude, a project, one of its threads, and the queue.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Answers, AskNote, Button, Crumbs, EmptyState, Entry, Icon, IconButton, LoadingCards, TextField } from '../../components';
import { remai } from '../../state/api';
import { newChat } from '../../state/chats';
import { clearError, fmt, group, plural, when } from '../../state/format';
import { pickClaude } from '../../state/models';
import { get, set, usePick } from '../../state/store';
import type { Project, Row } from '../../state/types';
import { active, chatsOf, go, loadProjects, openSettings, passes, threadsOf } from '../../state/work';
import { Markdown } from '../chat/Markdown';
import { ThreadCode } from './Changes';
import { ConnectCard } from './Claude';
import { ChatLine, JobRow, TalkLine, Totals, writeTo } from './rows';
import { PausedNote, QueuePage, TimeRow } from './Queue';

/* ---------- Older work stands on pages of its own ---------- */
const PAGE = 20;
function Pager({ at, pages, all }: { at: number; pages: number; all: number }) {
  const to = (page: number) => set(s => ({ page, shown: { n: s.shown.n + 1, at: 'top' } }));
  const arrow = (cls: string, name: string, n: number) => <IconButton act="down" className={cls} label={name} disabled={n < 0 || n >= pages} onClick={() => to(n)} />;
  // The first, the last and those around the open one.
  const shown = Array.from({ length: pages }, (_, n) => n).filter(n => !n || n === pages - 1 || Math.abs(n - at) <= 1 || (at < 3 && n < 4) || (at > pages - 4 && n > pages - 5));
  return (
    <nav className="pager" aria-label="Pages">
      <div>
        {arrow('before', 'Newer work', at - 1)}
        {shown.map((n, i) => (
          <Fragment key={n}>
            {n > (shown[i - 1] ?? -1) + 1 && <i>…</i>}
            <Button kind="bare" className="num" label={`Page ${n + 1}`} aria-current={n === at ? 'page' : undefined} onClick={() => to(n)}>{fmt.n(n + 1)}</Button>
          </Fragment>
        ))}
        {arrow('after', 'Older work', at + 1)}
      </div>
      <small>{fmt.n(at * PAGE + 1)} to {fmt.n(Math.min(all, (at + 1) * PAGE))} of {fmt.n(all)}</small>
    </nav>
  );
}
/** What is over, day by day. */
function Past({ jobs, withProject }: { jobs: Row[]; withProject: boolean }) {
  const { page } = usePick('page'), pages = Math.ceil(jobs.length / PAGE), at = Math.max(0, Math.min(page, pages - 1)), days = new Map<string, Row[]>();
  for (const c of jobs.slice(at * PAGE, (at + 1) * PAGE)) { const g = group(c.updatedAt); days.set(g, [...days.get(g) || [], c]); }
  return <>
    {[...days].map(([day, its]) => <section key={day}><h3>{day}</h3>{its.map(c => <JobRow key={c.id} c={c} withProject={withProject} />)}</section>)}
    {pages > 1 && <Pager at={at} pages={pages} all={jobs.length} />}
  </>;
}
function Now({ jobs, withProject = false }: { jobs: Row[]; withProject?: boolean }) {
  const running = jobs.filter(c => active(c.job!)).sort((a, b) => +(b.job!.state === 'running') - +(a.job!.state === 'running') || a.job!.startedAt - b.job!.startedAt);
  return running.length > 0 && <section className="now"><h3>Now</h3>{running.map(c => <JobRow key={c.id} c={c} withProject={withProject} />)}</section>;
}
function Head({ children }: { children: ReactNode }) {
  const { problem } = usePick('problem');
  return <header>{children}{problem && <p className="bad">{problem}</p>}</header>;
}
const past = (jobs: Row[]) => jobs.filter(c => !active(c.job!));
const Paused = ({ jobs }: { jobs: Row[] }) => usePick('paused').paused && jobs.some(c => active(c.job!)) && <PausedNote />;

/* ---------- All work, and one thread ---------- */
function WorkPage() {
  const { list, loaded } = usePick('list', 'loaded'), jobs = list.filter(c => c.job);
  return <>
    <Head>
      <h2>Work from Claude</h2>
      {!loaded ? <LoadingCards n={3}>Reading your work</LoadingCards>
        : !jobs.length && <EmptyState pic="folder" name="No work yet">When Claude hands a job to this PC, it shows up by itself: what it asked for, which model did it, how it went and what came back.</EmptyState>}
    </Head>
    {jobs.length > 0 && <Totals jobs={jobs} />}
    <Paused jobs={jobs} />
    <Now jobs={jobs} withProject />
    <Past jobs={past(jobs)} withProject />
  </>;
}
function ThreadPage({ p, thread }: { p: Project; thread: string }) {
  const { list } = usePick('list'), jobs = list.filter(c => c.job?.project === p.id && c.job.thread === thread);
  return <>
    <Head><Crumbs steps={[['Work', () => go('work')], [p.name, () => go(p.id)]]} last={thread} /><h2>{thread}</h2></Head>
    {jobs.length > 0 && <Totals jobs={jobs} />}
    <Paused jobs={jobs} />
    <Now jobs={jobs} />
    <ThreadCode jobs={jobs} name={`${p.id}/${thread}`} />
    <Past jobs={past(jobs)} withProject={false} />
  </>;
}

/* ---------- A project ---------- */
const needsLook = (p: Project) => (p.checks || []).some(c => c.state === 'asked');
/** A command Claude asks for holds its work up, so it stands on the page itself. */
function AskedChecks({ p }: { p: Project }) {
  const answer = (command: string, state: string) => async () => { await remai.setCheck(p.id, command, state); loadProjects(); };
  return <>{(p.checks || []).filter(c => c.state === 'asked').map(c => (
    <AskNote key={c.command} name="Claude asks to run a check" about={[<code key="c">{c.command}</code>, 'It runs after a model changed files, with your rights in this folder.']}>
      <Button kind="edged" onClick={answer(c.command, 'no')}>No</Button><Button kind="primary" onClick={answer(c.command, 'yes')}>Allow</Button>
    </AskNote>
  ))}</>;
}
/** Corrections that keep coming back, to be made a rule. */
function Lessons({ p }: { p: Project }) {
  const { lessons, list } = usePick('lessons', 'list');
  const look = () => remai.lessons(p.id).then(l => set(s => (JSON.stringify(s.lessons[p.id]) === JSON.stringify(l) ? {} : { lessons: { ...s.lessons, [p.id]: l } }))).catch(e => console.error(e));
  useEffect(() => { look(); }, [p, list]);
  return <>{(lessons[p.id] || []).map(g => <Lesson key={g.ids[0]} p={p} g={g} then={look} />)}</>;
}
function Lesson({ p, g, then }: { p: Project; g: { ids: string[]; whys: string[] }; then: () => unknown }) {
  const [rule, setRule] = useState(g.whys[0]), [problem, setProblem] = useState('');
  const end = async (text: string) => { try { await remai.settleLesson(p.id, g.ids, text); await then(); } catch (e) { setProblem(clearError(e)); } };
  return (
    <AskNote className="lesson" name={`Claude corrected the same thing ${g.ids.length} times`} about={[
      g.whys.slice(0, 3).join(' '), <TextField key="rule" label="The rule" rows={2} small value={rule} onText={setRule} />,
      <Answers key="do"><Button kind="primary" doing="Saving" onClick={() => (rule.trim() ? end(rule.trim()) : undefined)}>Make it a rule</Button><Button kind="edged" doing="Saving" onClick={() => end('')}>No rule</Button></Answers>,
      'As a rule, every model in this project is told. Write it as what has to be done.'
    ]}>{problem && <p className="bad">{problem}</p>}</AskNote>
  );
}
/** The project in Claude Desktop that works in the same folder. */
function Leads({ p }: { p: Project }) {
  const lead = p.talks?.find(t => t.lead), only = p.talk && (p.talks?.find(t => t.id === p.talk)?.title || 'one conversation');
  const about = !p.hears ? 'Connect Claude above, so that it gets what you write to it here.' : only ? `What you write to Claude here goes only to “${only}”.`
    : p.talks?.some(t => t.lead && t.open) ? 'What you write to Claude here is passed on to its main chat.' : 'What you write to Claude here is passed on to its main chat, when one of its threads is open on this PC.';
  return (
    <section className="leads">
      <Entry name={`Claude project: ${p.leads.name}`} about={about}>
        {only && <Button onClick={async () => { await remai.setTalk(p.id, ''); loadProjects(); }}>Send to the main chat</Button>}
        {lead && <Button kind="primary" pic="chat" onClick={() => writeTo(p, lead.id)}>Write to it</Button>}
        <Button label={`Open ${p.leads.name} in Claude`} onClick={() => remai.openLeads(p.id)}>Open in Claude</Button>
      </Entry>
    </section>
  );
}
function LeftOff({ p, hand }: { p: Project; hand: { text: string; at: number } }) {
  return (
    <section>
      <details className="details entry hand">
        <summary>Where Claude left off, {when(hand.at)}</summary><small>Every chat about this project starts from it.</small>
        <div className="md"><Markdown text={hand.text} /></div>
        <Button onClick={async () => { await remai.leaveHandover(p.id, ''); set({ hand: null }); }}>Remove</Button>
      </details>
    </section>
  );
}
function WorkThread({ p, name, jobs }: { p: Project; name: string; jobs: Row[] }) {
  const { folded } = usePick('folded'), key = p.id + name, open = !folded.has(key);
  const flip = () => set(s => { const next = new Set(s.folded); if (open) next.add(key); else next.delete(key); return { folded: next }; });
  return (
    <details className="workthread" data-name={name} open={open}>
      <summary onClick={e => { e.preventDefault(); flip(); }}>
        <Icon name="down" /><b title="Open this thread" onClick={e => { e.preventDefault(); e.stopPropagation(); go(p.id, name); }}>{name}</b>
        <small>{`${plural(jobs.length, 'job')} · ${fmt.n(jobs.reduce((n, c) => n + (c.job!.read || 0), 0))} tokens read · ${when(jobs[0].updatedAt)}`}</small>
      </summary>
      {past(jobs).map(c => <JobRow key={c.id} c={c} />)}
    </details>
  );
}
function ProjectPage({ p }: { p: Project }) {
  const { list, note, times, hand } = usePick('list', 'note', 'times', 'hand'), jobs = list.filter(c => c.job?.project === p.id), chats = chatsOf(list, p.id), own = times.filter(t => t.project === p.id);
  const talks = p.hears ? (p.talks || []).filter(t => !t.lead && (t.open && t.hears) || t.id === p.talk) : [];
  useEffect(() => { if (!p.hears) return; const t = setInterval(loadProjects, 10000); return () => clearInterval(t); }, [p.hears]); // whether they are at work changes
  return <>
    <Head>
      <Crumbs steps={[['Work', () => go('work')]]} last={p.name} /><h2>{p.name}</h2><p className="quiet">{p.folder}</p>
      <Answers>
        <Button pic="chat" onClick={() => newChat(p.id)}>New chat</Button>
        <Button pic="share" title={`Claude answers in a chat here, on your Claude plan${p.leads ? `, and not in your Claude project ${p.leads.name}` : ''}`} onClick={() => { newChat(p.id); pickClaude(); }}>Ask Claude</Button>
        <Button pic="play" onClick={() => set({ giving: { project: p.id } })}>Start or schedule work</Button>
        <Button pic="sliders" className="to-settings" title={needsLook(p) ? 'Claude asks to run a check' : undefined} onClick={() => openSettings(p)}>Settings{needsLook(p) && <i className="dot" />}</Button>
      </Answers>
      {(!p.linked || !p.hears) && <ConnectCard p={p} />}
      {note && <p className="quiet linked">{note}</p>}
    </Head>
    {jobs.length > 0 && <Totals jobs={jobs} />}
    <Paused jobs={jobs} />
    <AskedChecks p={p} />
    <Lessons p={p} />
    {p.leads && <Leads p={p} />}
    {talks.length > 0 && <section className="talks"><h3>Conversations in Claude</h3>{talks.map(t => <TalkLine key={t.id} t={t} p={p} />)}</section>}
    <h3 className="work-head">Work</h3>
    <Now jobs={jobs} />
    {own.length > 0 && <section className="times"><h3>At set times</h3>{own.map(t => <TimeRow key={t.id} t={t} own />)}</section>}
    {hand && <LeftOff p={p} hand={hand} />}
    {chats.length > 0 && <section><h3>Your chats</h3>{chats.slice(0, 30).map(c => <ChatLine key={c.id} c={c} />)}</section>}
    {threadsOf(jobs).map(t => <WorkThread key={t.name} p={p} {...t} />)}
    {!jobs.length && !chats.length && <EmptyState pic="folder" name="No work yet">{p.linked ? 'Start a chat or some work, or ask Claude in this project to hand something to RemAI.' : 'Start a chat or some work, or connect Claude with the button above.'}</EmptyState>}
  </>;
}

export function Pages() {
  const { chat, place, thread, projects, shown } = usePick('chat', 'place', 'thread', 'projects', 'shown'), box = useRef<HTMLDivElement>(null), on = !chat && !!place, p = projects.find(p => p.id === place);
  useLayoutEffect(() => { if (shown.at === 'top' && !get().chat) box.current!.scrollTop = 0; }, [shown]);
  return (
    <div id="page" ref={box} hidden={!on} className={p && thread ? 'wide' : undefined}>
      <div key={`${place}/${thread}`}>{on && (place === 'queue' ? <QueuePage /> : p && thread ? <ThreadPage p={p} thread={thread} /> : p ? <ProjectPage key={p.id} p={p} /> : <WorkPage />)}</div>
    </div>
  );
}
