// At the bottom of a running job, where one types in a chat: what it asks, or a word to it.
import { useState } from 'react';
import { Answers, AskNote, Button, TextField } from '../../components';
import { remai } from '../../state/api';
import { fromClaude } from '../../state/chats';
import { useApp } from '../../state/store';
import { active, asksUser } from '../../state/work';

/** Text for a job that is running. It hears it before its next step. */
function Say({ id, hint }: { id: string; hint: string }) {
  const [text, setText] = useState(''), [sent, setSent] = useState(false);
  const say = async () => { if (!text.trim()) return; setText(''); await remai.sayToJob(id, text.trim()); setSent(true); };
  return (
    <form className="say" onSubmit={e => { e.preventDefault(); say(); }}>
      <TextField label={hint} place={sent ? 'Sent. It reads this before its next step' : hint} raised small value={text} onText={setText} />
      <Button type="submit">Send</Button>
    </form>
  );
}
function Question({ id, q }: { id: string; q: any }) {
  return (
    <AskNote className="question" name={q.text}>
      <Answers>
        {(q.options || []).map((o: string) => <Button key={o} doing="Sending" onClick={() => remai.sayToJob(id, o)}>{o}</Button>)}
        {!q.user && <Say id={id} hint="Your answer" />}
      </Answers>
      <small>{q.user ? 'Only you can answer this, not Claude. Without an answer it goes on without the command after half an hour.' : 'Claude can answer as well. Without an answer it goes on by itself after half an hour.'}</small>
    </AskNote>
  );
}
export function Talk() {
  const id = useApp(s => (s.chat && fromClaude(s) ? s.chat.id : null)), job = useApp(s => s.list.find(x => x.id === id)?.job), on = !!id && !!job && active(job);
  return (
    <div id="talk" hidden={!on}>
      {on && (asksUser(job) ? <Question key={job.question.text} id={id} q={job.question} /> : <Say key={id} id={id} hint="Tell it something while it works" />)}
    </div>
  );
}
