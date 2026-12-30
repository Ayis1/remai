// The window for connectors with what they may do, and skills.
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Answers, Button, Cut, Dropdown, EmptyState, Entry, LoadingCards, RemoveButton, ButtonGroup, SettingRow, Tag, TextField, Toggle, WaitLine, Window, type ButtonProps } from '../../components';
import { remai } from '../../state/api';
import { loadExtras } from '../../state/extras';
import { clearError, clock, fmt, plural } from '../../state/format';
import { set, usePick } from '../../state/store';
import { Browse } from './Browse';
import { Make } from './Make';
import { goTo, useWhere, type Tab } from './where';

export function Extras() {
  const { extrasOpen } = usePick('extrasOpen');
  return <Window id="extras" label="Connectors and skills" name="Connectors and skills" open={extrasOpen} onClose={() => { set({ extrasOpen: false }); goTo({ tab: 'yours' }); }}><Body /></Window>;
}
function Body() {
  const d = usePick('extras').extras, { tab } = useWhere(), body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { body.current!.scrollTop = 0; }, [tab]);
  return <>
    <ButtonGroup label="Pages" className="pages" options={[['yours', 'Yours'], ['browse', 'Browse'], ['make', 'Make your own']] as [Tab, string][]} now={tab} onPick={tab => goTo({ tab })} />
    <div className="scroll" ref={body}>
      {!d ? <LoadingCards>Reading your connectors</LoadingCards> : tab === 'browse' ? <Browse d={d} /> : tab === 'make' ? <Make /> : <><Connectors d={d} /><Skills d={d} /><Folders d={d} /><Search d={d} /></>}
    </div>
  </>;
}
/** After each of these the list is read again, so it shows what came of it. */
const redo = <A extends any[]>(fn: (...a: A) => unknown) => async (...a: A) => { try { await fn(...a); } finally { await loadExtras(); } };
const Act = ({ fn, ...rest }: Omit<ButtonProps, 'onClick'> & { fn: () => unknown }) => <Button doing={String(rest.children)} {...rest} onClick={redo(fn)} />;

/* ---------- Connectors ---------- */
const STATE: Record<string, string> = { idle: 'Connects when it is needed', 'sign-in': 'Needs you to sign in', off: 'Off' };
function Connectors({ d }: { d: any }) {
  return <>
    <h3>Connectors</h3>
    <p className="quiet">Give the model tools from other apps and services. These are MCP servers, the same kind Claude uses. RemAI asks you before it uses one, except the Unreal one that comes with it.</p>
    {d.connectors.map((c: any) => (
      <Entry key={c.name} name={c.name} about={[c.where, c.state === 'connecting' ? <WaitLine key="s" as="small">Connecting</WaitLine>
        : <small key="s" className={c.state === 'failed' ? 'bad' : undefined}>{c.state === 'failed' ? `Did not connect: ${c.problem}` : c.state === 'ready' ? `Connected, ${plural(c.tools.length, 'tool')}` : STATE[c.state]}</small>]}>
        {c.state === 'sign-in' && <Act doing="Waiting for your browser" fn={() => remai.connect(c.name)}>Sign in</Act>}
        {c.state === 'failed' && <Act doing="Connecting" fn={() => remai.connect(c.name)}>Try again</Act>}
        <RemoveButton label={`Remove ${c.name}`} onRemove={redo(() => remai.removeConnector(c.name))} />
        <Toggle on={c.on} label={c.name} onChange={redo(on => remai.toggleConnector(c.name, on))} />
        <Permissions c={c} allowed={d.allowed} />
      </Entry>
    ))}
    {!d.connectors.length && <EmptyState pic="plug" name="No connectors yet" actions={[['Browse connectors', 'search', () => goTo({ tab: 'browse', browse: 'connectors' })]]}>Pick one from the library, or paste a setup below.</EmptyState>}
    <AddConnector />
  </>;
}
// Which tools of a connector RemAI need not ask about. Those of one that is not connected now are known only when they are allowed.
function Permissions({ c, allowed }: { c: any; allowed: string[] }) {
  const yes = allowed.filter(k => k.startsWith(c.name + '/')), known: [string, string, boolean?][] = c.tools.map((t: any) => [t.title, t.key, t.readOnly]);
  const all = [...known, ...yes.filter(k => !known.some(([, key]) => key === k)).map((k): [string, string] => [k.slice(c.name.length + 1).split('/')[0], k])];
  if (c.own || !all.length) return null;
  return (
    <details className="permissions">
      <summary>{yes.length ? `Permissions, ${fmt.n(yes.length)} always allowed` : 'Permissions, it asks first'}</summary>
      <div className="settings">{all.map(([name, key, reads]) => (
        <SettingRow key={key} name={name} about={reads ? 'It says it only reads' : null}><Dropdown label={`${c.name}, ${name}`} options={[['', 'Ask me first'], ['yes', 'Always allow']]} value={yes.includes(key) ? 'yes' : ''} onPick={redo(v => remai.allowTool(key, !!v))} /></SettingRow>
      ))}</div>
    </details>
  );
}
interface Read { name: string; command?: string; url?: string; secrets: string[] }
let begun = { text: '', name: '' }; // what was typed stays when the window is closed
function AddConnector() {
  const [text, setText] = useState(begun.text), [name, setName] = useState(begun.name), [found, setFound] = useState<Read[] | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  begun = { text, name };
  const check = async (e: FormEvent) => {
    e.preventDefault(); setProblem('');
    try { const l = await remai.readConnector(name, text); if (!l.length) throw new Error('There is no connector in that.'); setFound(l); } catch (err) { setProblem(clearError(err)); }
  };
  const add = async () => {
    setBusy(true);
    try { await remai.addConnector(name, text); setName(''); setText(''); } catch (e) { setProblem(clearError(e)); }
    setFound(null); setBusy(false);
  };
  if (found) {
    return (
      <div className="ask">
        <h4>Add {found.map(f => f.name).join(', ')}?</h4>
        {found.map(f => [
          <p key={f.name}>{f.command ? 'This runs a program on your PC with the same rights as you. It can read your files and use the internet. Only add it if you trust who made it:' : 'This sends what the model asks for to this address:'}</p>,
          <pre key={f.name + 'what'}>{f.command || f.url}</pre>,
          f.secrets.length > 0 && <p key={f.name + 'keys'}>It gets these settings from you: {f.secrets.join(', ')}. They are saved encrypted on this PC.</p>
        ])}
        <Answers><Act kind="primary" doing="Adding" fn={add}>Add</Act><Button disabled={busy} onClick={() => setFound(null)}>Cancel</Button></Answers>
      </div>
    );
  }
  return (
    <form className="add" onSubmit={check}>
      <TextField data-keep="text" label="Connector" rows={2} raised spellCheck={false} place="Paste an https address, a command, or a connector setup made for Claude" value={text} onText={setText} />
      <div><TextField data-keep="name" label="Name" raised place="Name (optional)" value={name} onText={setName} /><Button kind="primary" type="submit">Check</Button></div>
      {problem && <p className="bad">{problem}</p>}
    </form>
  );
}

/* ---------- Skills, and what Claude may read too ---------- */
function Skills({ d }: { d: any }) {
  const [problem, setProblem] = useState('');
  return <>
    <h3>Skills</h3>
    <p className="quiet">Instructions the model reads when a task calls for them, in the same format as Claude skills. RemAI reads the text and never runs scripts that come with a skill.</p>
    {[...d.skills].sort((a, b) => +!!a.own - +!!b.own).map(s => (
      <Entry key={s.name} name={s.name} about={[<Cut key="d" two>{s.description}</Cut>, s.own ? 'Part of RemAI, always on' : d.projects.length > 0 && (
        <Dropdown key="where" className="where" label={`Where ${s.name} is used`} value={s.home} options={[['', 'In every chat'], ...d.projects.map((p: any) => [p.id, `Only in chats about ${p.name}`])] as [string, string][]} onPick={redo(id => remai.skillHome(s.name, id))} />
      )].filter(Boolean)}>
        {!s.own && <><RemoveButton label={`Remove ${s.name}`} onRemove={redo(() => remai.removeSkill(s.name))} /><Toggle on={s.on} label={s.name} onChange={redo(on => remai.toggleSkill(s.name, on))} /></>}
      </Entry>
    ))}
    {!d.skills.length && <EmptyState pic="book" name="No skills yet" actions={[['Browse skills', 'search', () => goTo({ tab: 'browse', browse: 'skills' })]]}>Pick one from the library, or write one with a model on this PC.</EmptyState>}
    <Answers><Act fn={async () => { setProblem(''); try { await remai.addSkill(); } catch (e) { setProblem(clearError(e)); } }}>Add a skill folder</Act><Act fn={() => remai.openSkills()}>Open the skills folder</Act></Answers>
    {problem && <p className="bad">{problem}</p>}
  </>;
}
function Folders({ d }: { d: any }) {
  return <>
    <h3>Shared with Claude</h3>
    <p className="quiet">RemAI and Claude can both read these folders, except files that can hold passwords or keys. In your projects, jobs from Claude and your own chats can also change files without asking, unless you switch that off on the page of the project. You can undo every change. Pick a project under the message box, and your model works in it too.</p>
    {d.desktop?.there && (
      <Entry name="The Chat tab of Claude Desktop" about={d.desktop.on ? 'Connected. Name the project in the chat, such as "look in RemAI for MMO". It reads your messages when it next uses RemAI. It cannot be woken up from here.' : 'Its chats can then hand work to your models and read and answer your chats here. Close Claude Desktop completely and open it again after that.'}>
        <Button kind={d.desktop.on ? 'chip' : 'edged'} onClick={redo(() => remai.linkDesktop(!d.desktop.on))}>{d.desktop.on ? 'Disconnect' : 'Connect'}</Button>
      </Entry>
    )}
    {d.folders.map((f: string) => <Entry key={f} name={f.split(/[\\/]/).pop()} about={f}><RemoveButton label={`Stop sharing ${f}`} onRemove={redo(() => remai.removeFolder(f))} /></Entry>)}
    <Answers><Act fn={() => remai.addFolder()}>Add a folder</Act><Act fn={() => remai.openNotes()}>Open notes from Claude</Act></Answers>
  </>;
}

/* ---------- Web search: one card, a line per service ---------- */
const KEY_PAGE: Record<string, string> = { exa: 'https://dashboard.exa.ai/api-keys', tavily: 'https://app.tavily.com' };
function Search({ d }: { d: any }) {
  const { defaults } = usePick('defaults'), { services, backup } = d.search, [editing, setEditing] = useState('');
  const allow = async (on: boolean) => { set(s => ({ defaults: { ...s.defaults, noWeb: !on } })); await remai.settings({ noWeb: !on }); };
  return <>
    <h3>Web search</h3>
    <p className="quiet">RemAI searches and reads pages in a hidden browser of its own, without your logins. When that finds nothing useful, the backup is asked. If all are out, the model answers from what it knows.</p>
    <Entry name="Chats may search the web" about="The model decides by itself when a question needs it. Under each search you can unfold who found it."><Toggle on={!defaults.noWeb} label="Chats may search the web" onChange={redo(allow)} /></Entry>
    <div className="services">{services.map((s: any, i: number) => {
      const own = s.id === 'own', open = editing === s.id, off = !own && !backup, state = i && !backup ? 'off' : s.until ? 'rest' : s.key || !s.needsKey ? 'ready' : 'off';
      const about = off ? 'Switched off' : s.until ? `Paused until ${clock(s.until)}, ${s.why}` : own ? 'Ready. It needs no key or account' : s.key ? 'Ready' : s.needsKey ? 'Not set up' : 'Ready, with a small limit';
      return (
        <div key={s.id} className="service" data-state={state}>
          <i className="light" /><div><b>{s.name}<Tag>{i ? 'Backup' : 'First'}</Tag></b><small>{about}</small></div>
          {!!s.until && !open && <Act doing="Trying" fn={() => remai.searchAgain(s.id)}>Try now</Act>}
          {own ? <Button kind="plain" onClick={redo(() => remai.searchBackup(!backup))}>{backup ? 'Switch the backup off' : 'Switch the backup on'}</Button>
            : <Button kind={s.key || open ? 'plain' : 'primary'} onClick={() => setEditing(open ? '' : s.id)}>{open ? 'Cancel' : s.key ? 'Change key' : 'Add key'}</Button>}
          {open && <KeyForm s={s} end={() => setEditing('')} />}
        </div>
      );
    })}</div>
  </>;
}
function KeyForm({ s, end }: { s: any; end: () => void }): ReactNode {
  const [key, setKey] = useState('');
  return (
    <form className="keyform" onSubmit={redo(async (e: FormEvent) => { e.preventDefault(); if (key.trim()) { await remai.searchKey(s.id, key); end(); } })}>
      <div className="keyline"><TextField autoFocus data-keep="key" label={`${s.name} key`} secret place={s.key ? 'Paste the new key' : `Paste your ${s.name} key`} value={key} onText={setKey} /><Button kind="primary" type="submit" disabled={!key.trim()}>Save</Button></div>
      <div className="under"><span>Saved encrypted on this PC.</span><a href={KEY_PAGE[s.id]} target="_blank">Get a free key</a>{s.key && <Button kind="link" className="drop" onClick={redo(async () => { await remai.searchKey(s.id, ''); end(); })}>Remove key</Button>}</div>
    </form>
  );
}
