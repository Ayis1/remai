// The window with the models: those on this PC, Claude, which one does jobs, and every model there is to download.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Bar, Button, Dropdown, Entry, Icon, IconButton, Labelled, RemoveButton, SettingRow, Tag, TextField, Window } from '../../components';
import { remai } from '../../state/api';
import { clearError, fmt, gb, plural } from '../../state/format';
import { fromHugging, levelName, lookAtProbes, nearest, pick, pickClaude, refreshModels, speedOf } from '../../state/models';
import { get, set, usePick } from '../../state/store';
import type { Model } from '../../state/types';
import { loadProjects } from '../../state/work';
import { FitLink, FitMark } from '../chat/ModelsMenu';
import { UsageOfClaude, useClaudeSetup } from '../work/Claude';
import { Catalog } from './Catalog';
import { Split } from './Split';

const close = () => set({ shop: null });
const change = (more: object) => set(s => ({ shop: s.shop && { ...s.shop, ...more } }));

export function Shop() {
  const { shop } = usePick('shop');
  return <Window id="shop" label="Models" name="Models" open={!!shop} onClose={close}>{shop && <Body />}</Window>;
}
function Body() {
  const { models, pull, shop } = usePick('models', 'pull', 'shop', 'claude', 'fits', 'probes', 'tuned', 'totals', 'pace'), body = useRef<HTMLDivElement>(null);
  // What is above the list can still grow while it loads, so it is held in view until the user does something.
  const held = useRef(!!shop?.adding), toAdding = () => body.current!.querySelector('.to-add')!.scrollIntoView({ block: 'start' }), hold = () => { if (held.current && body.current) toAdding(); };
  const find = () => { toAdding(); body.current!.querySelector<HTMLElement>('#find-model')!.focus({ preventScroll: true }); };
  useLayoutEffect(hold);
  useLayoutEffect(() => { if (held.current) find(); else body.current!.querySelector(shop?.claude ? '.claude-card' : shop?.split ? '.split' : '.card.open')?.scrollIntoView({ block: shop?.claude || shop?.split ? 'center' : 'start' }); }, []);
  const let_go = () => { held.current = false; };
  return (
    <div className="scroll" ref={body} onWheelCapture={let_go} onPointerDownCapture={let_go} onKeyDownCapture={let_go}>
      {models.length > 0 && <><div className="title"><h3>On this PC</h3><Button pic="plus" onClick={find}>Add models</Button></div>{models.map(m => <Card key={m.name} m={m} />)}</>}
      <h3>Claude</h3><ClaudeCard />
      {models.length > 0 && <>
        <h3>Models for jobs</h3><p className="quiet">For work that runs by itself: jobs from Claude, work you start in a project, and work at set times. A project can have its own under its settings. A chat uses the model you pick next to your message.</p>
        <ForJobs />
      </>}
      {pull && (pull.finished ? <Entry name={pull.message} /> : (
        <Entry name={`Downloading ${pull.name}`} about={[pull.total && `${gb(pull.completed)} of ${gb(pull.total)}`, <Bar key="bar" label="Download" value={pull.completed} max={pull.total} />].filter(Boolean)}><Button onClick={() => remai.cancelPull()}>Stop</Button></Entry>
      ))}
      <Catalog drawn={hold} toTop={() => { body.current!.scrollTop = 0; }} />
    </div>
  );
}
function ClaudeCard() {
  const ready = usePick('claude').claude.state === 'ready', [about, more] = useClaudeSetup();
  return (
    <Entry className="claude-card" name="Claude Code" about={[about, ready && 'It can answer in your chats, and do work you start in a project.', ready && <UsageOfClaude key="use" />, more && <div key="more" style={{ display: 'contents' }}>{more}</div>].filter(Boolean)}>
      {ready && <Button pic="chat" onClick={() => { close(); pickClaude(); }}>Chat with Claude</Button>}
    </Entry>
  );
}

/** Which model does which kind of work, where a project does not say so itself. */
const USUAL = [['Everyday jobs', 'jobModel', 'The one you chat with'], ['Coding', 'codeModel', 'Same as everyday jobs'], ['Reviews', 'auditModel', 'Same as everyday jobs']];
function ForJobs() {
  const { models, defaults, probes } = usePick('models', 'defaults', 'probes');
  const put = async (key: string, v: string) => { set(s => ({ defaults: { ...s.defaults, [key]: v } })); await remai.settings({ [key]: v }); loadProjects(); };
  return <div className="settings">{USUAL.map(([name, key, without]) => (
    <SettingRow key={key} name={name}><Dropdown label={name} value={models.some(m => m.name === defaults[key]) ? defaults[key] : ''} onPick={v => put(key, v)}
      options={[['', without], ...models.map((m): [string, string, boolean] => [m.name, m.name, fromHugging(m.name) && !probes.done[m.name]?.chat])]} /></SettingRow>
  ))}</div>;
}

/* ---------- One model on this PC ---------- */
const TUNED: Record<string, (v: any) => string> = { temperature: v => `temperature ${v}`, think: v => `thinking ${levelName(v).toLowerCase()}`, context: v => `${fmt.n(v)} tokens of memory`, extra: () => 'extra instructions' };
function OwnMark({ name }: { name: string }) {
  const own = Object.entries(usePick('tuned').tuned[name] || {}).filter(([k]) => TUNED[k]);
  return own.length > 0 && <Tag tone="own" pic="sliders" title={`You changed: ${own.map(([k, v]) => TUNED[k](v)).join(', ')}`}>Customised</Tag>;
}
// Whether one from Hugging Face passed the test that jobs ask for.
function Tested({ name }: { name: string }) {
  const { probes } = usePick('probes'), p = probes.done[name], now = probes.now.includes(name);
  return <small className={!now && p && !p.tools ? 'bad' : undefined}>{now ? 'Being tested for chat and tools' : !p ? 'Not tested, so jobs cannot use it' : p.tools ? 'Passed the test for chat and tools' : `${p.chat ? 'Fine for chats and jobs without tools' : 'Did not pass the test, so jobs cannot use it'}. ${p.why}`}</small>;
}
// Like a row in the menu of models: a click picks it, and the sliders open its settings. While those are open, a click on the top closes them.
function Card({ m }: { m: Model }) {
  const { model, shop, totals, pace, probes } = usePick('model', 'shop', 'totals', 'pace', 'probes'), on = m.name === model, open = shop?.tuning === m.name, t = totals[m.name], card = useRef<HTMLDivElement>(null), hugging = fromHugging(m.name), p = probes.done[m.name];
  const flip = (split?: boolean) => change({ tuning: open && !split ? null : m.name, split: !!split });
  useLayoutEffect(() => { if (open && shop?.split) card.current!.querySelector('.split')!.scrollIntoView({ block: 'center' }); }, [open, shop?.split]);
  const press = (e: React.MouseEvent) => {
    const b = (e.target as Element).closest('button');
    if (b && !b.classList.contains('who')) return;
    if (open) flip(); else if (!on) pick(m.name);
  };
  return (
    <div ref={card} className={`entry card${on ? ' used' : ''}${open ? ' open' : ''}`}>
      <div className="top" onClick={press}>
        <div className="words">
          <button className="who" aria-current={on || undefined}>
            <span className="name"><b>{m.name}</b><FitMark m={m} /><OwnMark name={m.name} /></span>
            <small>{`${gb(m.size)}${speedOf(m.name, pace)}${t ? ` · ${plural(t.replies, 'reply', 'replies')}, ${fmt.n(t.tokens)} tokens written` : ''}`}</small>
            {hugging && <Tested name={m.name} />}
          </button>
          <FitLink m={m} go={() => flip(true)} />
        </div>
        {hugging && !probes.now.includes(m.name) && !p?.tools && <Button onClick={async () => { await remai.testModel(m.name); lookAtProbes(); }}>{p ? 'Test again' : 'Test'}</Button>}
        {on && <span className="in-use" title="In use" role="img" aria-label="In use"><Icon name="check" /></span>}
        <RemoveButton label={`Delete ${m.name}`} onRemove={async () => { await remai.removeModel(m.name); if (get().pull?.finished) set({ pull: null }); await refreshModels(); }} />
        <IconButton act="sliders" label={`Settings of ${m.name}`} className="tuning" aria-expanded={open} onClick={() => flip()} />
      </div>
      {open && <Tune m={m} />}
    </div>
  );
}
/** How one model works. Kept as soon as a field is left, and there is no button to save, so the field that changed says so. */
function Tune({ m }: { m: Model }) {
  const own = usePick('tuned').tuned[m.name] || {}, [heat, setHeat] = useState(String(own.temperature ?? '')), [extra, setExtra] = useState(own.extra || ''), [context, setContext] = useState(own.context || ''), [think, setThink] = useState(own.think && m.levels?.length ? nearest(m, own.think) : '');
  const [kept, setKept] = useState(''), [bad, setBad] = useState(''), last = useRef({ heat, extra }), timer = useRef(0);
  // The settings are read after the window opened. They fill in what nobody touched yet.
  const seen = useRef(JSON.stringify(own));
  if (seen.current !== JSON.stringify(own) && !bad) {
    seen.current = JSON.stringify(own);
    if (heat === last.current.heat) { last.current.heat = String(own.temperature ?? ''); setHeat(last.current.heat); }
    if (extra === last.current.extra) { last.current.extra = own.extra || ''; setExtra(last.current.extra); }
    setContext(own.context || ''); setThink(own.think && m.levels?.length ? nearest(m, own.think) : '');
  }
  const save = async (field: string, more = {}) => {
    setBad('');
    try {
      const now = await remai.tune(m.name, { temperature: heat.trim(), think, extra, context, ...more });
      last.current = { heat, extra };
      const { [m.name]: _, ...rest } = get().tuned, tuned = Object.keys(now).length ? { ...rest, [m.name]: now } : rest;
      set(s => ({ tuned, defaults: { ...s.defaults, tuning: tuned } }));
      setKept(field); clearTimeout(timer.current); timer.current = window.setTimeout(() => setKept(''), 2600);
    } catch (e) { setBad(clearError(e)); }
  };
  const name = (words: string): ReactNode => <>{words}{kept === words && <span className="kept" role="status"><Icon name="check" />Saved</span>}</>;
  return (
    <div className="details tune">
      <Labelled name={name('Temperature')} about="0 is the most predictable, 2 the most free. Without a number the model’s own holds, and 0.7 for code without thinking.">
        <TextField place="Default" small inputMode="decimal" value={heat} onText={setHeat} onBlur={() => { if (heat !== last.current.heat) save('Temperature'); }} onKeyDown={e => { if (e.key === 'Enter') save('Temperature'); }} />
      </Labelled>
      {!!m.levels?.length && (
        <Labelled name={name('Thinking')} about="How much, whenever thinking is on. In a chat, what you pick next to the message goes before this.">
          <Dropdown label="Thinking" value={think} options={[['', m.usual ? `Default, ${levelName(m.usual).toLowerCase()}` : 'Default'], ...m.levels.map((l): [string, string] => [l, levelName(l)])]} onPick={v => { setThink(v); save('Thinking', { think: v }); }} />
        </Labelled>
      )}
      <Labelled name={name('Memory')} about="How much of a chat it keeps in mind. More needs more graphics memory, and what does not fit there is slower.">
        <Dropdown label="Memory" value={context} options={[['', 'Default, 16,384 tokens'], ...[8192, 32768, 65536, 131072].map((n): [number, string] => [n, `${fmt.n(n)} tokens`])]} onPick={v => { setContext(v); save('Memory', { context: v }); }} />
      </Labelled>
      <Labelled name={name('Extra instructions')} about="Given with every chat and job of this model."><TextField rows={3} place="Nothing extra" value={extra} onText={setExtra} onBlur={() => { if (extra !== last.current.extra) save('Extra instructions'); }} /></Labelled>
      <p className="bad">{bad}</p>
      <Split model={m.name} />
    </div>
  );
}
