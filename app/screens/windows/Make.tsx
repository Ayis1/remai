// A skill or a connector of one's own, written by hand or drafted by a model on this PC.
import { create } from 'zustand';
import { useEffect, type FormEvent, type ReactNode } from 'react';
import { Answers, Button, Dropdown, IconButton, Labelled, LoadingCards, ButtonGroup, TextField, WaitLine, type Option, type TextFieldProps } from '../../components';
import { remai } from '../../state/api';
import { loadExtras } from '../../state/extras';
import { clearError } from '../../state/format';
import { usePick } from '../../state/store';
import { goTo, useWhere } from './where';

interface Input { name: string; about: string; type: string; place: string; required: boolean }
interface Request { name: string; about: string; method: string; path: string; inputs: Input[] }
interface SkillDraft { name: string; description: string; instructions: string }
interface ConnectorDraft { name: string; about: string; base: string; keyIn: string; keyName: string; keyStart: string; tools: Request[] }
const REQUEST: Request = { name: '', about: '', method: 'GET', path: '/', inputs: [] };
const EMPTY = { skill: { name: '', description: '', instructions: '' } as SkillDraft, connector: { name: '', about: '', base: 'https://', keyIn: 'none', keyName: '', keyStart: '', tools: [REQUEST] } as ConnectorDraft };

/** A draft takes a while, and stays when the window is closed meanwhile. */
export const useMaking = create(() => ({ wish: '', url: '', key: '', draft: null as any, busy: false, saving: false, problem: '', done: '' }));
const put = useMaking.setState;

export function Make() {
  const { make: kind, wish } = useWhere(), m = useMaking();
  useEffect(() => { if (wish) { put({ wish, ...(kind === 'skill' ? { draft: null } : {}) }); goTo({ wish: '' }); } return () => put({ done: '' }); }, []);
  return <>
    <ButtonGroup label="What to make" options={[['connector', 'Connector'], ['skill', 'Skill']]} now={kind} onPick={make => { goTo({ make }); put({ draft: null, problem: '', done: '' }); }} />
    {m.done && <p className="quiet good">{m.done}</p>}
    <p className="quiet">{kind === 'skill' ? 'A skill is a set of instructions the model reads when a task calls for them. Say what it should be good at and a model on this PC writes a first version, or write it yourself.'
      : 'A connector lets the model use a service on the web. Say what you want to do with it and a model on this PC drafts the requests. You check them before anything is saved. It is a list of requests, never a program.'}</p>
    {!m.draft ? <Wish kind={kind} /> : kind === 'skill' ? <SkillForm d={m.draft} /> : <ConnectorForm d={m.draft} />}
  </>;
}
function Wish({ kind }: { kind: 'skill' | 'connector' }) {
  const { wish, url, busy, problem } = useMaking(), { defaults, models, model: chat } = usePick('defaults', 'models', 'model'), docs = kind === 'connector';
  const model = models.some(m => m.name === defaults.codeModel) ? defaults.codeModel : chat;
  const write = async (e: FormEvent) => {
    e.preventDefault();
    if (!wish.trim()) return;
    put({ busy: true, problem: '', done: '' });
    try { put({ draft: await remai.draft({ kind, wish, url: docs ? url.trim() : '', model }) }); } catch (err: any) { put({ problem: /abort/i.test(err.message) ? '' : clearError(err) }); }
    put({ busy: false });
  };
  return <>
    <form className="add" onSubmit={write}>
      <TextField data-keep="wish" label="What should it do" rows={3} raised place={docs ? 'For example: look up the weather for a place with open-meteo.com' : 'For example: review Unreal C++ for null pointers and missing UPROPERTY'} value={wish} onText={wish => put({ wish })} />
      {docs && <TextField data-keep="docs" label="Address of the documentation" raised place="Address of the documentation, for a much better draft" value={url} onText={url => put({ url })} />}
      <div>
        <Button kind="primary" type="submit" disabled={!model} busy={busy && 'Writing'}>Write a draft</Button>
        <Button kind="edged" onClick={() => (busy ? remai.stopDraft() : put({ draft: EMPTY[kind], problem: '' }))}>{busy ? 'Stop' : 'Start empty'}</Button>
        {busy && <WaitLine as="span">{`${model} is working on it`}</WaitLine>}
      </div>
      {busy && <LoadingCards n={2}>{url && docs ? 'Reading the documentation and writing the draft' : 'Writing the draft'}</LoadingCards>}
    </form>
    {problem && <p className="bad">{problem}</p>}
  </>;
}

/* ---------- Looking it over ---------- */
/** save: does it, and gives what is said about it. */
function Review({ word, save, children }: { word: string; save: () => Promise<string>; children: ReactNode }) {
  const { saving, problem } = useMaking();
  const done = async (e: FormEvent) => {
    e.preventDefault(); put({ saving: true, problem: '' });
    try { put({ done: await save(), draft: null, wish: '', url: '', key: '' }); } catch (err) { put({ problem: clearError(err) }); }
    put({ saving: false }); loadExtras();
  };
  return (
    <form className="details entry" onSubmit={done}>
      {children}
      <Answers><Button kind="primary" type="submit" busy={saving && 'Saving'}>{word}</Button><Button kind="edged" onClick={() => put({ draft: null, problem: '' })}>Back</Button></Answers>
      {problem && <p className="bad">{problem}</p>}
    </form>
  );
}
/** The parts of a draft that are filled in. */
function fields<T extends object>(o: T, change: (o: T) => void) {
  return {
    text: (key: keyof T, keep: string, more: TextFieldProps = {}) => <TextField data-keep={keep} value={String(o[key] ?? '')} onText={v => change({ ...o, [key]: v })} {...more} />,
    choice: (key: keyof T, label: string, options: Option[]) => <Dropdown label={label} options={options} value={String(o[key])} onPick={v => change({ ...o, [key]: v })} />
  };
}
function SkillForm({ d }: { d: SkillDraft }) {
  const { text } = fields(d, draft => put({ draft }));
  return (
    <Review word="Save skill" save={async () => `${await remai.makeSkill(d)} is saved and switched on.`}>
      <Labelled name="Name">{text('name', 'skillname')}</Labelled>
      <Labelled name="When to use it">{text('description', 'description', { rows: 3 })}</Labelled>
      <Labelled name="Instructions">{text('instructions', 'instructions', { rows: 14 })}</Labelled>
    </Review>
  );
}
const METHODS: Option[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => [m, m]), PLACES: Option[] = [['query', 'in the address'], ['path', 'in the path'], ['body', 'in the message']];
const swapped = <T,>(list: T[], i: number, now?: T) => list.flatMap((x, k) => (k !== i ? [x] : now === undefined ? [] : [now]));
function ConnectorForm({ d }: { d: ConnectorDraft }) {
  const { key } = useMaking(), change = (draft: ConnectorDraft) => put({ draft }), { text, choice } = fields(d, change), tool = (i: number, now?: Request) => change({ ...d, tools: swapped(d.tools, i, now) });
  let host = d.base;
  try { host = new URL(d.base).host; } catch { /* still being typed */ }
  return (
    <Review word="Save connector" save={async () => { await remai.makeConnector(d, key); return `${d.name} is saved. RemAI asks you before it uses it.`; }}>
      <p className="quiet">A model can be wrong about how a service works, so compare this with its documentation.</p>
      <Labelled name="Name">{text('name', 'cname')}</Labelled>
      <Labelled name="Address of the service">{text('base', 'cbase')}</Labelled>
      <Labelled name="Key">{choice('keyIn', 'Key', [['none', 'It needs no key'], ['header', 'Sent in a header'], ['query', 'Sent in the address']])}</Labelled>
      {d.keyIn !== 'none' && <>
        <Labelled name="What the service calls the key">{text('keyName', 'ckey')}</Labelled>
        {d.keyIn === 'header' && <Labelled name="What stands before the key">{text('keyStart', 'cstart')}</Labelled>}
        <Labelled name="Your key"><TextField data-keep="csecret" secret place="Paste your key" value={key} onText={key => put({ key })} /></Labelled>
        <p className="quiet">Saved encrypted on this PC and sent only to {host}.</p>
      </>}
      {d.tools.map((t, i) => <RequestForm key={i} t={t} i={i} change={now => tool(i, now)} />)}
      <Button onClick={() => change({ ...d, tools: [...d.tools, REQUEST] })}>Add a request</Button>
    </Review>
  );
}
function RequestForm({ t, i, change }: { t: Request; i: number; change: (now?: Request) => void }) {
  const { text, choice } = fields(t, change);
  return (
    <fieldset>
      {text('name', `tool${i}`, { label: 'Name of the request', place: 'Name, such as find_place' })}
      <div className="request">{choice('method', 'Method', METHODS)}{text('path', `path${i}`, { label: 'Path' })}<IconButton act="trash" label="Leave this request out" onClick={() => change()} /></div>
      {text('about', `about${i}`, { label: 'What it does', place: 'What it does' })}
      <div className="inputs">{t.inputs.map((x, j) => {
        const put = (now?: Input) => change({ ...t, inputs: swapped(t.inputs, j, now) }), own = fields(x, put);
        return <div key={j}>{own.text('name', `in${i}-${j}`, { label: 'Input' })}{own.choice('place', 'Where it goes', PLACES)}{own.text('about', `ia${i}-${j}`, { label: 'What the input is', place: 'What it is' })}<IconButton act="close" label="Remove this input" onClick={() => put()} /></div>;
      })}</div>
      <Button onClick={() => change({ ...t, inputs: [...t.inputs, { name: '', about: '', type: 'string', place: 'query', required: false }] })}>Add an input</Button>
    </fieldset>
  );
}
