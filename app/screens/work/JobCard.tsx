// The top of a job: what it is, how it went, what it did to the files, and what one can do with it.
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Answers, AskNote, Button, Crumbs, Mark, WaitLine } from '../../components';
import { tokensSaved } from '../../../lib/savings.js';
import { remai } from '../../state/api';
import { open, refreshList } from '../../state/chats';
import { clearError, fmt, listed, plural } from '../../state/format';
import { set, useApp, usePick } from '../../state/store';
import type { Chat, Job } from '../../state/types';
import { active, asksUser, go, projectName, STATEWORD, workOf } from '../../state/work';
import { ChangesPart } from './Changes';

const WENT: Record<string, string> = { used: 'used the result as it was', corrected: 'had to correct it', thrown_away: 'threw it away' };
const times = (n: number) => (n === 1 ? 'once' : `${n} times`);

/** The steps of a plan, and how each went. */
function Steps({ steps }: { steps: any[] }) {
  const word: Record<string, string> = { done: 'Done', failed: 'Did not work', running: 'Working on it', stopped: 'Stopped', todo: 'Not begun' };
  return (
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={i} className={s.state} title={word[s.state]}>
          {s.state === 'stopped' ? <Mark pic="close" /> : <Mark state={s.state} />}
          <span><b>{s.title}</b><small>{listed(s.commit && `commit ${s.commit}`, s.rounds > 1 && `${s.rounds} rounds`, s.attempts > 1 && `${s.attempts} attempts`, s.note)}</small></span>
        </li>
      ))}
    </ol>
  );
}
/** What is told about it, one line each. */
function told(j: Job): (string | false | undefined | null)[] {
  const saved = tokensSaved(j), by = j.byClaude, m = j.memory, r = j.rules;
  return [
    j.tidy && (j.tidy.problem ? `The formatter did not work: ${j.tidy.problem}` : j.tidy.files ? `The formatter tidied ${plural(j.tidy.files, 'file')}.` : 'The formatter found nothing to tidy.'),
    j.git && `It read ${j.git}.`,
    j.verdict && `Claude ${j.boss ? 'says it is done' : WENT[j.verdict.how]}${j.verdict.why ? `: ${j.verdict.why}` : '.'}`,
    saved != null && !active(j) && (saved >= 0 ? `About ${fmt.n(saved)} tokens saved for Claude.` : `It cost Claude about ${fmt.n(-saved)} tokens more than doing it itself.`),
    j.boss && `Claude gave this work${j.boss.back ? ` and sent it back ${times(j.boss.back)}` : ''}.`,
    by && (by.now ? 'Your Claude is doing this round.' : [by.rounds && `Claude did ${plural(by.rounds, 'round')} of this.`, by.why && `A local model took over, because ${by.why}.`].filter(Boolean).join(' ')),
    m && `It kept up to ${fmt.n(m.context)} tokens in mind.${m.onCard == null ? '' : m.onCard > 99 ? ' The whole model was on the graphics card.' : ` ${m.onCard}% of the model was on the graphics card, the rest in normal memory, which is slower.`}`,
    r && `${[r.count && `It was given ${plural(r.count, 'project rule')}`, r.topics.length && `${r.count ? 'and' : 'It was given'} ${r.topics.join(', ')}`].filter(Boolean).join(' ')}. ${r.problems.join(' ')}`
  ];
}
function Again({ id }: { id: string }) {
  const [problem, setProblem] = useState('');
  const again = async () => { try { const next = await remai.retryJob(id); await refreshList(); open(next); } catch (e) { setProblem(clearError(e)); } };
  return <Answers>{problem ? <p className="bad">{problem}</p> : <Button pic="retry" doing="Asking for it again" onClick={again}>Try again</Button>}</Answers>;
}
function Waits({ id, waits }: { id: string; waits: { why: string; files: string[] } }) {
  const [problem, setProblem] = useState('');
  const put = async () => { try { await remai.applyJob(id); await refreshList(); } catch (e) { setProblem(clearError(e)); } };
  return (
    <AskNote name="Its last work is not in the project" about={[`${waits.why} It is about ${waits.files.join(', ')}.`, problem && <p key="bad" className="bad">{problem}</p>].filter(Boolean)}>
      {!problem && <Button kind="primary" doing="Putting it in" onClick={put}>Put it into the project</Button>}
    </AskNote>
  );
}
/** The job a job came from, or that came after it. */
function Other({ words, id, title }: { words: string; id: string; title?: string }) {
  const it = useApp(s => s.list.find(x => x.id === id));
  if (!it && !title) return null;
  return <p className="from">{words} {it ? <Button kind="link" onClick={() => open(id)}>{title || it.title}</Button> : title}</p>;
}

export function JobCard({ chat }: { chat: Chat }) {
  const { list, stopping } = usePick('list', 'stopping'), id = chat.id, j = list.find(x => x.id === id)?.job;
  if (!j) return null;
  const on = active(j), asks = asksUser(j), steps: [string, () => void][] = [['Work', () => go('work')]];
  if (j.project) steps.push([projectName(j.project) || '', () => go(j.project!)], [j.thread, () => go(j.project!, j.thread)]);
  const facts = listed(workOf(j), j.model, j.parts > 1 && `${j.finished} of ${j.parts} ${j.tools ? 'steps' : 'parts'}`, j.attempt > 1 && `attempt ${j.attempt}`, j.round > 1 && `${on ? 'round' : 'rounds:'} ${j.round}`,
    j.read && `${fmt.n(j.read)} tokens read`, j.wrote && `${fmt.n(j.wrote)} written`, j.ms && fmt.s(j.ms));
  const lines: ReactNode[] = told(j).filter(Boolean).map((t, i) => <p key={i}>{t}</p>);
  return (
    <div className={`jobcard ${j.state}`}>
      <Crumbs steps={steps} />
      <p><b>{asks ? 'Waiting for an answer' : STATEWORD[j.state]}</b>{facts && ` · ${facts}`}</p>
      {(j.note || j.state === 'lost') && <p className="why">{j.note || 'What ran this job was closed or restarted before it was done. It is taken up again when Claude is opened, if that is within a day.'}</p>}
      {j.after && <Other words="Goes on from" id={j.after.id} title={j.after.title} />}
      {lines}
      {j.steps && <Steps steps={j.steps} />}
      {(j.doing || j.phase) && !(j.question && !j.question.answer) && <WaitLine>{j.doing || j.phase}</WaitLine>}
      {j.check && (
        <details className="checked">
          <summary className={j.check.ok ? 'good' : 'bad'}>{j.check.text.split('\n')[0]}{j.check.fixes ? ` It repaired its own work ${j.check.fixes === 1 ? 'once' : 'twice'}.` : ''}</summary>
          <pre>{j.check.text}</pre>
        </details>
      )}
      {j.doubts && <p className="why">Look at this yourself, it can make work seem done. {j.doubts.join(' ')}</p>}
      {on && j.change && <p>{!j.tools ? 'Nothing is in the files yet. The code shows up below while it is written.' : j.copy ? 'It works in a separate copy. The project gets the result when it is finished and fits.' : 'It works in the folder of the project.'}</p>}
      {on ? <Answers><Button pic="close" busy={stopping === id && 'Stopping'} onClick={() => { set({ stopping: id }); remai.stop(id); }}>Stop this job</Button></Answers>
        : j.retried ? <Other words="It was tried again in" id={j.retried} /> : j.state !== 'done' && <Again id={id} />}
      {j.waits && <Waits id={id} waits={j.waits} />}
      {j.changes && <ChangesPart changes={j.changes} undone={j.undone} name={id} undo={async () => { await remai.undoJob(id); await refreshList(); }}
        act={on || j.waits ? undefined : async (path, block, to) => { await remai.review(id, null, path, block, to); await refreshList(); }} />}
    </div>
  );
}
