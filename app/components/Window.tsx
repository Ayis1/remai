import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './buttons';

interface Props { id?: string; label: string; name: string; about?: ReactNode; open: boolean; onClose: () => void; children?: ReactNode }

/** A window over the page, with its name and the way out at the top. Esc or a press outside closes it.
 *  In it, a part with the class scroll is the part that scrolls, and a footer stays in sight. */
export function Window({ id, label, name, about, open, onClose, children }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const outside = useRef(false); // a press that began on text and ended outside is no press outside
  useLayoutEffect(() => {
    if (open && !box.current!.open) box.current!.showModal();
    if (!open && box.current!.open) box.current!.close();
  }, [open]);
  return (
    <dialog ref={box} id={id} aria-label={label} onClose={e => { if (e.target === box.current && open) onClose(); }}
      onPointerDown={e => { outside.current = e.target === box.current; }}
      onClick={e => { if (outside.current && e.target === box.current) onClose(); }}>
      {open && <>
        <header>
          <div><h2>{name}</h2>{about && <p className="quiet">{about}</p>}</div>
          <IconButton act="close" label="Close" className="glass" onClick={onClose} />
        </header>
        {children}
      </>}
    </dialog>
  );
}
