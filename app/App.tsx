import { useEffect, useLayoutEffect, useRef } from 'react';
import { Composer } from './screens/chat/Composer';
import { Talk } from './screens/chat/Talk';
import { Down, Thread } from './screens/chat/Thread';
import { Header, toggleSide } from './screens/frame/Header';
import { Menu } from './screens/frame/Menu';
import { Sidebar } from './screens/frame/Sidebar';
import { Stage } from './screens/frame/Stage';
import { startTips } from './screens/frame/tips';
import { Panel } from './screens/panel/Panel';
import { Extras } from './screens/windows/Extras';
import { Prompts } from './screens/windows/Prompts';
import { Shop } from './screens/windows/Shop';
import { AddProject } from './screens/work/AddProject';
import { GiveWork } from './screens/work/GiveWork';
import { Pages } from './screens/work/Pages';
import { QueueSettings } from './screens/work/Queue';
import { Update } from './screens/windows/Update';
import { ProjectSettings } from './screens/work/Settings';
import { remai } from './state/api';
import { fromClaude, newChat } from './state/chats';
import { panelOpen, togglePanel } from './state/panel';
import { toggleStage } from './state/stage';
import { get, set, useApp } from './state/store';

const SHORTCUTS: Record<string, () => void> = {
  n: () => newChat(), i: togglePanel, j: toggleStage, b: toggleSide,
  k: () => { set({ side: true }); setTimeout(() => document.getElementById('search')!.focus()); }
};
function onKey(e: KeyboardEvent) {
  const { menu, modelsOpen, id, busy } = get(), shortcut = e.ctrlKey && SHORTCUTS[e.key.toLowerCase()];
  if (shortcut) { e.preventDefault(); shortcut(); return; }
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (menu || modelsOpen) set({ menu: null, modelsOpen: false }); else if (id && busy.has(id) && !fromClaude()) remai.stop(id);
}
/** A press outside of a menu closes it. */
function onPress(e: MouseEvent) {
  const inside = (id: string) => e.composedPath().includes(document.getElementById(id)!), { menu, modelsOpen } = get();
  if (menu && !inside('ctx')) set({ menu: null });
  if (modelsOpen && !inside('models')) set({ modelsOpen: false });
}
/** The style sheets lean on these for the room each part gets. */
function useLayout() {
  const names = useApp(s => [!s.side && 'no-side', !panelOpen(s) && 'no-panel', !s.chat && !s.place && 'empty', s.stage.open && 'staged', s.away && 'away'].filter(Boolean).join(' '));
  useLayoutEffect(() => { document.body.className = names; }, [names]);
}
export function App() {
  const tip = useRef<HTMLDivElement>(null);
  useLayout();
  useEffect(() => {
    startTips(tip.current!);
    document.addEventListener('keydown', onKey); document.addEventListener('click', onPress);
    addEventListener('blur', () => set({ away: true })); addEventListener('focus', () => set({ away: false }));
  }, []);
  return <>
    <Sidebar />
    <main><Header /><Pages /><Thread /><Composer /><Talk /><Down /></main>
    <Stage />
    <Panel />
    <Menu />
    <div id="tip" ref={tip} role="tooltip" popover="manual" />
    <Shop /><ProjectSettings /><QueueSettings /><GiveWork /><AddProject /><Prompts /><Extras /><Update />
  </>;
}
