import { useState, type ButtonHTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Icon, type IconName } from './Icon';
import { Alive } from './waiting';

const KINDS = { primary: 'btn primary', edged: 'btn edged', plain: 'btn plain', chip: 'chip', link: 'link', bare: '' };

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  kind?: keyof typeof KINDS;
  pic?: IconName;
  label?: string;
  /** It is at work: moving dots and these words instead of its own. */
  busy?: string | false;
  /** The same, by itself, for as long as the promise of onClick takes. */
  doing?: string;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown;
  ref?: Ref<HTMLButtonElement>;
}

/** One primary button in a place, for what one most likely wants. Chips for everything beside it. */
export function Button({ kind = 'chip', pic, label, busy, doing, className = '', disabled, type = 'button', onClick, children, ...rest }: ButtonProps) {
  const [pending, setPending] = useState(false);
  const words = busy || (pending && doing);
  const press = async (e: MouseEvent<HTMLButtonElement>) => {
    const result = onClick?.(e);
    if (!doing || !(result instanceof Promise)) return;
    setPending(true);
    try { await result; } finally { setPending(false); }
  };
  return (
    <button {...rest} type={type} className={`${KINDS[kind]} ${words ? 'working' : ''} ${className}`.trim().replace(/ +/g, ' ') || undefined}
      aria-label={label} disabled={disabled || !!words} onClick={press}>
      {words ? <><Alive />{words}</> : <>{pic && <Icon name={pic} />}{children}</>}
    </button>
  );
}

/** Always with words, for the tooltip and for who cannot see it. */
export function IconButton({ act, label, pic, className = '', ...rest }: Omit<ButtonProps, 'kind' | 'busy' | 'doing' | 'label'> & { act: IconName; label: string }) {
  return (
    <button {...rest} type="button" className={`icon ${className}`.trim()} data-act={act} title={rest.title ?? label} aria-label={label}>
      <Icon name={pic ?? act} />
    </button>
  );
}

interface ConfirmProps { children: ReactNode; pic?: IconName; words?: string; title?: string; className?: string; onConfirm: () => unknown }

/** What takes something away asks once more, in the same spot. */
export function ConfirmButton({ children, pic, words = 'Remove?', title, className = 'chip', onConfirm }: ConfirmProps) {
  const [sure, setSure] = useState(false);
  return (
    <button type="button" className={className || undefined} title={sure ? title : undefined}
      onClick={e => { e.stopPropagation(); if (sure) onConfirm(); else setSure(true); }}>
      {pic && <Icon name={pic} />}{sure ? words : children}
    </button>
  );
}

export function RemoveButton({ label, onRemove, className }: { label: string; onRemove: () => unknown; className?: string }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <IconButton act="trash" label={label} className={className} onClick={e => { e.stopPropagation(); setSure(true); }} />;
  return <button type="button" className="chip bad" data-act="trash" title={label} aria-label={label} onClick={e => { e.stopPropagation(); onRemove(); }}>Remove?</button>;
}

/** On or off. It shows the new state at once, and goes back when the change did not work. */
export function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => unknown; disabled?: boolean }) {
  const [wanted, setWanted] = useState<boolean | null>(null), shown = wanted ?? on;
  const flip = async () => {
    setWanted(!shown);
    try { await onChange(!shown); } catch { /* who asked for it says what went wrong */ }
    setWanted(null);
  };
  return <button type="button" className="switch" role="switch" aria-checked={shown} aria-label={label} disabled={disabled} onClick={flip} />;
}

/** A chip that stays pressed, for picking several things or one of a few. */
export function Pressed({ on, ...rest }: ButtonProps & { on: boolean }) {
  return <Button {...rest} aria-pressed={on} />;
}

/** One of a few, side by side in one frame. The arrow keys go from one to the next. wide: it fills its place, in equal parts. */
export function ButtonGroup<T extends string | boolean>({ label, options, now, onPick, wide, className = '', ...rest }:
  { label: string; options: [T, string][]; now: T; onPick: (id: T) => void; wide?: boolean; className?: string; id?: string; hidden?: boolean }) {
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!step) return;
    e.preventDefault(); e.stopPropagation();
    const to = (options.findIndex(([id]) => id === now) + step + options.length) % options.length;
    onPick(options[to][0]); (e.currentTarget.children[to] as HTMLElement).focus();
  };
  return (
    <div {...rest} className={`button-group${wide ? ' wide' : ''} ${className}`.trim()} role="tablist" aria-label={label} onKeyDown={key}>
      {options.map(([id, words]) => (
        <button key={String(id)} type="button" role="tab" data-tab={String(id)} aria-selected={now === id} tabIndex={now === id ? 0 : -1} onClick={() => onPick(id)}>{words}</button>
      ))}
    </div>
  );
}

/** One of a few steps, from little to much, as bars that rise. The arrow keys go from one to the next. small: a line below its name. */
export function Steps<T extends string>({ label, options, now, onPick, ends }: { label: string; options: [id: T, name: string, small?: string][]; now: T; onPick: (id: T) => void; ends: [string, string] }) {
  const at = options.findIndex(([id]) => id === now);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = /^Arrow(Right|Up)$/.test(e.key) ? 1 : /^Arrow(Left|Down)$/.test(e.key) ? -1 : 0; if (!step) return;
    e.preventDefault(); e.stopPropagation();
    const to = Math.max(0, Math.min(options.length - 1, at + step)); onPick(options[to][0]); (e.currentTarget.children[to] as HTMLElement).focus();
  };
  return (
    <div className="steps">
      <div role="radiogroup" aria-label={label} onKeyDown={key}>
        {options.map(([id, name, small], i) => (
          <button key={id} type="button" role="radio" aria-checked={i === at} tabIndex={i === at ? 0 : -1} className={i <= at ? 'filled' : undefined} onClick={() => onPick(id)}>
            <span className="well"><i style={{ height: `${(i + 1) / options.length * 100}%` }} /></span><b>{name}</b><small>{small}</small>
          </button>
        ))}
      </div>
      <p aria-hidden="true"><span>{ends[0]}</span><i /><span>{ends[1]}</span></p>
    </div>
  );
}
/** The same as a small sign: how many of the bars are filled. */
export function Gauge({ at, of }: { at: number; of: number }) {
  return <span className="gauge" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < at ? 'filled' : undefined} style={{ height: `${(i + 1) / of * 100}%` }} />)}</span>;
}

interface MenuItemProps { children: ReactNode; pic?: IconName; small?: string; under?: string; on?: boolean; className?: string; title?: string; onClick: (e: MouseEvent) => unknown }

/** One line in a menu. With on it is a choice, with a tick on the one that holds. */
export function MenuItem({ children, pic, small, under, on, className, title, onClick }: MenuItemProps) {
  const choice = on != null;
  return (
    <button type="button" className={className} title={title} onClick={onClick} role={choice ? 'menuitemradio' : undefined} aria-checked={choice ? on : undefined}>
      {pic && <Icon name={pic} />}
      {small || under || choice
        ? <span className="grow">{children}{under ? <br /> : small ? ' ' : null}{(under || small) && <small>{under || small}</small>}</span>
        : children}
      {on && <Icon name="check" className="tick" />}
    </button>
  );
}

/** Where one is: the names of the pages above, and the last one, which is not pressed. */
export function Crumbs({ steps, last }: { steps: [string, () => void][]; last?: string }) {
  return (
    <div className="path">
      {steps.map(([name, go], i) => <span key={i} style={{ display: 'contents' }}>{i > 0 && '›'}<Button kind="link" onClick={go}>{name}</Button></span>)}
      {last && <>›<span aria-current="page">{last}</span></>}
    </div>
  );
}

/** A row of buttons. */
export function Answers({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`answers ${className}`.trim()}>{children}</div>;
}

/** Copies a text and says so for a moment. With words it is a plain button, and without an icon. */
export function CopyButton({ text, words }: { text: string | (() => string); words?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(typeof text === 'string' ? text : text());
    setDone(true);
    setTimeout(() => setDone(false), 1200);
  };
  return words
    ? <button type="button" data-act="copy-code" onClick={copy}>{done ? 'Copied' : words}</button>
    : <IconButton act="copy" label="Copy" pic={done ? 'check' : 'copy'} onClick={copy} />;
}
