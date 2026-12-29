// The rules of a project: what always holds, parts of its documents, and files that are not to be changed.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AddLine, Answers, Button, Fold, IconButton, Labelled, TextField } from '../../components';
import { remai } from '../../state/api';
import { clearError, plural, when } from '../../state/format';
import { same } from '../../state/store';
import type { Project } from '../../state/types';

interface Topic { name: string; file: string; heading: string; when: string[] }
interface Rule extends Topic { id: string; kind: 'rule' | 'topic' | 'limit'; text: string }
interface Known { items: Rule[]; stale: string[]; log: { id: string; by: string; at: number; why?: string; undone?: boolean; steps: { was?: Rule; now?: Rule }[] }[] }
export const topicText = (t: Topic) => `${t.name}: “${t.heading}” in ${t.file}${t.when.length ? `, for ${t.when.join(', ')}` : ''}`;
const KINDS: [Rule['kind'], string, string][] = [
  ['rule', 'Rules', 'What always holds, such as: Balance belongs in the data files, not in the code.'],
  ['topic', 'Topics', 'Parts of your own documents, given to jobs on the files they are for. Claude can add these too.'],
  ['limit', 'Not to be changed', 'Files the models may not change, such as Docs/ or *.lock']
];

export function Rules({ p }: { p: Project }) {
  const [r, setR] = useState<Known | null>(null), [problem, setProblem] = useState(''), count = (k: string) => r!.items.filter(i => i.kind === k).length;
  const look = async () => { const fresh = await remai.rules(p.id).catch(() => null); if (fresh) setR(was => same(was, fresh)); };
  useEffect(() => { look(); const t = setInterval(look, 2000); return () => clearInterval(t); }, [p.id]); // Claude can change them meanwhile
  /** Says whether it worked. */
  const attempt = async (fn: () => Promise<unknown>) => { try { await fn(); setProblem(''); await look(); return true; } catch (e) { setProblem(clearError(e)); return false; } };
  const change = (what: object) => attempt(() => remai.writeRules(p.id, what));
  const about = !r ? 'Reading them' : r.stale.length ? 'Something needs a look'
    : r.items.length ? `${plural(count('rule'), 'rule')}, ${plural(count('topic'), 'topic')} and ${plural(count('limit'), 'limit')}, given to every job` : 'None yet. Ask Claude in this project to write them, or add the first one yourself.';
  const bad = problem && <Problem>{problem}</Problem>, [topicOpen, setTopicOpen] = useState(false);
  return (
    <Fold name="Project rules" about={about}>
      {r?.stale.map(s => <p key={s} className="why">{s} Ask Claude to check the rules.</p>)}
      {r && KINDS.map(([kind, name, words]) => [
        <h4 key={kind}>{name}</h4>, <small key={kind + 'about'}>{words}</small>,
        ...r.items.filter(i => i.kind === kind).map(i => (
          <div key={i.id} className="rule">
            {kind === 'topic' ? <span>{topicText(i)}</span> : <RuleText rule={i} save={text => change(text.trim() ? { change: [{ id: i.id, text }] } : { remove: [i.id] })} />}
            <IconButton act="close" label={`Remove ${i.id}`} onClick={() => change({ remove: [i.id] })} />
          </div>
        )),
        kind === 'topic' ? <TopicForm key="add-topic" open={topicOpen} setOpen={setTopicOpen} change={change}>{topicOpen && bad}</TopicForm>
          : <AddLine key={'add' + kind} place={kind === 'rule' ? 'Add a rule' : 'Add a file or folder'} onAdd={text => change({ add: [{ kind, text }] })} />
      ])}
      {r && r.log.length > 0 && (
        <details><summary>Changes</summary>{r.log.map(e => (
          <div key={e.id} className="rule">
            <div>
              <b>{e.by === 'claude' ? 'Claude' : 'You'}, {when(e.at)}{e.why ? `: ${e.why}` : ''}</b>
              {e.steps.map((x, i) => [x.was && <del key={`-${i}`}>{said(x.was)}</del>, x.now && <ins key={`+${i}`}>{said(x.now)}</ins>])}
            </div>
            {e.undone ? <small>Undone</small> : <Button pic="retry" onClick={() => attempt(() => remai.undoRule(p.id, e.id))}>Undo</Button>}
          </div>
        ))}</details>
      )}
      {!topicOpen && bad}
    </Fold>
  );
}
const said = (i: Rule) => (i.kind === 'topic' ? topicText(i) : i.text);
function Problem({ children }: { children: ReactNode }) {
  const at = useRef<HTMLParagraphElement>(null);
  useEffect(() => { at.current!.scrollIntoView({ block: 'nearest' }); }, [children]);
  return <p ref={at} className="bad">{children}</p>;
}
/** Kept when the field is left. An empty one is removed. */
function RuleText({ rule, save }: { rule: Rule; save: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState(rule.text), box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (document.activeElement !== box.current) setText(rule.text); }, [rule.text]);
  return <TextField ref={box} label={rule.id} small rows={Math.ceil(rule.text.length / 52) || 1} value={text} onText={setText} onBlur={async () => { if (text !== rule.text && !await save(text)) box.current?.focus(); }} />;
}
// A topic needs a document and a heading in it, so it has a small form of its own.
const BLANK = { name: '', file: '', heading: '', when: '' };
function TopicForm({ open, setOpen, change, children }: { open: boolean; setOpen: (on: boolean) => void; change: (what: object) => Promise<boolean>; children: ReactNode }) {
  const [t, setT] = useState(BLANK), form = useRef<HTMLFormElement>(null);
  const field = (key: keyof typeof BLANK, name: string, place: string, about?: string) => <Labelled name={name} about={about}><TextField name={key} place={place} value={t[key]} autoFocus={key === 'name'} onText={v => setT({ ...t, [key]: v })} /></Labelled>;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const empty = (['name', 'file', 'heading'] as const).find(k => !t[k].trim());
    if (empty) return form.current!.querySelector<HTMLInputElement>(`[name=${empty}]`)!.focus();
    if (await change({ add: [{ kind: 'topic', name: t.name, file: t.file, heading: t.heading, when: t.when.split(',').map(w => w.trim()).filter(Boolean) }] })) { setT(BLANK); setOpen(false); }
  };
  if (!open) return <div><Button pic="plus" onClick={() => setOpen(true)}>Add a topic</Button></div>;
  return (
    <div>
      <form ref={form} className="details topic" onSubmit={save}>
        {field('name', 'Name', 'Damage')}
        {field('file', 'Document', 'Docs/MASTER.md', 'A text file in this project')}
        {field('heading', 'Heading', 'How damage works', 'The part under this heading is given to the model')}
        {field('when', 'For work on (optional)', 'Source/Combat/, *.json', 'Files or folders, with commas between them. Without any, a model reads it when it sees fit.')}
        <Answers><Button kind="primary" type="submit">Add topic</Button><Button kind="edged" onClick={() => { setT(BLANK); setOpen(false); }}>Cancel</Button></Answers>
        {children}
      </form>
    </div>
  );
}
