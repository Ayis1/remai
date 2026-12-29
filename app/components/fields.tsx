import { useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { Button } from './buttons';
import { Icon } from './Icon';
import { Alive } from './waiting';

type Base = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'ref'>;
export interface TextFieldProps extends Base {
  label?: string;
  place?: string;
  /** More than one line. */
  rows?: number;
  secret?: boolean;
  /** It stands on the background and not on a card. */
  raised?: boolean;
  small?: boolean;
  onText?: (text: string) => void;
  ref?: Ref<any>;
}

export function TextField({ label, place = '', rows, secret, raised, small, onText, spellCheck = !!rows, ...rest }: TextFieldProps) {
  const same = {
    className: `input${raised ? ' raised' : ''}${small ? ' low' : ''}`,
    placeholder: place, 'aria-label': label || undefined, spellCheck,
    onChange: onText && ((e: { target: { value: string } }) => onText(e.target.value))
  };
  if (rows) return <textarea {...(rest as object)} {...same} rows={rows} />;
  return <input {...rest} {...same} type={secret ? 'password' : rest.type} autoComplete={secret ? 'off' : undefined} />;
}

export type Option = [value: string | number, words: string, disabled?: boolean];

export function Dropdown({ label, options, value, onPick, className = '', disabled }:
  { label: string; options: Option[]; value?: string | number | null; onPick: (value: string) => unknown; className?: string; disabled?: boolean }) {
  return (
    <select className={`input low ${className}`.trim()} aria-label={label} value={value ?? ''} disabled={disabled} onChange={e => onPick(e.target.value)}>
      {options.map(([v, words, off]) => <option key={v} value={v} disabled={!!off}>{words}</option>)}
    </select>
  );
}

/** A name, a line about it, and what is filled in. */
export function Labelled({ name, about, children, className = '' }: { name: ReactNode; about?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={`labelled ${className}`.trim()}><b>{name}</b>{about && <small>{about}</small>}{children}</label>;
}

/** With looking it is busy finding something. */
export function SearchField({ label, place = '', looking, onText, ...rest }: Base & { label: string; place?: string; looking?: boolean; onText: (text: string) => void; ref?: Ref<HTMLInputElement> }) {
  return (
    <label className="field">
      {looking ? <Alive /> : <Icon name="search" />}
      <input {...rest} type="text" placeholder={place} spellCheck={false} aria-label={label} onChange={e => onText(e.target.value)} />
    </label>
  );
}

/** A line to write in, with the button that adds it. Enter does the same. onAdd says whether it worked. */
export function AddLine({ place, label = place, word = 'Add', onAdd }: { place: string; label?: string; word?: string; onAdd: (text: string) => unknown }) {
  const [text, setText] = useState('');
  return (
    <form className="addline" onSubmit={async e => { e.preventDefault(); if (text.trim() && await onAdd(text.trim()) !== false) setText(''); }}>
      <TextField label={label} place={place} small value={text} onText={setText} />
      <Button pic="plus" type="submit" disabled={!text.trim()}>{word}</Button>
    </form>
  );
}
