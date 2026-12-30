// What stands about the user's own Claude, in the settings of a project, in the window with models and in the first steps.
import { useState, type ReactNode } from 'react';
import { Answers, Button, Dropdown, IconButton, SettingRow, Toggle, Usage, WaitLine, type ButtonProps, type IconName } from '../../components';
import { remai } from '../../state/api';
import { change, planName, refreshUse } from '../../state/claude';
import { clearError, clockOf, when } from '../../state/format';
import { useApp } from '../../state/store';
import type { Project } from '../../state/types';
import { connectClaude, setClaude } from '../../state/work';

const WAY: Record<string, [about: string, word: string, pic: IconName, fn: () => Promise<unknown>, then: string]> = {
  missing: ['It is not on this PC yet. You need a Claude plan for it, such as Pro or Max.', 'Install Claude Code', 'save', () => remai.claudeInstall(), 'The installer runs in a window of its own.'],
  out: ['It is installed. Sign in once with your Claude account.', 'Sign in', 'key', () => remai.claudeSignIn(), 'Your browser opens for it.'],
  key: ['It is signed in with a key that is billed by use. RemAI only works with a Claude plan.', 'Sign in with your plan', 'key', () => remai.claudeSignIn(), 'Your browser opens for it.']
};
/** The line about it, and what can be pressed or is waited for. */
export function useClaudeSetup(kind: ButtonProps['kind'] = 'chip'): [about: string, more: ReactNode] {
  const { state, plan, opened } = useApp(s => s.claude), way = WAY[state];
  if (!way) return [state ? `Connected, on ${planName(plan)}.` : 'Looking for Claude Code', null];
  const [about, word, pic, fn, then] = way;
  return [about, <>
    <Answers><Button kind={kind} pic={pic} onClick={async () => { change({ opened: state }); await fn(); }}>{opened ? `${word} again` : word}</Button></Answers>
    {opened && <WaitLine className="hint">{`${then} RemAI goes on by itself when it is done.`}</WaitLine>}
  </>];
}
/** How much of the plan is used. limit: where Claude stops, when that is set. */
export function UsageOfClaude({ limit }: { limit?: number }) {
  const { use, asking, problem } = useApp(s => s.claude);
  return (
    <div className="claude-use">
      {use?.windows.length > 0 && <Usage limit={limit} windows={use.windows.map((w: any) => ({ name: w.name === 'weekly' ? 'This week' : '5 hours', used: w.used, title: `Starts anew ${clockOf(w.resets)}` }))} />}
      <div className="as-of">
        {asking ? <WaitLine as="small">Asking Claude</WaitLine> : <>
          {problem ? <small className="bad">{problem}</small> : <small>{use?.at ? `As Claude said ${when(use.at) === clockOf(use.at) ? 'at ' : ''}${clockOf(use.at)}` : 'How much is used is not known yet'}</small>}
          <IconButton act="retry" label="Ask Claude how much is used now" onClick={refreshUse} />
        </>}
      </div>
    </div>
  );
}

/* ---------- In a project ---------- */
const ABOUT = 'Changes you start with Start or schedule work go to your own Claude Code first, on your Claude plan, and it reads what it needs of this project. When your limit is nearly used, a local model goes on in the same files. You choose below how much of it may be used.';
export function ClaudeSwitch({ p }: { p: Project }) {
  const noClaude = useApp(s => s.noClaude), [looking, setLooking] = useState(false), on = !!p.claude?.on, can = p.edit !== false;
  const flip = (e: { currentTarget: Element }) => e.currentTarget.closest('.may')!.querySelector<HTMLElement>('.switch')!.click();
  return (
    <SettingRow className="claude-switch" name="" about={noClaude && <small className="bad">{noClaude}</small>} head={
      <div className="set-line"><b className="set-name" onClick={flip}>{looking ? 'Looking for Claude' : 'Prioritise Claude limit'}</b><span className="explain" title={ABOUT} tabIndex={0} role="img" aria-label={ABOUT}>?</span></div>
    }><Toggle on={on} label="Prioritise Claude limit" disabled={looking || (!can && !on)} onChange={async now => { setLooking(now); try { await setClaude(p, { on: now }); } finally { setLooking(false); } }} /></SettingRow>
  );
}
export function ClaudeLine({ p }: { p: Project }) {
  const { state, use } = useApp(s => s.claude), [about, more] = useClaudeSetup();
  const can = p.edit !== false, o = p.claude || {}, limit = o.limit || 90, over = use?.bad || use?.windows.find((w: any) => w.used >= limit), off = !o.on || !can;
  return (
    <div className={`may claude-line${off ? ' off' : ''}`}>
      <div>
        <b>{!o.on ? 'Your Claude limit' : !over ? 'Work you start goes to Claude first' : `A local model does the work until ${clockOf(over.until || over.resets)}`}</b>
        <small>{!o.on ? (can ? 'Once the switch is on, changes you start in this project use it first, up to the part you choose.' : 'Claude does changes only, and RemAI may not change files in this project.')
          : over ? `${over.why || `${over.used}% of your ${over.name} limit is used`}. After that Claude is asked again.` : 'It uses your Claude plan, so what it reads of this project goes to Claude. Near the limit a local model takes over in the same files.'}</small>
        {state === 'ready' ? <UsageOfClaude limit={limit} /> : state && can && <><small className="set-up">{about}</small>{more}</>}
      </div>
      <div className="picks">
        <Dropdown label="How much of the limit it may use" options={[50, 70, 80, 90, 95].map(n => [n, `Up to ${n}%`])} value={limit} disabled={off} onPick={v => setClaude(p, { limit: +v })} />
        <Dropdown label="Which Claude" options={[['', 'Usual model'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']]} value={o.model || ''} disabled={off} onPick={v => setClaude(p, { model: v })} />
      </div>
    </div>
  );
}
const LinkButton = ({ p }: { p: Project }) => <Button kind="primary" pic="plug" doing="Connecting" onClick={() => connectClaude(p)}>{p.linked ? 'Update the connection' : 'Connect Claude'}</Button>;
/** On the page of a project, until Claude hears what is written there. */
export function ConnectCard({ p }: { p: Project }) {
  return (
    <SettingRow className="connect" pic="plug" name={p.linked ? 'Let Claude hear what you write' : 'Let Claude and RemAI work together'}
      about={p.linked ? 'Claude can hand work to your models, but it does not hear you yet. After this it gets every message that names it, and answers in the chat.' : 'Claude Code can then hand work in this folder to your models. When you name Claude in a chat of this project, it answers there.'}>
      <LinkButton p={p} />
    </SettingRow>
  );
}
/** Whether the two can reach each other, found out without asking Claude anything. */
export function TestLink({ p }: { p: Project }) {
  const [found, setFound] = useState<{ name: string; ok: boolean | null; why: string }[] | null>(null), [problem, setProblem] = useState('');
  const run = async () => { setProblem(''); try { setFound(await remai.testLink(p.id)); } catch (e) { setProblem(clearError(e)); } };
  const bad = found?.filter(f => f.ok === false).length;
  return (
    <SettingRow className="test-link" name={!found ? 'Test the link' : bad ? `${bad} of ${found.length} checks did not pass` : 'Claude and RemAI reach each other'}
      about={[
        !found && <small key="what">Looks whether Claude can start RemAI in this folder and whether RemAI can read what Claude keeps. It asks Claude nothing, so it costs no tokens.</small>,
        ...(found || []).map(f => <small key={f.name} className={f.ok === false ? 'bad' : undefined}>{`${f.ok ? 'Works' : f.ok === false ? 'Does not work' : 'Not known'}: ${f.name}. ${f.why}`}</small>),
        problem && <small key="problem" className="bad">{problem}</small>
      ].filter(Boolean)}>
      <Button doing="Testing" onClick={run}>{found ? 'Test again' : 'Test'}</Button>
    </SettingRow>
  );
}
export function ConnectRow({ p }: { p: Project }) {
  return (
    <SettingRow name={p.linked ? 'The connection is old' : 'Claude is not connected'}
      about={p.linked ? 'Updated, Claude also gets the messages that name it.' : 'Connected, it can hand work in this folder to your models, and it answers when you name it in a chat.'}><LinkButton p={p} /></SettingRow>
  );
}
