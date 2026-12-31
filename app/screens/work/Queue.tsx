// The queue: what runs on the graphics card, what waits for it and in which order, and what did not work.
// Jobs of every Claude session stand in one line.
import { useEffect, useState, type ReactNode } from 'react';
import { Answers, AskNote, Button, EmptyState, Entry, IconButton, RemoveButton, SettingRow, Toggle, Window, type IconName } from '../../components';
import { remai } from '../../state/api';
import { open, refreshList } from '../../state/chats';
import { clearError, listed, plural, when } from '../../state/format';
import { get, set, usePick } from '../../state/store';
import type { Row, Time } from '../../state/types';
import { STATEWORD, TIMED, timesOf } from '../../state/work';
import { JobRow } from './rows';

function PauseButton({ kind = 'chip' }: { kind?: 'chip' | 'primary' }) {
  const { paused } = usePick('paused');
  return <Button kind={kind} data-k="pause" pic={paused ? 'play' : 'pause'} onClick={async () => { await remai.pauseQueue(!paused); await refreshList(); }}>{paused ? 'Go on' : 'Pause'}</Button>;
}
/** Shown wherever jobs stand, because a line that does not move looks like a fault. */
export const PausedNote = () => <AskNote className="standing" name="Jobs are paused" about="What was running stops after its next step, and nothing new begins. Your own chats go on."><PauseButton kind="primary" /></AskNote>;

const attempt = async (fn: () => Promise<unknown>) => {
  set({ problem: '' });
  try { await fn(); } catch (e) { set({ problem: clearError(e) }); }
  await refreshList();
};
function Press({ pic, words, c, off, fn }: { pic: IconName; words: string; c: Row; off?: boolean; fn: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return <IconButton act={pic} label={`${words}: ${c.title}`} disabled={off || busy} onClick={async () => { setBusy(true); await attempt(fn); setBusy(false); }} />;
}
const Stop = ({ c }: { c: Row }) => <Press pic="close" words="Stop" c={c} fn={() => remai.stop(c.id)} />;
const Line = ({ c, children }: { c: Row; children: ReactNode }) => <div className="queued"><JobRow c={c} withProject />{children}</div>;
const Part = ({ name, className = '', children }: { name: string; className?: string; children: ReactNode }) => <section className={`now ${className}`.trim()}><h3>{name}</h3>{children}</section>;

export function QueuePage() {
  const { list, order, paused, times, problem, loaded } = usePick('list', 'order', 'paused', 'times', 'problem', 'loaded'), jobs = list.filter(c => c.job);
  const place = (c: Row) => { const at = order.indexOf(c.id); return at < 0 ? 1e9 : at; }, running = jobs.filter(c => c.job!.state === 'running');
  const waiting = jobs.filter(c => c.job!.state === 'waiting').sort((a, b) => place(a) - place(b) || a.job!.startedAt - b.job!.startedAt), move = (c: Row, before?: Row) => () => remai.moveJob(c.id, before?.id);
  const broken = jobs.filter(c => /failed|stopped|lost/.test(c.job!.state) && !c.job!.retried && Date.now() - c.updatedAt < 3 * 864e5).slice(0, 20);
  return <>
    <header>
      <div className="headline"><h2>Queue</h2><Answers>{!paused && <PauseButton />}<Button pic="sliders" onClick={() => set({ queueSettings: true })}>Settings</Button></Answers></div>
      <p className="quiet">One job uses the graphics card at a time. Your own chats go before all of them.</p>
      {problem && <p className="bad">{problem}</p>}
    </header>
    {paused && <PausedNote />}
    {running.length > 0 && <Part name="Now">{running.map(c => <Line key={c.id} c={c}><Stop c={c} /></Line>)}</Part>}
    {waiting.length > 0 && <Part name={`Waiting, ${plural(waiting.length, 'job')}`}>{waiting.map((c, i) => (
      <Line key={c.id} c={c}>
        <Press pic="first" words="Do this first" c={c} off={!i} fn={move(c, waiting[0])} />
        <Press pic="up" words="Do this earlier" c={c} off={!i} fn={move(c, waiting[i - 1])} />
        <Press pic="down" words="Do this later" c={c} off={i === waiting.length - 1} fn={move(c, waiting[i + 2])} />
        <Stop c={c} />
      </Line>
    ))}</Part>}
    {!running.length && !waiting.length && <EmptyState pic="tray" name="Nothing is waiting">{loaded ? 'Jobs from Claude and work you start in a project, one after another. You can change their order.' : 'Reading your work'}</EmptyState>}
    {broken.length > 0 && <Part name="Did not work">{broken.map(c => <Line key={c.id} c={c}><Again c={c} /></Line>)}</Part>}
    {times.length > 0 && (
      <Part name="At set times" className="times">
        <p className="quiet">It runs without the app open, as long as you are signed in to Windows. Claude is told the next time you write to it in that project.</p>
        {times.map(t => <TimeRow key={t.id} t={t} />)}
      </Part>
    )}
  </>;
}
function Again({ c }: { c: Row }) {
  const [busy, setBusy] = useState(false);
  return <Button pic="retry" label={`Try again: ${c.title}`} disabled={busy} onClick={async () => { setBusy(true); await attempt(() => remai.retryJob(c.id)); setBusy(false); }}>Try again</Button>;
}

/** Work at a set time. own: on the page of its project, which need not be named then. */
export function TimeRow({ t, own }: { t: Time; own?: boolean }) {
  const { projects, list } = usePick('projects', 'list'), [problem, setProblem] = useState(''), l = t.last;
  const project = projects.find(p => p.id === t.project), job = l?.job && list.find(c => c.id === l.job)?.job;
  const last = l && (l.error ? `Did not start ${when(l.at)}: ${l.error}` : !l.nothing ? `Last ${when(l.at)}` : t.what === 'claude' ? `Claude had nothing ${when(l.at)}${l.why ? `: ${l.why}` : ''}` : `Nothing was new ${when(l.at)}`);
  const change = async (fn: () => Promise<unknown>) => { setProblem(''); try { await fn(); } catch (e) { setProblem(clearError(e)); throw e; } await refreshList(); };
  return (
    <Entry className={t.off ? 'off' : ''} name={t.title} about={[
      listed(t.off && 'Off', timesOf(t), !own && (project?.name || 'a project that was removed'), TIMED[t.what], t.wake && 'wakes the PC'),
      l && <small key="last" className={l.error ? 'bad' : undefined}>{last}{job && <>: <Button kind="link" onClick={() => open(l.job)}>{`${STATEWORD[job.state]}, look at it`}</Button></>}</small>,
      problem && <small key="bad" className="bad">{problem}</small>
    ].filter(Boolean)}>
      <span className="end">
        <Toggle on={!t.off} label={`Run ${t.title} at its times`} onChange={on => change(() => remai.turnTime(t.id, on))} />
        <Button doing="Starting" onClick={async () => { try { await remai.runTime(t.id); } catch { /* the row says why */ } await refreshList(); }}>Do it now</Button>
        <IconButton act="edit" label={`Change ${t.title}`} onClick={() => set({ giving: { time: t } })} />
        <RemoveButton label={`Remove ${t.title}`} onRemove={() => change(() => remai.removeTime(t.id)).catch(() => {})} />
      </span>
    </Entry>
  );
}

/* ---------- Its settings: the messages of Windows ---------- */
const TELLS = [
  ['asks', 'A job or chat waits for you', 'It has a question, or needs your yes.'],
  ['failed', 'Something did not work', 'A job that failed.'],
  ['done', 'Something long is done', 'Jobs of more than two minutes, together when the line is empty, and slow answers in your chats.']
];
export function QueueSettings() {
  const { queueSettings, defaults } = usePick('queueSettings', 'defaults'), [rules, setRules] = useState<string[]>([]);
  useEffect(() => { if (queueSettings) remai.codeRules().then(setRules); }, [queueSettings]);
  const lazy = (on: boolean) => { set(s => ({ defaults: { ...s.defaults, lazy: on } })); remai.settings({ lazy: on }); };
  const change = (k: string, on: boolean) => { const tell = { ...get().defaults.tell, [k]: on }; set(s => ({ defaults: { ...s.defaults, tell } })); remai.settings({ tell }); };
  return (
    <Window id="queue-settings" label="Settings of the queue" name="Settings" about="Queue" open={queueSettings} onClose={() => set({ queueSettings: false })}>
      <div className="scroll">
        <h3>Messages from Windows</h3><p className="quiet">While RemAI is open, but not in front.</p>
        <div className="settings">{TELLS.map(([k, name, about]) => <SettingRow key={k} name={name} about={about}><Toggle on={defaults.tell?.[k] !== false} label={name} onChange={on => change(k, on)} /></SettingRow>)}</div>
        <h3>Jobs that write code</h3><p className="quiet">A short form of Ponytail's rules. In a chat, /ponytail does the same.</p>
        <div className="settings"><SettingRow className="code-rules" name="Write the least code that does the task" about={rules.map(r => <small key={r}>{r}</small>)}><Toggle on={defaults.lazy !== false} label="Write the least code that does the task" onChange={lazy} /></SettingRow></div>
      </div>
    </Window>
  );
}
