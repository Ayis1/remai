// The user's own messages: copy, change and send again, and going back to before them.
import { useLayoutEffect, useRef, useState } from 'react';
import { Button, CopyButton, IconButton, MenuItem } from '../../components';
import { remai } from '../../state/api';
import { begin, fromClaude, notice, show } from '../../state/chats';
import { changedIn, goBack, stayed } from '../../state/compose';
import { plural } from '../../state/format';
import { options } from '../../state/models';
import { get, set, useApp } from '../../state/store';
import type { Message } from '../../state/types';
import { openMenu } from '../frame/Menu';
import { FileTags, Pictures } from './Steps';

/** A job in parts asks the same for each part, so again leaves it out. */
export function Mine({ message: m, index, again }: { message: Message; index: number; again: boolean }) {
  const [editing, setEditing] = useState(false), watched = useApp(fromClaude), own = useApp(s => !!s.chat?.job?.mine);
  if (editing) return <div className="user editing"><Rewrite message={m} index={index} onEnd={() => setEditing(false)} /></div>;
  const who = !m.alone ? null : m.alone === true ? (own ? 'You' : 'Claude') : m.alone === 'check' ? 'RemAI, to check a finding' : 'RemAI, to join the parts';
  const version = (to: number) => async () => { const c = await remai.version({ id: get().id, index, to }); if (c) show(c); };
  const back = (at: Element) => {
    if (get().busy.has(get().id!)) return;
    const files = changedIn(get().chat!.messages.slice(index)), go = (too: boolean) => { set({ menu: null }); goBack(index, m, too); };
    if (!files.length) return go(false);
    openMenu(at, 'back', <>
      <MenuItem pic="undo" title={files.join('\n')} onClick={() => go(true)}>Chat and {plural(files.length, 'file')}</MenuItem>
      <MenuItem pic="before" onClick={() => go(false)}>Only the chat</MenuItem>
    </>);
  };
  return (
    <div className={`user${m.alone ? ' claude' : ''}`}>
      <div>
        {who && !again && <small className="who">{who}</small>}
        {m.files?.length > 0 && <FileTags list={m.files} />}
        {m.pictures?.length > 0 && <Pictures list={m.pictures} />}
        {!again && m.content}
      </div>
      <span className="mine">
        {m.versions && <>
          <IconButton act="before" label="Earlier version" disabled={!m.version} onClick={version(m.version - 1)} />
          <span>{m.version + 1} / {m.versions.length}</span>
          <IconButton act="after" label="Later version" disabled={m.version === m.versions.length - 1} onClick={version(m.version + 1)} />
        </>}
        <CopyButton text={m.content} />
        {!watched && <>
          <IconButton act="edit" label="Edit and send again" onClick={() => { if (!get().busy.has(get().id!)) setEditing(true); }} />
          <IconButton act="undo" label="Go back to before this message" onClick={e => { e.stopPropagation(); back(e.currentTarget); }} />
        </>}
      </span>
    </div>
  );
}

function Rewrite({ message, index, onEnd }: { message: Message; index: number; onEnd: () => void }) {
  const [text, setText] = useState(message.content), [too, setToo] = useState(true), box = useRef<HTMLTextAreaElement>(null), form = useRef<HTMLFormElement>(null);
  const files = changedIn(get().chat!.messages.slice(index));
  useLayoutEffect(() => { const b = box.current!; b.style.height = 'auto'; b.style.height = b.scrollHeight + 'px'; }, [text]);
  useLayoutEffect(() => { const b = box.current!; b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, []);
  const send = async () => {
    if (!text.trim() || !get().model) return;
    const c = await remai.edit({ ...options(), id: get().id, index, text, files: files.length > 0 && too });
    onEnd(); notice(''); begin(c); stayed(c?.stay);
  };
  return (
    <form ref={form} className="rewrite" onSubmit={e => { e.preventDefault(); send(); }}>
      <textarea ref={box} aria-label="Edit your message" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); onEnd(); }
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); form.current!.requestSubmit(); }
      }} />
      <span>
        {files.length > 0
          ? <label title={files.join('\n')}><input type="checkbox" checked={too} onChange={e => setToo(e.target.checked)} />Put back {plural(files.length, 'file')} changed after it</label>
          : <small>What came after it is kept as an earlier version.</small>}
        <Button kind="edged" onClick={onEnd}>Cancel</Button>
        <Button kind="primary" type="submit" disabled={!text.trim()}>Send</Button>
      </span>
    </form>
  );
}
