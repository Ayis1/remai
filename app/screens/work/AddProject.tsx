import { useEffect, useState } from 'react';
import { Button, Cut, EmptyState, Entry, LoadingCards, Window } from '../../components';
import { remai } from '../../state/api';
import { loadExtras } from '../../state/extras';
import { clearError, listed, plural, when } from '../../state/format';
import { set, useApp } from '../../state/store';
import { go, loadProjects } from '../../state/work';

export function AddProject() {
  const open = useApp(s => s.adding);
  return (
    <Window id="adding" label="Add a project" name="Add a project" about="Your models and Claude can then work together in its folder." open={open} onClose={() => set({ adding: false })}><Folders /></Window>
  );
}
function Folders() {
  const [found, setFound] = useState<any[] | null>(null), [wrong, setWrong] = useState('');
  useEffect(() => { remai.claudeProjects().catch(() => []).then(setFound); }, []);
  const add = async (folder?: string) => {
    setWrong('');
    const p = await remai.addProject(folder).catch(e => { setWrong(clearError(e)); return null; });
    loadExtras();
    if (p) { await loadProjects(); go(p.id); }
  };
  return <>
    <div className="scroll">
      {!found ? <LoadingCards n={3}>Looking for folders Claude has worked in</LoadingCards> : <>
        <p className="bad">{wrong}</p>
        {found.length > 0 ? <>
          <h3>Folders Claude has worked in</h3>
          {found.map(p => (
            <Entry key={p.folder} name={p.name} about={[<Cut key="f">{p.folder}</Cut>, listed(p.threads && `${plural(p.threads, 'thread')} in Claude`, p.at && `last used ${when(p.at)}`)]}>
              <Button kind="primary" label={`Add ${p.name}`} doing="Adding" onClick={() => add(p.folder)}>Add</Button>
            </Entry>
          ))}
        </> : <EmptyState pic="folder" name="Nothing new">Every folder Claude has worked in is already added. You can pick any other folder.</EmptyState>}
      </>}
    </div>
    <footer><p className="quiet">Models may change files in a project you add. You can undo every change, or switch this off in its settings.</p><Button pic="folder" onClick={() => add()}>Pick another folder</Button></footer>
  </>;
}
