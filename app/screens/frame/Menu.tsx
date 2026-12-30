// The small menu that opens at what was pressed, for a row in the list or a button by the message box.
import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react';
import { get, set, useApp } from '../../state/store';

/** owner: a name for what it belongs to. A second press on that closes it. */
export function openMenu(at: Element, owner: string, items: ReactNode) {
  set({ modelsOpen: false, menu: get().menu?.owner === owner ? null : { owner, at: at.getBoundingClientRect(), items } });
}
export const closeMenu = () => set({ menu: null });

export function Menu() {
  const menu = useApp(s => s.menu), box = useRef<HTMLDivElement>(null);
  // Under what was pressed, or above it when there is no room.
  useLayoutEffect(() => {
    if (!menu) return;
    const b = box.current!, { at } = menu, high = b.offsetHeight, wide = Math.max(b.offsetWidth, 240); // a question may be longer than the button it replaces
    b.style.left = `${Math.max(8, Math.min(at.left, innerWidth - wide - 10))}px`;
    b.style.top = `${at.bottom + 4 + high > innerHeight - 8 ? Math.max(8, at.top - high - 8) : at.bottom + 4}px`;
    if (/^(add|project|speed)$/.test(menu.owner)) (b.querySelector<HTMLElement>('[aria-checked=true]') || b.querySelector<HTMLElement>('button'))?.focus();
  }, [menu]);
  return (
    <div id="ctx" className="menu" hidden={!menu} ref={box} onKeyDown={e => {
      if (menu?.owner === 'speed') return; // it has keys of its own
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...box.current!.querySelectorAll('button')];
      if (step) { e.preventDefault(); all.at((all.indexOf(document.activeElement as HTMLButtonElement) + step) % all.length)!.focus(); }
    }}><Fragment key={menu?.owner}>{menu?.items}</Fragment></div>
  );
}
