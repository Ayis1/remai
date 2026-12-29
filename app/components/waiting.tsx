import type { ReactNode } from 'react';

/** Three dots with a wave through them, as if somebody is typing. */
export function Alive() {
  return <i className="alive" aria-hidden="true"><i /><i /><i /></i>;
}

/** A line that says what is going on. */
export function WaitLine({ children, as: Tag = 'p', className = '', time, hidden, role }:
  { children?: ReactNode; as?: 'p' | 'div' | 'span' | 'small'; className?: string; time?: string; hidden?: boolean; role?: string }) {
  return <Tag className={`wait ${className}`.trim()} hidden={hidden} role={role}><Alive /><span>{children}</span>{time != null && <time>{time}</time>}</Tag>;
}

/** Grey cards in the shape of what is coming, with a line that says what is going on. */
export function LoadingCards({ children, n = 4 }: { children: ReactNode; n?: number }) {
  return (
    <div className="loading">
      <WaitLine role="status">{children}</WaitLine>
      {Array.from({ length: n }, (_, i) => <div key={i} className="ghost" style={{ animationDelay: `${i * 0.12}s` }}><i /><i /><i /></div>)}
    </div>
  );
}
