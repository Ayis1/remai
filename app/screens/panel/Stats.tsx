import { useMemo, useState } from 'react';
import { measure } from '../../../lib/measure.js';
import { fmt } from '../../state/format';
import { modelShown } from '../../state/panel';
import { usePick } from '../../state/store';
import type { Row as Line } from '../../state/types';
import { active } from '../../state/work';
import { Meter, NetRows, Quiet, Rows, Section, type Row } from './parts';

/* ---------- Drawings ---------- */
type Point = [ms: number, speed: number];
const W = 300, H = 64;
function SpeedChart({ points }: { points: Point[] }) {
  const [at, setAt] = useState<null | { i: number; left: number }>(null);
  if (points.length < 2) return <div className="spark"><Quiet>The speed curve appears after about two seconds of writing.</Quiet></div>;
  const top = Math.max(...points.map(p => p[1])) * 1.1 || 1, start = points[0][0], end = points.at(-1)![0];
  const x = (t: number) => ((t - start) / (end - start)) * W, y = (v: number) => H - (v / top) * H, path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(''), p = at && points[at.i];
  const point = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), i = Math.round(((e.clientX - r.left) / r.width) * (points.length - 1));
    setAt({ i: Math.max(0, Math.min(points.length - 1, i)), left: Math.min(r.width - 150, Math.max(0, e.clientX - r.left - 70)) });
  };
  return (
    <div className="spark" onMouseMove={point} onMouseLeave={() => setAt(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Tokens per second over the reply">
        <path className="area" d={`${path}L${W} ${H}L0 ${H}Z`} /><path className="line" d={path} />
        {p && <line className="cross" x1={x(p[0])} x2={x(p[0])} y1="0" y2={H} />}
      </svg>
      {p && <div className="tip" style={{ left: at!.left }}>{p[1]} tokens/s at {fmt.s(p[0])}</div>}
    </div>
  );
}
function Timeline({ m }: { m: any }) {
  const wait = Math.max(0, (m.firstMs || 0) - (m.loadMs || 0) - (m.promptMs || 0));
  const parts = ([
    ...(m.loadMs == null ? [['Loading and reading', m.firstMs, 'read']] : [['Loading the model', m.loadMs, 'load'], ['Reading your message', m.promptMs + wait, 'read']]),
    ['Thinking', m.thinkMs, 'think'], ['Using tools', m.toolMs, 'use'], ['Answering', m.answerMs, 'answer']
  ] as [string, number, string][]).filter(([, time]) => time);
  return (
    <div>
      <div className="phases">{parts.map(([name, time, cls]) => <i key={cls} className={cls} style={{ flexGrow: time }} title={`${name}: ${fmt.s(time)}`} />)}</div>
      <ul className="key">{parts.map(([name, time, cls]) => <li key={cls}><i className={cls} /><span>{name}</span><b>{fmt.s(time)}</b></li>)}</ul>
    </div>
  );
}
function ThisPc() {
  const g = usePick('machine').machine;
  return g && (
    <Section title="This PC">
      {g.gpuLoad != null && <Meter name="Graphics card" value={g.gpuLoad} max={100}>{g.gpuLoad}%</Meter>}
      {g.vramUsed != null && <Meter name="Graphics memory" value={g.vramUsed} max={g.vramTotal}>{`${(g.vramUsed / 1024).toFixed(1)} of ${(g.vramTotal / 1024).toFixed(1)} GB`}</Meter>}
      {g.gpuPower != null && <Meter name="Power" value={g.gpuPower} max={g.gpuPowerMax}>{`${Math.round(g.gpuPower)} of ${Math.round(g.gpuPowerMax)} W`}</Meter>}
      {g.cpuLoad != null && <Meter name="Processor" value={g.cpuLoad} max={100}>{Math.round(g.cpuLoad)}%</Meter>}
      <Meter name="Memory" value={g.ramUsed} max={g.ramTotal}>{`${fmt.gb(g.ramUsed)} of ${fmt.gb(g.ramTotal)} GB`}</Meter>
      <Rows list={[['Card temperature', g.gpuTemp == null ? null : `${g.gpuTemp} °C`], ['Card clock', g.gpuClock == null ? null : `${fmt.n(g.gpuClock)} MHz`]]} />
      <Quiet>Counts everything on the PC, such as Unreal, not only the model.</Quiet>
    </Section>
  );
}

/* ---------- A reply ---------- */
function ReplyStats({ m, live }: { m: any; live: boolean }) {
  const { trace, net, replyId, details } = usePick('trace', 'net', 'replyId', 'details'), current = live ? m.speeds.at(-1)?.[1] ?? m.perSecond : m.perSecond;
  const own = net.replies.find(r => r.reply === replyId), room = trace!.request?.options?.num_ctx || details?.context; // a job can have more room than a chat
  const used = m.context ?? (m.promptTokens || 0) + m.tokens;
  return <>
    <Section title={live ? 'Speed right now' : 'Speed of this reply'}>
      <div className="big"><div><strong>{fmt.speed(current)}</strong><span>tokens per second</span></div><div><strong>{fmt.n(current && current * 60)}</strong><span>tokens per minute</span></div></div>
      <SpeedChart points={m.speeds} />
      <Rows list={[['Average', `${fmt.speed(m.perSecond)} tokens/s`], ['Fastest second', m.peak == null ? null : `${fmt.speed(m.peak)} tokens/s`]]} />
    </Section>
    <Section title="Where the time went"><Timeline m={m} /><Rows list={[['Until the first token', fmt.s(m.firstMs)], ['Total', fmt.s(m.totalMs)]]} /></Section>
    <Section title="Tokens"><Rows list={[
      ['Read by the model', m.promptTokens == null ? 'known when it finishes' : fmt.n(m.promptTokens), 'The whole chat so far is read again with every message'],
      ['Reused from last time', m.cached ? fmt.n(m.cached) : null, 'Already in memory, so it cost no time'],
      ['Reading speed', m.promptMs && m.promptTokens ? `${fmt.n((m.promptTokens - (m.cached || 0)) / (m.promptMs / 1000))} tokens/s` : null],
      ['Written', fmt.n(m.tokens)], ['Thinking', fmt.n(m.thinking)], ['Answer', fmt.n(m.answer)],
      ['Asking for tools', m.asking ? fmt.n(m.asking) : null, 'What the model wrote to call a tool. The Tokens tab shows it.'],
      ['Rounds', m.rounds > 1 ? fmt.n(m.rounds) : null, 'The model runs again after each tool, and reads everything again'],
      ['Hidden control tokens', fmt.n(m.control), 'Markers such as the end of thinking. The Tokens tab shows them.'],
      ['Average certainty', m.sure == null ? null : fmt.pct(m.sure), 'The average chance the model gave to the token it picked']
    ]} /></Section>
    {own && <Section title="Network"><NetRows list={own.list} /></Section>}
    {room && <Section title="Chat memory"><Meter name="Context used" value={used} max={room}>{`${fmt.n(used)} of ${fmt.n(room)}`}</Meter></Section>}
  </>;
}
function AboutModel({ model, d }: { model: string; d: any }) {
  const info = usePick('models').models.find(x => x.name === model), left = info?.expires ? +new Date(info.expires) - Date.now() : 0;
  return <Section title="About this model"><Rows list={[
    ['Name', model], ['Parameters', d.parameters ? `${(d.parameters / 1e9).toFixed(2)} billion` : d.size], ['Compression', d.quant, 'How far the weights were rounded to save memory'],
    ['Family', d.family], ['Layers', d.layers && fmt.n(d.layers)], ['Vector width', d.width && fmt.n(d.width)], ['Longest context', d.maxContext && `${fmt.n(d.maxContext)} tokens`],
    ...d.sampling.split('\n').filter(Boolean).map((l: string) => l.trim().split(/\s+/)).map(([k, ...v]: string[]): Row => [k.replace(/_/g, ' '), v.join(' ')]),
    ['In memory', left > 0 ? `for ${fmt.s(left)} more` : info?.loaded ? 'yes' : 'no']
  ]} /></Section>;
}
export function Stats({ live }: { live: boolean }) {
  // The machine speaks every second, so the times below go on with it.
  const { chat, id, list, trace, traceTick, replyId, loading, details, detailsOf, machine } = usePick('chat', 'id', 'list', 'trace', 'traceTick', 'replyId', 'loading', 'details', 'detailsOf', 'machine');
  const msg = chat?.messages.find(m => m.id && m.id === replyId), model = modelShown(), job = list.find(c => c.id === id)?.job, d = detailsOf === model && details;
  const m = useMemo(() => (trace ? measure(trace, live ? Date.now() - trace.startedAt : undefined) : null), [trace, traceTick, live && machine]);
  const replies = chat?.messages.filter(x => x.stats) || [], sum = (k: string) => replies.reduce((n, x) => n + (x.stats![k] || 0), 0);
  return <>
    {model && <Section title={model}><Quiet>{live ? 'Is writing this reply now.' : job && active(job) ? (msg ? 'Is working on this job.' : 'Will do this job. It is waiting for its turn.') : 'Wrote this reply.'}</Quiet></Section>}
    {loading && loading.model === model && <Section title="Loading"><Quiet>{loading.model} is moving into memory: {fmt.s(Date.now() - loading.since)}</Quiet></Section>}
    {m ? <ReplyStats m={m} live={live} /> : <Section title="This reply"><Quiet>{msg ? 'There are no stats for this reply.' : 'Its numbers show up live when the model starts.'}</Quiet></Section>}
    <ThisPc />
    {d && model && <AboutModel model={model} d={d} />}
    {replies.length > 0 && <Section title={job ? 'This job' : 'This chat'}><Rows list={[['Replies', fmt.n(replies.length)], ['Tokens written', fmt.n(sum('tokens'))], ['Of which thinking', fmt.n(sum('thinking'))], ['Time writing', fmt.s(sum('writeMs'))]]} /></Section>}
  </>;
}

/* ---------- A thread: what works on it now, and what its jobs took together ---------- */
export function ThreadStats() {
  const { list, place, thread } = usePick('list', 'place', 'thread', 'machine'), jobs = list.filter(c => c.job?.project === place && c.job!.thread === thread);
  const sum = (l: Line[], k: string) => l.reduce((n, c) => n + (c.job![k] || 0), 0), waiting = jobs.filter(c => c.job!.state === 'waiting').length, names = [...new Set(jobs.map(c => c.job!.model).filter(Boolean))];
  return <>
    {jobs.filter(c => c.job!.state === 'running').map(c => <Section key={c.id} title="Working now"><Rows list={[['Job', c.title], ['Model', c.job!.model], ['For', fmt.s(Math.max(0, Date.now() - c.job!.startedAt))]]} /></Section>)}
    <Section title="This thread"><Rows list={[['Jobs', fmt.n(jobs.length)], ['Waiting for their turn', waiting ? fmt.n(waiting) : null], ['Tokens read', fmt.n(sum(jobs, 'read'))], ['Tokens written', fmt.n(sum(jobs, 'wrote'))], ['Time the model worked', fmt.s(sum(jobs, 'ms'))]]} /></Section>
    {names.length > 0 && (
      <Section title="Models in this thread">
        <table>
          <thead><tr>{['Model', 'Jobs', 'Written', 'Time'].map(t => <th key={t}>{t}</th>)}</tr></thead>
          <tbody>{names.map(name => { const its = jobs.filter(c => c.job!.model === name); return <tr key={name}><td>{name}</td><td>{fmt.n(its.length)}</td><td>{fmt.n(sum(its, 'wrote'))}</td><td>{fmt.s(sum(its, 'ms'))}</td></tr>; })}</tbody>
        </table>
      </Section>
    )}
    <ThisPc />
  </>;
}
