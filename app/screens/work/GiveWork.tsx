// Work the user hands over: a change, a question or a review, now or again and again at set times. lib/times.js does the latter.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Dropdown, Icon, Labelled, Pressed, ButtonGroup, SettingRow, TextField, Toggle, Window, type IconName } from '../../components';
import { remai } from '../../state/api';
import { open as openChat, refreshList } from '../../state/chats';
import { clearError } from '../../state/format';
import { get, set, usePick } from '../../state/store';
import { DAYNAMES, loadProjects, OFTEN, projectName, timesOf, WEEK } from '../../state/work';

type What = 'claude' | 'goal' | 'ask' | 'review';
const GIVE: Record<What, { pic: IconName; name: string; about: string; ask: string; place: string; then: string }> = {
  claude: { pic: 'share', name: 'Get work from Claude', about: 'Claude picks a task and checks it', ask: 'What should Claude look at? (optional)', place: 'For example: Tests for the combat code, or what is still open in the plan.', then: 'Your Claude looks for a task here, a model on this PC does it, and Claude decides whether it is done. Every change can be undone. The asking uses your Claude plan.' },
  goal: { pic: 'edit', name: 'Change something', about: 'Writes code until your goal is reached', ask: 'What should be different when it is done?', place: 'For example: The search also finds chats by their project name. Add a test for it.', then: 'Every change can be undone, and nothing is committed to git.' },
  ask: { pic: 'search', name: 'Answer a question', about: 'Looks through the project and explains', ask: 'What do you want to know?', place: 'For example: Where is decided how much damage a hit from behind does?', then: 'It only reads. The answer names files and lines.' },
  review: { pic: 'list', name: 'Review what is new', about: 'Looks for mistakes in changes', ask: 'Anything to look at closely? (optional)', place: 'For example: Saving and loading, and what happens when a file is missing.', then: 'It only reads. Every mistake it reports is checked a second time.' }
};
interface Wish { what: What; project: string; task: string; title: string; check: string | null; at: string; days: number[]; wake: boolean; timed: boolean; every: number; id?: string; chose?: boolean }
const EMPTY = { task: '', title: '', check: null, at: '03:00', days: [0, 1, 2, 3, 4, 5, 6], wake: false, timed: false, every: 0 };
/** Claude is asked again and again unless said otherwise, and everything else is done once. */
const usual = (what: What) => (what === 'claude' ? { timed: true, every: 120, at: '08:00' } : { timed: false, every: 0, at: '03:00' });
const close = () => set({ giving: null });

export function GiveWork() {
  const { giving } = usePick('giving'), t = giving?.time, at = projectName(giving?.project ?? t?.project);
  return (
    <Window id="giving" label="Start or schedule work" name={t ? 'Change work at set times' : 'Start or schedule work'} about={at ? `in ${at}` : ''} open={!!giving} onClose={close}>
      {giving && <Form key={t?.id ?? giving.project} start={{ ...EMPTY, ...(t ? { ...(t as object), timed: true } : get().gave[giving.project!] ?? { what: 'claude', ...usual('claude'), project: giving.project }) } as Wish} change={!!t} />}
    </Window>
  );
}
/** change: work at a set time that is there already, which can also go to another project. */
function Form({ start, change }: { start: Wish; change: boolean }) {
  const { projects } = usePick('projects'), task = useRef<HTMLTextAreaElement>(null), command = useRef<HTMLInputElement>(null), bad = useRef<HTMLParagraphElement>(null);
  const [o, setO] = useState<Wish>(() => (projects.some(p => p.id === start.project) ? start : { ...start, project: projects[0]?.id }));
  const [proofs, setProofs] = useState<{ ready: string[]; likely: string[]; unreal?: boolean }>({ ready: [], likely: [] }), [own, setOwn] = useState(false), [text, setText] = useState(''), [wrong, setWrong] = useState(''), [saving, setSaving] = useState(false);
  const put = (more: Partial<Wish>) => setO(o => ({ ...o, ...more })), project = projects.find(p => p.id === o.project), k = GIVE[o.what], goalish = o.what === 'goal' || o.what === 'claude';
  // What was filled in so far is kept until the work is given.
  const over = useRef(false);
  useEffect(() => { if (!change && !over.current) set(s => ({ gave: { ...s.gave, [o.project]: o } })); }, [o]);
  const forget = () => { over.current = true; if (!change) set(s => { const { [o.project]: _, ...gave } = s.gave; return { gave }; }); };
  useEffect(() => { task.current!.focus(); }, []);

  /* How it knows that it worked */
  const shownProject = useRef(o.project); shownProject.current = o.project;
  const loadChecks = async (id: string) => {
    const got = await remai.proofs(id).catch(() => proofs);
    if (id !== shownProject.current) return;
    setProofs(got);
    setO(o => ({ ...o, check: o.check == null ? got.ready[0] || '' : got.ready.includes(o.check) ? o.check : '' }));
  };
  useEffect(() => { loadChecks(o.project); }, [o.project]);
  const allow = async (c: string) => {
    setWrong('');
    try { await remai.setCheck(o.project, c, 'yes'); put({ check: c }); setOwn(false); setText(''); await loadChecks(o.project); loadProjects(); } catch (e) { setWrong(clearError(e)); }
  };
  const allowText = () => (text.trim() ? allow(text.trim()) : command.current!.focus());
  const words = (c: string) => (!proofs.unreal ? c : c === 'test' ? 'Build it and run the tests' : c === 'build' ? 'Build it' : c);
  const checks: [string, string][] = [...proofs.ready.map((c): [string, string] => [c, words(c)]), ...proofs.likely.map((c): [string, string] => ['allow ' + c, `Allow and use ${c}`]), ['own', 'Another command'], ['', 'No check']];
  const pickCheck = (v: string) => {
    setOwn(v === 'own');
    if (v === 'own') setTimeout(() => command.current?.focus()); else if (v.startsWith('allow ')) allow(v.slice(6)); else put({ check: v });
  };

  const ready = !(!['review', 'claude'].includes(o.what) && !o.task.trim()) && !(o.timed && (!o.days.length || !o.at));
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setWrong(''); setSaving(true);
    const wish = { what: o.what, task: o.task, title: o.title, check: goalish ? o.check || '' : '' };
    try {
      let id: string | null = null;
      if (o.timed) await remai.saveTime({ ...wish, id: o.id, project: o.project, at: o.at, days: o.days, every: o.every, wake: o.wake }); else id = await remai.giveWork(o.project, wish);
      forget(); close(); await refreshList();
      if (id) openChat(id);
    } catch (err) { setWrong(clearError(err)); setSaving(false); setTimeout(() => bad.current?.scrollIntoView({ block: 'nearest' })); }
  };
  const first = o.what === 'goal' && project?.claude?.on ? 'Your Claude works on it first, then a model on this PC. '
    : o.what !== 'review' ? '' : o.timed ? 'It reads what was committed since the last review. ' : 'It reads what is not committed yet, or else the commits of the last day. ';
  return (
    <form id="give" className="give" noValidate onSubmit={send}>
      <div className="scroll">
        <div className="kinds" role="radiogroup" aria-label="What kind of work">
          {(Object.keys(GIVE) as What[]).map(id => (
            <button key={id} type="button" className="kind" data-what={id} role="radio" aria-checked={id === o.what} onClick={() => { put({ what: id, ...(change || o.chose ? {} : usual(id)) }); task.current!.focus(); }}>
              <Icon name={GIVE[id].pic} /><b>{GIVE[id].name}</b><small>{GIVE[id].about}</small>
            </button>
          ))}
        </div>
        <Labelled name={k.ask} className="what-to-do"><TextField ref={task} rows={3} raised place={k.place} value={o.task} onText={task => put({ task })} /></Labelled>
        <div className="settings">
          {change && <SettingRow name="Project"><Dropdown label="Project" options={projects.map(p => [p.id, p.name])} value={o.project} onPick={project => { setOwn(false); put({ project, check: null }); }} /></SettingRow>}
          <SettingRow name="When" about={<small>{!o.timed ? 'It waits its turn in the queue. You can close RemAI.' : o.days.length ? `${timesOf(o)}, also while RemAI is closed.` : 'Pick at least one day.'}</small>}>
            <ButtonGroup label="When" hidden={change} options={[[false, 'Once, now'], [true, 'Repeat']]} now={o.timed} onPick={timed => put({ timed, chose: true })} />
          </SettingRow>
          <div className="may plan" hidden={!o.timed}>
            <div className="places">{WEEK.map(d => <Pressed key={d} on={o.days.includes(d)} onClick={() => put({ days: o.days.includes(d) ? o.days.filter(x => x !== d) : [...o.days, d] })}>{DAYNAMES[d]}</Pressed>)}</div>
            <TextField label="Time" type="time" small value={o.at} onText={at => put({ at, chose: true })} />
            <Dropdown label="How often" options={OFTEN} value={o.every} onPick={v => put({ every: +v, chose: true })} />
          </div>
          {o.timed && <SettingRow name="Wake the PC" about="When it is asleep at that time."><Toggle on={o.wake} label="Wake the PC" onChange={wake => put({ wake })} /></SettingRow>}
          {goalish && <SettingRow name="Check the work" about="Runs after every try, and the model repairs what fails."><Dropdown label="Check the work" options={checks} value={own ? 'own' : o.check || ''} onPick={pickCheck} /></SettingRow>}
          {goalish && own && (
            <div className="may own">
              <TextField ref={command} label="Your own command" place="npm test" small value={text} onText={setText} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); allowText(); } }} />
              <Button onClick={allowText}>Allow and use</Button>
            </div>
          )}
          <SettingRow name="Name" about="Optional. Otherwise it is named after the task."><TextField label="Name" place="Name" small maxLength={60} value={o.title} onText={title => put({ title })} /></SettingRow>
        </div>
        <p className="bad" ref={bad}>{wrong}</p>
      </div>
      <footer>
        <p className="quiet">{first + k.then}</p>
        <Button kind="edged" onClick={() => { forget(); close(); }}>Cancel</Button>
        <Button kind="primary" type="submit" pic={o.timed ? 'check' : 'play'} disabled={!ready} busy={saving && (o.timed ? 'Saving' : 'Starting')}>{o.timed ? 'Save' : 'Start'}</Button>
      </footer>
    </form>
  );
}
