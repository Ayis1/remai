// The rows of the pages with work: a job, a chat, and what they took together.
import { useEffect, useState } from 'react';
import { Bar, Mark } from '../../components';
import { tokensSaved } from '../../../lib/savings.js';
import { newChat, open } from '../../state/chats';
import { fmt, listed, plural, when } from '../../state/format';
import { focusInput, pickTalk } from '../../state/models';
import { get, useApp } from '../../state/store';
import type { Job, Project, Row, Talk } from '../../state/types';
import { active, asksUser, plusMinus, projectName, standing, STATEWORD, workOf } from '../../state/work';

function aboutJob(j: Job, withProject?: boolean) {
  const files = j.changes?.length ? `Changed ${plural(j.changes.length, 'file')} ${plusMinus(j.changes).join(' ')}` : active(j) ? 'Changes files' : 'Changed no files';
  const verdict: Record<string, string> = { corrected: 'Corrected by Claude', thrown_away: 'Thrown away by Claude' };
  return listed(withProject && [projectName(j.project), j.thread].filter(Boolean).join(' › '), j.was, verdict[j.verdict?.how ?? ''], j.change ? (j.undone ? 'Undone' : files) : workOf(j), j.model, !j.changes?.length && j.files && plural(j.files, 'file'));
}
function Running({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t); }, []);
  return <>{fmt.s(Math.max(1000, Math.floor((Date.now() - since) / 1000) * 1000)).replace('.0', '')}</>;
}
export function JobRow({ c, withProject }: { c: Row; withProject?: boolean }) {
  const j = c.job!, paused = useApp(s => s.paused), on = active(j);
  const state = !on ? (j.state === 'done' ? `${fmt.n(j.read)} tokens read` : STATEWORD[j.state]) : j.state === 'waiting' ? (paused ? 'Paused' : STATEWORD.waiting)
    : asksUser(j) ? 'Has a question' : j.parts > 1 ? `${j.tools ? 'Step' : 'Part'} ${Math.min(j.finished + 1, j.parts)} of ${j.parts}` : 'Working';
  return (
    <button className={`job ${j.state}`} title={j.note || ''} onClick={() => open(c.id)}>
      <Mark title={STATEWORD[j.state]} {...(j.state === 'stopped' ? { pic: 'close' } : { state: j.state === 'lost' ? 'failed' : j.state })} />
      <span className="about"><b>{c.title}</b><small>{aboutJob(j, withProject)}</small>{on && j.parts > 1 && <Bar label="How far it is" value={j.finished} max={j.parts} />}</span>
      <span className="end"><span className="state">{state}</span><time>{!on ? when(c.updatedAt) : j.state === 'running' && <Running since={j.startedAt} />}</time></span>
    </button>
  );
}
export function ChatLine({ c }: { c: Row }) {
  const projects = useApp(s => s.projects);
  return (
    <button className="job done" onClick={() => open(c.id)}>
      <Mark state="done" pic="chat" />
      <span className="about"><b>{c.title}</b><small>{standing(c, projects)?.[0] || 'Only on this PC'}</small></span>
      <span className="end"><time>{when(c.updatedAt)}</time></span>
    </button>
  );
}
/** Opens the chat to a conversation in Claude, or a new one. */
export async function writeTo(p: Project, id: string) { const was = get().list.find(c => c.to === id && c.project === p.id); if (was) await open(was.id); else await newChat(p.id); pickTalk(id); focusInput(); }
/** A conversation of Claude Code that is open in the project. A press goes on with the chat to it, or starts one. */
export function TalkLine({ t, p }: { t: Talk; p: Project }) {
  const go = () => writeTo(p, t.id);
  return (
    <button className="job talk" title="Write to it from here. Its answer comes back here." onClick={go}>
      <Mark state={t.busy ? 'running' : ''} pic={t.busy ? undefined : 'chat'} />
      <span className="about"><b>{t.title}</b><small>{!t.open ? 'Not open in Claude now' : t.busy ? 'At work now' : 'Open now'}</small></span>
    </button>
  );
}
export function Totals({ jobs }: { jobs: Row[] }) {
  const sum = (k: string) => jobs.reduce((n, c) => n + (c.job![k] || 0), 0), counted = jobs.map(c => tokensSaved(c.job)).filter((n): n is number => n != null), all = counted.reduce((n, x) => n + x, 0);
  const some = counted.length < jobs.length ? ` in ${fmt.n(counted.length)} of ${fmt.n(jobs.length)} jobs` : '';
  const rows = [
    [jobs.length === 1 ? 'job from Claude' : 'jobs from Claude', fmt.n(jobs.length)],
    ...(counted.length ? [[`tokens saved for Claude${some}, estimated`, `${all < 0 ? '−' : ''}${fmt.n(Math.abs(all))}`], ['tokens read and written', fmt.n(sum('read') + sum('wrote'))]]
      : [['tokens read', fmt.n(sum('read'))], ['tokens written', fmt.n(sum('wrote'))]]),
    ['time the model worked', fmt.s(sum('ms'))]
  ];
  return <dl className="totals" title="An estimate: what Claude would have read and written itself, less what it wrote to ask, what it read of the answers, and what it had to do again">{rows.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{v}</dd>])}</dl>;
}
