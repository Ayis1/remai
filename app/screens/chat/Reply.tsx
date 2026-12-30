import { speedName, speedOf } from '../frame/Speed';
import { memo } from 'react';
import { Button, CopyButton, IconButton, WaitLine } from '../../components';
import { remai } from '../../state/api';
import { begin, fromClaude, send } from '../../state/chats';
import { fmt, listed, namesOf } from '../../state/format';
import { CLAUDE, options } from '../../state/models';
import { inspect, panelOpen, showPanel } from '../../state/panel';
import { get, set, useApp, useLive } from '../../state/store';
import type { Message } from '../../state/types';
import { beingWritten, partsOf } from './calls';
import { Parts, running } from './Steps';

/** What the reply says about itself when it is over. */
function noteOf(m: Message) {
  if (m.error) return m.error;
  if (m.stopped) return 'Stopped.';
  if (m.cut) return 'The reply reached its length limit.';
  if (m.enough && m.content) return 'It reached its limit for thinking, and answered from its thoughts so far.';
  if (!m.content) return 'The model gave no answer.';
  return m.left ? `${m.left} connector tools were left out, because they do not fit in its memory. Switch off a connector you do not need.` : '';
}
/** What it is doing while no words come. */
function Waiting({ m, kind, status }: { m: Message; kind?: string; status?: string }) {
  const ready = useApp(s => s.models.find(x => x.name === m.model)?.loaded), speed = useApp(s => (m.crowd?.at ? speedName(m.crowd.at) : speedOf(s.defaults).name));
  // Thinking and running tools show their own light, and a question waits for the reader.
  const hidden = /^(thinking|writing)$/.test(kind || '') || (kind === 'tool' && /asking|running/.test(status || ''));
  const slow = m.crowd?.easy ? `. It goes slowly, because Speed is set to ${speed}` : m.crowd ? `. It is slow, because ${namesOf(m.crowd.names)} ${m.crowd.names.length > 1 ? 'hold' : 'holds'} ${m.crowd.gb} GB of the graphics card` : '';
  return (
    <WaitLine as="div" hidden={hidden} time={kind === 'text' ? '' : running(m)}>
      {m.waiting ? 'Waiting for a job from Claude to finish' : kind === 'text' ? '' : m.model === CLAUDE ? 'Claude is thinking' : `${m.crowd?.read ? `Reading, ${fmt.pct(m.crowd.read.done / m.crowd.read.all)} of ${fmt.n(m.crowd.read.all)} tokens` : ready ? 'Reading' : `Loading ${m.model}`}${slow}`}
    </WaitLine>
  );
}
interface Props { message: Message; writing?: boolean; last?: boolean }
// The reply that is written now grows in place, so it is drawn at every beat. It stays the same one when it is done: what was opened in it stays open.
export const Reply = memo(({ message: m, writing, last }: Props) => {
  useLive(s => (writing ? s.tick : 0));
  const seen = useApp(s => panelOpen(s) && !!s.replyId && s.replyId === m.id), watched = useApp(fromClaude), left = useApp(s => !!s.chat?.left);
  const list = writing ? [...partsOf(m), ...beingWritten(m)] : partsOf(m), end = list.at(-1), st = m.stats, note = writing ? '' : noteOf(m);
  const speed = st?.perSecond ?? (m.seconds ? m.tokens / m.seconds : null);
  const retry = async () => { if (get().model) begin(await remai.retry({ ...options(), id: get().id, ...(m.plan ? { plan: true } : {}) })); };
  return (
    <div className={`reply${writing ? ' live' : ''}${seen ? ' seen' : ''}`}>
      <Parts list={list} message={m} writing={writing} />
      {writing && <Waiting m={m} kind={end?.kind} status={end?.status} />}
      {note && <div className={`note${m.error ? ' bad' : ''}`}>{note}</div>}
      {!writing && last && !left && m.plan && m.content && !m.error && !m.stopped && (
        <div className="ahead">
          <Button kind="primary" onClick={() => { set({ plan: false }); send('Go ahead with the plan.'); }}>Go ahead</Button>
          <small>Nothing was changed yet. Or write below what should be different.</small>
        </div>
      )}
      <div className="actions">
        <CopyButton text={() => m.content} />
        {!watched && <IconButton act="retry" label="Answer again with the chosen model" onClick={retry} />}
        <IconButton act="look" label="Look behind this reply" onClick={() => { showPanel(true); inspect(m); }} />
        <span>{listed(m.model, speed && `${fmt.speed(speed)} tokens/s`, st?.tokens != null && `${fmt.n(st.tokens)} tokens`, st && fmt.s(st.totalMs))}</span>
      </div>
    </div>
  );
});
