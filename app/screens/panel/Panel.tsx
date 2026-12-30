// The panel on the right: what the model and the PC are doing.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonGroup } from '../../components';
import { remai } from '../../state/api';
import { keepView, panelOf, panelOpen, panelTab } from '../../state/panel';
import { useApp, usePick } from '../../state/store';
import { Network } from './Network';
import { Quiet, Section } from './parts';
import { Stats, ThreadStats } from './Stats';
import { Tokens } from './Tokens';

const TABS: [string, string][] = [['stats', 'Stats'], ['tokens', 'Tokens'], ['network', 'Network'], ['raw', 'Raw']];

const Block = memo(({ title, about, data }: { title: string; about: string; data: object }) => {
  const text = useMemo(() => JSON.stringify(data, null, 2), [data]), [done, setDone] = useState(false);
  const copy = async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200); };
  return <Section title={title} extra={<Button kind="link" onClick={copy}>{done ? 'Copied' : 'Copy'}</Button>}><Quiet>{about}</Quiet><pre>{text}</pre></Section>;
});
function Raw({ live }: { live: boolean }) {
  const { trace } = usePick('trace', 'traceTick');
  if (!trace?.request) return <Quiet>Send a message to see the exact request.</Quiet>;
  return <>
    <Block title="Sent to the model" about="The exact last request, with the whole chat so far. RemAI adds the system message and the tools only when tools are on." data={trace.request} />
    {trace.final ? <Block title="Reported back" about="The last message from Ollama. Durations are in nanoseconds." data={trace.final} />
      : <Quiet>{live ? 'The closing report arrives when the reply is done.' : 'The reply ended without a closing report.'}</Quiet>}
  </>;
}

export function Panel() {
  const of = useApp(panelOf), open = useApp(panelOpen), picked = useApp(panelTab), tab = of === 'thread' ? 'stats' : picked, body = useRef<HTMLDivElement>(null); // tokens and requests belong to one reply
  const live = useApp(s => !!s.trace && !!s.id && s.busy.has(s.id) && s.chat?.messages.at(-1)?.id === s.trace.id), id = useApp(s => s.id);
  useEffect(() => { remai.watch(open); }, [open]);
  useLayoutEffect(() => { body.current!.scrollTop = 0; }, [tab, id]);
  return (
    <aside id="panel" aria-label="Behind the curtains" data-tab={tab}>
      <div className="bar drag"><span className="name">Behind the scenes</span></div>
      <ButtonGroup id="tabs" label="What to look at" hidden={of === 'thread'} options={TABS} now={tab} onPick={tab => keepView({ tab })} />
      <div id="panel-body" ref={body}>
        {open && (of === 'thread' ? <ThreadStats /> : tab === 'stats' ? <Stats live={live} /> : tab === 'tokens' ? <Tokens key={id} live={live} /> : tab === 'network' ? <Network /> : <Raw live={live} />)}
      </div>
    </aside>
  );
}
