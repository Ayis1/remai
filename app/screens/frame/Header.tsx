import { useEffect, useState } from 'react';
import { Button, Icon, MenuItem, Tag } from '../../components';
import { remai } from '../../state/api';
import { notice } from '../../state/chats';
import { clearError } from '../../state/format';
import { panelOf, panelOpen, togglePanel } from '../../state/panel';
import { pageRunning, toggleStage } from '../../state/stage';
import { get, set, useApp, usePick } from '../../state/store';
import { switchTheme } from '../../state/theme';
import { standing } from '../../state/work';
import { closeMenu, openMenu } from './Menu';

export function toggleSide() { const side = !get().side; set({ side }); remai.settings({ side }); }

// Where the chat stands with Claude Code, or whose job it is.
function Shared() {
  const { chat, list, projects } = usePick('chat', 'list', 'projects');
  if (chat?.shared && chat.from === 'claude') return <Tag id="shared" tone="own">{chat.job?.mine ? 'Started by you' : 'Job from Claude'}</Tag>;
  const s = chat?.shared ? standing(list.find(x => x.id === chat.id && x.shared) || chat, projects) : null;
  return <Tag id="shared" hidden={!s} tone={s?.[1]} title={s?.[2]}>{s?.[0]}</Tag>;
}
// A chat goes on in Claude Desktop.
function InClaude() {
  const [wait, setWait] = useState(false);
  const go = async () => {
    setWait(true); setTimeout(() => setWait(false), 4000);
    try { await remai.openInClaude(get().id); } catch (e) { notice(clearError(e)); }
  };
  return <Button id="in-claude" pic="out" disabled={wait} onClick={go} title="Go on with this conversation in Claude Desktop, in the folder of its project. Claude then still knows it here, but what you write there is not shown here.">Open in Claude</Button>;
}
function Save() {
  const [done, setDone] = useState(false);
  const save = async (kind: string) => {
    closeMenu();
    try { if (await remai.save(get().id, kind)) { setDone(true); setTimeout(() => setDone(false), 1500); } } catch (e) { notice(clearError(e)); }
  };
  return (
    <button id="save" className="icon" title="Save this chat as a file" aria-label="Save this chat as a file" onClick={e => {
      e.stopPropagation();
      openMenu(e.currentTarget, 'save', <>
        <MenuItem under="To read, or to paste" onClick={() => save('md')}>Save as Markdown</MenuItem>
        <MenuItem under="With everything in it" onClick={() => save('json')}>Save as JSON</MenuItem>
      </>);
    }}><Icon name={done ? 'check' : 'save'} /></button>
  );
}
/** Whether the chat holds an app or code that can run. What is on the page says so. */
function useRunnable() {
  const [there, setThere] = useState(false);
  useEffect(() => {
    const thread = document.getElementById('scroll')!, look = () => setThere(!!thread.querySelector('[data-run]')), watch = new MutationObserver(look);
    watch.observe(thread, { childList: true, subtree: true }); look();
    return () => watch.disconnect();
  }, []);
  return there;
}

export function Header() {
  const { chat, stage } = usePick('chat', 'stage'), open = useApp(panelOpen), hasPanel = useApp(s => !!panelOf(s)), page = useApp(s => !!pageRunning(s)), runnable = useRunnable();
  return (
    <header className="bar drag">
      <button id="toggle" className="icon glass" title="Show or hide the sidebar (Ctrl B)" aria-label="Show or hide the sidebar" onClick={toggleSide}><Icon name="side" /></button>
      <h1 id="title">{chat?.title}</h1>
      <Shared />
      {chat?.claude?.session && <InClaude />}
      <span className="grow" />
      <div className="pair">
        <button id="theme" className="icon" aria-label="Switch between light and dark" title="Switch between light and dark" onClick={e => switchTheme(e.currentTarget)}><Icon name="moon" /><Icon name="sun" /></button>
        {chat && <Save />}
        <button id="split" hidden={!(stage.open || stage.page || runnable || page)} className="icon" aria-pressed={stage.open} title="Show or hide the split screen, for apps and pages of this PC (Ctrl J)" aria-label="Show or hide the split screen" onClick={toggleStage}><Icon name="split" /></button>
        {hasPanel && <button id="peek" className="icon" aria-pressed={open} title="Show or hide the stats of this chat (Ctrl I)" aria-label="Show or hide the stats of this chat" onClick={togglePanel}><Icon name="look" /></button>}
      </div>
    </header>
  );
}
