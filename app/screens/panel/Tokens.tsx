// Every token of a reply, with how sure the model was.
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Pressed } from '../../components';
import { remai } from '../../state/api';
import { fmt } from '../../state/format';
import { usePick } from '../../state/store';
import type { Token } from '../../state/types';
import { Quiet } from './parts';

const PHASE = { t: 'Thinking', a: 'Answer', u: 'Asking for a tool', c: 'Control' };
const SOME = 200; // drawn together, so that a new token does not draw all before it again

// size: how many of them there are, because the list itself grows in place.
const Some = memo(({ tokens, from, size }: { tokens: Token[]; from: number; size: number }) => {
  let last = tokens.slice(0, from).findLast(t => t[1] !== 'c')?.[1];
  return tokens.slice(from, from + size).map(([text, phase, , p], k) => {
    const begins = phase !== 'c' && phase !== last;
    if (begins) last = phase;
    return (
      <Fragment key={from + k}>
        {begins && <h3>{PHASE[phase]}</h3>}
        <span className={`tok ${phase}`} data-i={from + k} style={p != null ? { '--doubt': (1 - p).toFixed(3) } as CSSProperties : undefined}>{phase === 'c' ? text.trim() || '¶' : text}</span>
      </Fragment>
    );
  });
});

function Odds({ token, i }: { token?: Token; i: number }) {
  if (!token) return <div className="odds"><Quiet>Point at a token to see how sure the model was, and what else it considered.</Quiet></div>;
  const [text, phase, ms, p, alts = []] = token, show = (s: string) => (s ? JSON.stringify(s).slice(1, -1).replace(/ /g, '␣') : '(control)');
  const all: [string, number][] = alts.some(a => a[0] === text) || p == null ? alts : [[text, p], ...alts];
  return (
    <div className="odds">
      <p>{`Token ${fmt.n(i + 1)} · ${PHASE[phase].toLowerCase()} · ${fmt.s(ms)}${p == null ? '' : ` · ${fmt.pct(p)} sure`}`}</p>
      <ol>{all.map(([alt, q], k) => <li key={k} className={alt === text ? 'picked' : undefined}><code>{show(alt)}</code><span className="track"><i style={{ width: `${q * 100}%` }} /></span><b>{q < 0.001 ? '<0.1%' : fmt.pct(q)}</b></li>)}</ol>
    </div>
  );
}
/** Jobs leave the odds out unless the user wants to see them. */
function OddsSwitch() {
  const [on, setOn] = useState(false);
  useEffect(() => { remai.settings({}).then(s => setOn(!!s.jobOdds)); }, []);
  return <Pressed on={on} onClick={async () => { await remai.settings({ jobOdds: !on }); setOn(!on); }}>{on ? 'Recorded from the next job on. Stop that' : 'Record it from the next job on'}</Pressed>;
}
export function Tokens({ live }: { live: boolean }) {
  const { trace } = usePick('trace', 'traceTick'), [at, setAt] = useState(-1), flow = useRef<HTMLDivElement>(null), end = useRef(true), tokens = trace?.tokens, n = tokens?.length || 0;
  useLayoutEffect(() => { if (live && end.current && flow.current) flow.current.scrollTop = flow.current.scrollHeight; }, [n, live]);
  if (!tokens || !n) return <Quiet>{trace ? 'Waiting for the first token.' : 'Send a message to see every token the model writes.'}</Quiet>;
  const bare = trace.request && !trace.request.logprobs, few = !bare && trace.request && !trace.request.top_logprobs;
  return <>
    <Quiet>{bare ? 'Every piece in the order it was written. How sure the model was is not recorded for work from Claude, because that takes time and space.'
      : `Every token in the order it was written. The stronger the colour, the less sure the model was.${few ? ' What else it considered is only recorded while this page is open, because it makes the model slower.' : ''}`}</Quiet>
    {bare && <OddsSwitch />}
    <div className="flow" ref={flow} onScroll={e => { const f = e.currentTarget; end.current = f.scrollHeight - f.scrollTop - f.clientHeight < 40; }}
      onMouseOver={e => { const t = (e.target as Element).closest<HTMLElement>('.tok'); if (t) setAt(+t.dataset.i!); }}>
      {Array.from({ length: Math.ceil(n / SOME) }, (_, k) => <Some key={k} tokens={tokens} from={k * SOME} size={Math.min(SOME, n - k * SOME)} />)}
    </div>
    {!bare && <Odds token={tokens[at]} i={at} />}
  </>;
}
