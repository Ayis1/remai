// Every request this chat caused, reply by reply.
import { usePick } from '../../state/store';
import { bytes, fmt } from '../../state/format';
import { NetRows, Quiet, Rows, Section } from './parts';

function Request({ e, end }: { e: any; end: number }) {
  const bad = e.problem || (e.status >= 400 && e.method !== 'GET');
  return (
    <details className="req">
      <summary>
        <span className="line"><b>{e.what || e.path}</b><span className={bad ? 'bad' : undefined}>{e.problem || e.status || ''}</span><span>{e.ms == null ? 'running' : fmt.s(e.ms)}</span></span>
        <small>{`${e.local ? 'This PC' : e.host} · ${bytes(e.sent)} sent · ${bytes(e.got)} received`}</small>
        <span className="when"><i className={e.local ? 'local' : undefined} style={{ left: `${(e.at / end) * 100}%`, width: `${Math.max(1, ((e.ms ?? end - e.at) / end) * 100)}%` }} /></span>
      </summary>
      <Rows list={[['For', e.who], ['Address', `${e.method} ${e.host}${e.path}`], ['Started', `${fmt.s(e.at)} in`], ['First answer', e.firstMs == null ? null : fmt.s(e.firstMs)]]} />
      {e.request && <><h4>Sent</h4><pre>{e.request}</pre></>}
      {e.response && <><h4>Received</h4><pre>{e.response}</pre></>}
    </details>
  );
}
export function Network() {
  const { chat, id, net } = usePick('chat', 'id', 'net'), known = net.id === id ? net.replies : [];
  const rows = (chat?.messages || []).flatMap((m, i) => {
    const list = (m.id && known.find(r => r.reply === m.id)?.list || []).filter(Boolean);
    return list.length ? [{ key: m.id!, list, asked: chat!.messages.slice(0, i).findLast(x => x.role === 'user')?.content || '' }] : [];
  });
  return <>
    <Section title="This chat"><NetRows list={known.flatMap(r => r.list)} /><Quiet>RemAI records its own requests. A connector that runs as a program on this PC makes its own, and those cannot be shown.</Quiet></Section>
    {rows.map(({ key, list, asked }) => {
      const end = Math.max(...list.map(e => e.at + (e.ms ?? 0)), 1);
      return <Section key={key} title={asked.slice(0, 60) || 'Reply'}>{list.map((e, k) => <Request key={k} e={e} end={end} />)}</Section>;
    })}
    {!rows.length && <Quiet>Requests show up here when a reply is written.</Quiet>}
  </>;
}
