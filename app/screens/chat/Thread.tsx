import { Safe } from '../../Safe';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button, IconButton } from '../../components';
import { goForward } from '../../state/compose';
import { plural } from '../../state/format';
import { set, useLive, usePick } from '../../state/store';
import type { Chat } from '../../state/types';
import { standing } from '../../state/work';
import { JobCard } from '../work/JobCard';
import { Mine } from './Mine';
import { Reply } from './Reply';

// Stands where the rest of the chat was, until the next message.
function Left({ left }: { left: any }) {
  const parts = left.messages.flatMap((m: any) => m.parts || []), files = new Set(left.files.map((f: any) => f.path)).size;
  const done = parts.some((p: any) => p.kind === 'tool' && p.type === 'connector' && p.status === 'done');
  return (
    <div className="leftover">
      <span>You went back. {plural(left.messages.length, 'message')}{files ? ` and ${plural(files, 'file')}` : ''} taken back.{done && ' What connectors did stays done.'}</span>
      <Button pic="retry" onClick={goForward}>Put it back</Button>
    </div>
  );
}
// A message that went to a conversation in Claude: where it is now.
function Sent({ chat }: { chat: Chat }) {
  const { list, projects } = usePick('list', 'projects'), s = standing(list.find(x => x.id === chat.id) || chat, projects);
  return s && <div className="leftover sent"><span>{s[1] === 'soon' ? s[2] : `${s[2]} The answer comes into this chat by itself.`}</span></div>;
}

export function Thread() {
  const { chat, id, busy, shown } = usePick('chat', 'id', 'busy', 'shown');
  const scroller = useRef<HTMLDivElement>(null), follow = useRef(true);
  const toBottom = () => { const s = scroller.current!; follow.current = true; s.scrollTop = s.scrollHeight; set({ down: false }); };
  const writing = !!chat && !!id && busy.has(id);

  // Follows the text, unless the reader moved up.
  useLayoutEffect(() => {
    if (shown.at === 'bottom') toBottom();
    if (shown.at === 'top') { scroller.current!.scrollTop = 0; moved(); }
  }, [shown]);
  useLayoutEffect(() => { if (chat && follow.current) toBottom(); }, [chat]);
  const moved = () => { const s = scroller.current!; follow.current = s.scrollHeight - s.scrollTop - s.clientHeight < 40; set({ down: !follow.current && !!chat }); };

  let model: string | undefined, asked: string | undefined;
  const rows: ReactNode[] = [];
  chat?.messages.forEach((m, i) => {
    if (m.role === 'user') {
      rows.push(<Mine key={i} message={m} index={i} again={!!m.alone && m.content === asked} />);
      if (m.alone) asked = m.content;
      return;
    }
    if (model && model !== m.model) rows.push(<div key={'to' + i} className="switched">Switched to {m.model}</div>);
    model = m.model;
    const last = i === chat.messages.length - 1;
    rows.push(<Safe key={i} small again={m}><Reply message={m} last={last} writing={writing && last} /></Safe>);
  });
  return (
    <div id="scroll" ref={scroller} hidden={!chat} onScroll={moved}>
      <div id="thread" role="log" key={id ?? ''}>
        {chat && <><JobCard chat={chat} />{rows}{chat.left && <Left left={chat.left} />}{chat.messages.at(-1)?.to && <Sent chat={chat} />}{writing && <Grows then={() => { if (follow.current) toBottom(); }} />}</>}
      </div>
    </div>
  );
}
/** Stands behind the reply that is being written, and hears of it each time it grew. */
function Grows({ then }: { then: () => void }) { useLive(); useLayoutEffect(then); return null; }

export function Down() {
  const { down, chat } = usePick('down', 'chat');
  return <IconButton id="down" act="down" label="Go to the latest message" className="floating" hidden={!down || !chat} onClick={() => set(s => ({ shown: { n: s.shown.n + 1, at: 'bottom' } }))} />;
}
