import type { ReactNode } from 'react';
import { bytes, fmt } from '../../state/format';

export const Section = ({ title, extra, children }: { title: ReactNode; extra?: ReactNode; children?: ReactNode }) => <section><h3>{title}{extra}</h3>{children}</section>;
export const Quiet = ({ children }: { children: ReactNode }) => <p className="quiet">{children}</p>;

export type Row = [name: string, value: string | null | undefined, hint?: string];
/** Names and values. One without a value is left out. */
export const Rows = ({ list }: { list: Row[] }) => <dl>{list.map(([name, value, hint]) => value != null && [<dt key={name} title={hint}>{name}</dt>, <dd key={name + 'v'}>{value}</dd>])}</dl>;
export function Meter({ name, value, max, children }: { name: string; value: number; max?: number; children: ReactNode }) {
  return <div className="meter"><span>{name}</span><span className="val">{children}</span><div className="track"><i style={{ width: max ? `${Math.min(100, (value / max) * 100)}%` : '0' }} /></div></div>;
}

/** What went to the internet, counted together. */
export function NetRows({ list }: { list: any[] }) {
  const out = list.filter(e => e && !e.local), sum = (k: string) => out.reduce((n, e) => n + (e[k] || 0), 0), hosts = new Map<string, number>();
  for (const e of out) hosts.set(e.host, (hosts.get(e.host) || 0) + 1);
  return <Rows list={[
    ['Requests to the internet', fmt.n(out.length)], ['Sent', bytes(sum('sent')), 'The text of the requests, without headers'], ['Received', bytes(sum('got')), 'The text of the answers, without headers'],
    ['Time waiting', out.length ? fmt.s(sum('ms')) : null], ...[...hosts].map(([h, n]): Row => [h, `${n} ${n === 1 ? 'request' : 'requests'}`])
  ]} />;
}
