import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './buttons';

interface Props { id?: string; label: string; name: string; about?: ReactNode; open: boolean; onClose: () => void; children?: ReactNode }

// It opens the window, and as the first thing in it. What comes after can then put the focus somewhere or scroll.
function Head({ name, about, onClose }: Pick<Props, 'name' | 'about' | 'onClose'>) {
  const head = useRef<HTMLElement>(null);
  useLayoutEffect(() => { const box = head.current!.closest('dialog')!; if (!box.open) box.showModal(); }, []);
  return (
    <header ref={head}>
      <div><h2>{name}</h2>{about && <p className="quiet">{about}</p>}</div>
      <IconButton act="close" label="Close" className="glass" onClick={onClose} />
    </header>
  );
}

/** A window over the page, with its name and the way out at the top. Esc or a press outside closes it.
 *  In it, a part with the class scroll is the part that scrolls, and a footer stays in sight. */
export function Window({ id, label, name, about, open, onClose, children }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  // The browser tells of closing a little later. By then the window can be open again, and stays so.
  const outside = useRef(false); // a press that began on text and ended outside is no press outside
  useLayoutEffect(() => { if (!open && box.current!.open) box.current!.close(); }, [open]);
  return (
    <dialog ref={box} id={id} aria-label={label} onClose={e => { if (e.target === box.current && open && !box.current.open) onClose(); }}
      onPointerDown={e => { outside.current = e.target === box.current; }}
      onClick={e => { if (outside.current && e.target === box.current) onClose(); }}>
      {open && <>
        <Head name={name} about={about} onClose={onClose} />
        {children}
      </>}
    </dialog>
  );
}
