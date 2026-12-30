// The settings of a project: Claude, the models, rules, and what a model may do.
import { useEffect, useState, type ReactNode } from 'react';
import { AddLine, Answers, Button, Dropdown, Fold, IconButton, Labelled, SettingRow, TextField, Toggle, WaitLine, Window } from '../../components';
import { remai } from '../../state/api';
import { clearError } from '../../state/format';
import { fromHugging } from '../../state/models';
import { set, usePick } from '../../state/store';
import type { Project } from '../../state/types';
import { KIND, loadAdvice, loadProjects } from '../../state/work';
import { RemoveProject } from '../frame/Sidebar';
import { ClaudeLine, ClaudeSwitch, ConnectRow, TestLink } from './Claude';
import { Rules, topicText } from './Rules';

const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="group"><h3>{title}</h3><div className="settings">{children}</div></section>;

export function ProjectSettings() {
  const { settings, projects } = usePick('settings', 'projects'), p = projects.find(p => p.id === settings);
  return (
    <Window id="project-settings" label="Settings of the project" name="Settings" about={p?.name} open={!!p} onClose={() => set({ settings: null })}>
      {p && (
        <div className="scroll" key={p.id}>
          <Group title="Claude settings">{!(p.linked && p.hears) && <ConnectRow p={p} />}<ClaudeSwitch p={p} /><ClaudeLine p={p} /><TestLink p={p} /></Group>
          <Group title="Project settings">
            <Advice p={p} /><Models p={p} /><Rules p={p} />
            <SettingRow name="Remove this project" about={`Takes ${p.name} out of RemAI. The folder and its files stay as they are, and its jobs are kept under Work from Claude.`}><RemoveProject p={p} /></SettingRow>
          </Group>
          <Group title="What models may do">
            <SettingRow name="RemAI may change files" about={p.edit === false ? 'Jobs from Claude can only read.' : 'You see every change and can undo it.'}>
              <Toggle on={p.edit !== false} label="RemAI may change files" onChange={async on => { await remai.allowEdits(p.id, on); await loadProjects(); }} />
            </SettingRow>
            <Commands p={p} /><Checks p={p} /><Format p={p} />
          </Group>
        </div>
      )}
    </Window>
  );
}

const RUNS: Record<string, [name: string, about: string]> = {
  listed: ['Only the ones I allowed', 'Allow them under Checks. npm run * allows all that begin like that.'],
  ask: ['Ask me first', 'It waits for your yes, except for those you always allow.'],
  wide: ['Nearly everything', 'It still asks before risky ones, such as deleting files or going online.']
};
function Commands({ p }: { p: Project }) {
  const now = p.commands && RUNS[p.commands] ? p.commands : 'listed', name = 'Commands a model may run by itself';
  return <SettingRow name={name} about={RUNS[now][1]}><Dropdown label={name} options={Object.entries(RUNS).map(([k, [words]]) => [k, words])} value={now} onPick={async v => { await remai.setCommands(p.id, v); loadProjects(); }} /></SettingRow>;
}

/* ---------- Suggestions of a model on this PC, see lib/advise.js ---------- */
const ADVICE: Record<string, [name: string, about: string]> = {
  rule: ['Rules', 'Given to every job and chat of this project'], topic: ['Topics', 'Given only for the files they fit'],
  limit: ['Limits', 'Files no model may change'], check: ['Checks', 'Commands that may run by themselves after a change, with your rights']
};
function Advice({ p }: { p: Project }) {
  const a = usePick('advice').advice[p.id], end = async () => { await remai.endAdvice(p.id); await loadAdvice(p.id); };
  const ask = async () => { try { await remai.advise(p.id); await loadAdvice(p.id); } catch (e) { set(s => ({ advice: { ...s.advice, [p.id]: { state: 'bad', why: clearError(e) } } })); } };
  if (a?.state === 'working') return <SettingRow name="A model reads this project" about={<WaitLine>{a.waiting ? 'Waiting for the graphics card' : a.n ? 'Writing its suggestions' : `${a.model} reads the documents`}</WaitLine>}><Button onClick={end}>Stop</Button></SettingRow>;
  if (a?.state !== 'ready') {
    return <SettingRow name="Suggest rules and settings" about={[a?.why && <small key="why" className="bad">{a.why}</small>, 'A model on this PC reads the documents of this project. You choose what is kept.'].filter(Boolean)}><Button pic="spark" onClick={ask}>{a ? 'Try again' : 'Suggest'}</Button></SettingRow>;
  }
  if (!a.items.length) return <SettingRow name="Nothing to add" about={`${a.model} found nothing that is missing.`}><Button onClick={end}>Close</Button></SettingRow>;
  return <Suggestions p={p} a={a} end={end} />;
}
function Suggestions({ p, a, end }: { p: Project; a: { model: string; items: any[] }; end: () => void }) {
  const [picks, setPicks] = useState(() => new Set(a.items.flatMap((x, i) => (x.kind === 'check' ? [] : [i])))), [wrong, setWrong] = useState('');
  const keep = async () => { try { await remai.takeAdvice(p.id, [...picks]); await loadProjects(); await loadAdvice(p.id); } catch (e) { setWrong(clearError(e)); } };
  const turn = (i: number, on: boolean) => { const next = new Set(picks); if (on) next.add(i); else next.delete(i); setPicks(next); };
  return (
    <div className="advice">
      <b>Suggestions</b><small>From {a.model}. A small model can be wrong, so read them before you keep them. You can change them later.</small>
      {Object.entries(ADVICE).map(([kind, [name, about]]) => {
        const list = a.items.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === kind);
        return list.length > 0 && [<h4 key={kind}>{name}</h4>, <small key={kind + 'about'}>{about}</small>, ...list.map(({ x, i }) => {
          const words = kind === 'topic' ? topicText(x) : x.text;
          return <div key={i} className="rule"><div>{kind === 'rule' || kind === 'topic' ? <span>{words}</span> : <code>{words}</code>}{x.why && <small>{x.why}</small>}</div><Toggle on={picks.has(i)} label={`Keep: ${words}`} onChange={on => turn(i, on)} /></div>;
        })];
      })}
      <p className="bad">{wrong}</p>
      <Answers><Button kind="primary" pic="check" doing="Saving" disabled={!picks.size} onClick={keep}>{picks.size ? `Keep ${picks.size}` : 'Keep none'}</Button><Button onClick={end}>Throw away</Button></Answers>
    </div>
  );
}

/* ---------- Which model does Claude's work here ---------- */
function Models({ p }: { p: Project }) {
  const { models, probes } = usePick('models', 'probes'), own = Object.entries(KIND).filter(([k]) => p.models?.[k]);
  return (
    <Fold name="Models" className="models" about={own.length ? own.map(([k, name]) => `${name}: ${p.models[k]}`).join(', ') : 'The defaults, for every kind of work'}>
      <small>Claude says what kind of work a job is, and the model chosen for it does the job.</small>
      <div className="picks">{Object.entries(KIND).map(([kind, name]) => (
        <label key={kind}>{name}<Dropdown label={name} value={models.some(m => m.name === p.models?.[kind]) ? p.models[kind] : ''} onPick={async v => { await remai.projectModel(p.id, kind, v); loadProjects(); }}
          options={[['', `Default (${p.usual?.[kind] || 'the smallest model'})`], ...models.map((m): [string, string, boolean] => [m.name, m.name, fromHugging(m.name) && !probes.done[m.name]?.chat])]} /></label>
      ))}</div>
    </Fold>
  );
}

/* ---------- Commands that check the work ---------- */
function Checks({ p }: { p: Project }) {
  const list = p.checks || [], asked = list.filter(c => c.state === 'asked'), yes = list.filter(c => c.state === 'yes'), no = list.filter(c => c.state === 'no');
  const [open, setOpen] = useState(asked.length > 0), [problem, setProblem] = useState(''), [likely, setLikely] = useState<string[]>([]);
  useEffect(() => { if (asked.length) setOpen(true); }, [asked.length]);
  useEffect(() => { remai.likelyChecks(p.id).then(setLikely).catch(() => {}); }, [p.checks]);
  const put = async (command: string, state: string) => { setProblem(''); try { await remai.setCheck(p.id, command, state); await loadProjects(); return true; } catch (e) { setProblem(clearError(e)); return false; } };
  return (
    <Fold name="Checks" open={open} onFold={setOpen} about={asked.length ? `Claude asks to run ${asked.map(c => c.command).join(', ')}` : yes.length ? `${yes.map(c => c.command).join(', ')} may run after a change` : 'Commands such as npm test that may run after a change'}>
      <small>When Claude asks for one, it runs after the model changed files, and the model repairs what it finds. It runs with your rights in this folder, together with the code the model just wrote.</small>
      {[...asked, ...yes, ...no].map(c => (
        <div key={c.command} className="rule"><code>{c.command}</code>
          {c.state === 'yes' ? <IconButton act="close" label={`Remove ${c.command}`} onClick={() => put(c.command, '')} />
            : c.state === 'asked' ? <><Button kind="primary" onClick={() => put(c.command, 'yes')}>Allow</Button><Button kind="edged" onClick={() => put(c.command, 'no')}>No</Button></>
              : <><small>You said no</small><Button onClick={() => put(c.command, 'yes')}>Allow after all</Button></>}
        </div>
      ))}
      <AddLine place="Add a command" onAdd={text => put(text, 'yes')} />
      <Answers>{likely.filter(c => !list.some(x => x.command === c)).map(c => <Button key={c} onClick={() => put(c, 'yes')}>{`Allow ${c}`}</Button>)}</Answers>
      {problem && <p className="bad">{problem}</p>}
    </Fold>
  );
}

/* ---------- The project's own formatter, for what a model changed ---------- */
function Format({ p }: { p: Project }) {
  const had = p.format as undefined | { command: string; files: string[] }, [command, setCommand] = useState(had?.command || ''), [files, setFiles] = useState(had?.files.join(' ') || ''), [problem, setProblem] = useState(''), [likely, setLikely] = useState<{ command: string; files: string[] }[]>([]);
  useEffect(() => { setCommand(had?.command || ''); setFiles(had?.files.join(' ') || ''); if (!had) remai.likelyFormats(p.id).then(setLikely).catch(() => {}); }, [JSON.stringify(had)]);
  const put = async (f: null | { command: string; files: string[] }) => { setProblem(''); try { await remai.setFormat(p.id, f); await loadProjects(); } catch (e) { setProblem(clearError(e)); } };
  return (
    <Fold name="Tidy up after a change" className="format" about={had ? `${had.command.replace(' {files}', '')}, for ${had.files.join(' ')}` : 'Run the formatter of this project on what a model changed'}>
      <small>It runs before the check, with your rights. Only what it does around the changed lines is kept, so a file that was never formatted does not change all over.</small>
      <form className="details" onSubmit={e => { e.preventDefault(); if (command.trim()) put({ command, files: files.split(/[\s,]+/) }); }}>
        <Labelled name="Command"><TextField place="npx prettier --write {files}" value={command} onText={setCommand} /></Labelled>
        <Labelled name="For these files"><TextField place="*.js *.ts" value={files} onText={setFiles} /></Labelled>
        <Answers>
          <Button kind="primary" type="submit">Save</Button>
          {had ? <Button onClick={() => put(null)}>Do not tidy</Button> : likely.map(f => <Button key={f.command} title={f.command} onClick={() => put(f)}>{`Use ${f.command.replace('npx --no-install ', '').split(' ')[0]}`}</Button>)}
        </Answers>
      </form>
      {problem && <p className="bad">{problem}</p>}
    </Fold>
  );
}
