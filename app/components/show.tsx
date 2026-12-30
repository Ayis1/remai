import { Children, isValidElement, useState, type ReactNode } from 'react';
import { Answers, Button, CopyButton } from './buttons';
import { Icon, type IconName } from './Icon';

/** One line, or two with two, and all of it as a tooltip. */
export function Cut({ children, two }: { children: string; two?: boolean }) {
  return <small className={two ? 'two' : 'cut'} title={children}>{children}</small>;
}

// Lines below a name: plain words become small text, and anything else stands as it is.
const Lines = ({ children }: { children?: ReactNode }) =>
  Children.toArray(children).map((line, i) => (isValidElement(line) ? line : <small key={i}>{line}</small>));

interface NamedProps { name: ReactNode; about?: ReactNode; children?: ReactNode; className?: string; title?: string }
const Name = ({ name }: { name: ReactNode }) => (isValidElement(name) && name.type === 'b' ? name : <b>{name}</b>);

/** A name with lines below it, in a card, and what can be done with it at the end. */
export function Entry({ name, about, children, className = '', title }: NamedProps) {
  return <div className={`entry ${className}`.trim()} title={title}><div><Name name={name} /><Lines>{about}</Lines></div>{children}</div>;
}

/** The same without a card of its own, for the lists of settings. head replaces the name. */
export function SettingRow({ name, about, children, className = '', head, pic }: NamedProps & { head?: ReactNode; pic?: IconName }) {
  return (
    <div className={`may ${className}`.trim()}>
      {pic && <Icon name={pic} />}
      <div>{head ?? <Name name={name} />}<Lines>{about}</Lines></div>
      {children}
    </div>
  );
}

/** It asks for something, so it stands out. */
export function AskNote({ className = '', ...rest }: NamedProps) {
  return <SettingRow {...rest} className={`asked ${className}`.trim()} />;
}

/** A setting that folds out. */
export function Fold({ name, about, open, onFold, children, className = '' }: { name: string; about?: string; open?: boolean; onFold?: (open: boolean) => void; children?: ReactNode; className?: string }) {
  const [own, setOwn] = useState(!!open);
  const shown = onFold ? !!open : own, set = onFold ?? setOwn;
  return (
    <details className={`may rules ${className}`.trim()} open={shown} onToggle={e => { if (e.target === e.currentTarget && e.currentTarget.open !== shown) set(e.currentTarget.open); }}>
      <summary><b>{name}</b><small>{about}</small></summary>
      <div className="inner">{children}</div>
    </details>
  );
}

export type Tone = '' | 'good' | 'own' | 'soon' | 'fits-now';
/** Grey, good, own in the colour of the app, soon in yellow, or fits-now for what is under way. */
export function Tag({ tone = '', pic, children, title, id, hidden }: { tone?: Tone; pic?: IconName; children: ReactNode; title?: string; id?: string; hidden?: boolean }) {
  return <span id={id} hidden={hidden} className={`tag ${tone}`.trim()} title={title || undefined}>{pic && <Icon name={pic} />}{children}</span>;
}

/** How something went, as a small round sign. Without a state it has not begun. */
export function Mark({ state = '', pic, title }: { state?: string; pic?: IconName; title?: string }) {
  const sign = pic ?? ({ done: 'check', failed: 'close' } as Record<string, IconName>)[state];
  return <i className={`mark ${state}`.trim()} title={title}>{sign && <Icon name={sign} />}</i>;
}

export function Bar({ label, value, max }: { label: string; value?: number; max?: number }) {
  return <progress aria-label={label} {...(max ? { max, value } : {})} />;
}

/** What something is made of, as one bar with a colour for each part, and the numbers below it. Its height stays the same while nothing is known yet. */
export function Shares({ label, parts, say }: { label: string; parts: [name: string, value: number][]; say: (n: number) => string }) {
  const all = parts.reduce((n, [, v]) => n + v, 0), some = parts.map(([name, v], i) => ({ name, v, i })).filter(p => all && p.v / all > .02);
  return (
    <span className="shares" role="img" aria-label={`${label}: ${some.map(p => `${p.name} ${say(p.v)}`).join(', ')}`}>
      <span className="parts">{parts.map(([name, v], i) => <i key={name} data-part={i} style={{ flexGrow: all ? v / all : 0 }} />)}</span>
      <span className="told">{some.map(p => <span key={p.name}><i data-part={p.i} />{p.name} {say(p.v)}</span>)}</span>
    </span>
  );
}

export interface UsageWindow { name: string; used: number; title?: string }
/** How much is used of what starts anew after a while, in percent. With a line at the most it may be. */
export function Usage({ windows, limit }: { windows: UsageWindow[]; limit?: number }) {
  return (
    <div className="uses">
      {windows.map(w => (
        <span key={w.name} className="use" title={w.title}>
          <span>{w.name}</span>
          <i><i className={limit && w.used >= limit ? 'full' : undefined} style={{ width: `${Math.min(100, w.used)}%` }} />{limit != null && <em style={{ left: `${limit}%` }} />}</i>
          <b>{w.used}%</b>
        </span>
      ))}
    </div>
  );
}

/** Code as people read it, with a button to copy it. children: the text with its colours. extra: more buttons. */
export function CodeBox({ name, text, children, extra }: { name: string; text: string; children?: ReactNode; extra?: ReactNode }) {
  const squeezed = text.split('\n').some(l => l.length > 300); // it would be one endless line
  return (
    <div className="code">
      <header><span>{name}</span>{extra}<CopyButton text={text} words="Copy" /></header>
      <pre className={squeezed ? 'wrap' : undefined}><code>{children ?? text}</code></pre>
    </div>
  );
}

export type Action = [words: string, pic: IconName, fn: () => unknown];
/** Nothing here, and what one can do about it. */
export function EmptyState({ pic, name, children, actions = [] }: { pic: IconName; name: string; children: ReactNode; actions?: Action[] }) {
  return (
    <div className="nothing" role="status">
      <Icon name={pic} /><b>{name}</b><p>{children}</p>
      {actions.length > 0 && <Answers>{actions.map(([words, p, fn]) => <Button key={words} pic={p} onClick={fn}>{words}</Button>)}</Answers>}
    </div>
  );
}

export function Keys({ children }: { children: string }) {
  return <kbd>{children.split(' ').map((k, i) => <span key={i}>{k}</span>)}</kbd>;
}
