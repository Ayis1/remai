// The user's shortcuts: /name puts a saved prompt in.
import { useState, type FormEvent } from 'react';
import { Answers, Button, Cut, Entry, Labelled, RemoveButton, TextField, Window } from '../../components';
import { remai } from '../../state/api';
import { promptsOf } from '../../state/compose';
import { focusInput } from '../../state/models';
import { set, usePick } from '../../state/store';

interface Prompt { name: string; text: string }
export function Prompts() {
  const { promptsOpen } = usePick('promptsOpen');
  return <Window id="prompts" label="Your shortcuts" name="Your shortcuts" open={promptsOpen} onClose={() => { set({ promptsOpen: false }); focusInput(); }}><List /></Window>;
}
function List() {
  const list = promptsOf(usePick('prompts').prompts), [at, setAt] = useState<number | null>(null); // the one that is being changed, or -1 for a new one
  const store = async (next: Prompt[]) => { set({ prompts: next }); await remai.settings({ prompts: next }); setAt(null); };
  const save = (i: number) => (p: Prompt) => {
    if (list.some((x, k) => x.name === p.name && k !== i)) return `There is already one called /${p.name}.`;
    store(i < 0 ? [...list, p] : list.map((x, k) => (k === i ? p : x)));
    return '';
  };
  return (
    <div className="scroll">
      <p className="quiet">Write / in a message to use one. What the model gets is the whole text, and you see it in the chat.</p>
      {list.map((p, i) => (at === i ? <Form key={p.name} start={p} save={save(i)} cancel={() => setAt(null)} /> : (
        <Entry key={p.name} name={`/${p.name}`} about={<Cut>{p.text.replace(/\s+/g, ' ')}</Cut>}><Button onClick={() => setAt(i)}>Change</Button><RemoveButton label={`Remove /${p.name}`} onRemove={() => store(list.filter(x => x !== p))} /></Entry>
      )))}
      {at === -1 ? <Form start={{ name: '', text: '' }} save={save(-1)} cancel={() => setAt(null)} /> : <Button onClick={() => setAt(-1)}>New shortcut</Button>}
    </div>
  );
}
/** save: says what is wrong, or nothing when it is kept. */
function Form({ start, save, cancel }: { start: Prompt; save: (p: Prompt) => string; cancel: () => void }) {
  const [name, setName] = useState(start.name), [text, setText] = useState(start.text), [wrong, setWrong] = useState('');
  const done = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim().replace(/^\//, '').toLowerCase().replace(/\s+/g, '-');
    setWrong(!n ? 'Give it a name.' : !text.trim() ? 'Write what it says.' : save({ name: n, text: text.trim() }));
  };
  return (
    <form className="details entry" onSubmit={done}>
      <Labelled name="Name"><TextField autoFocus place="explain" value={name} onText={setName} /></Labelled>
      <Labelled name="What it says" about="{details} is where the rest of your message goes. Without it, that comes last."><TextField rows={6} place={'Explain this in plain words:\n\n{details}'} value={text} onText={setText} /></Labelled>
      <p className="bad">{wrong}</p>
      <Answers><Button kind="primary" type="submit">Save</Button><Button kind="edged" onClick={cancel}>Cancel</Button></Answers>
    </form>
  );
}
