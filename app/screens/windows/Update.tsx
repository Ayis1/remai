/* A newer version of RemAI: the row in the side bar that says so, and the window that installs it. */
import { Button, Icon, WaitLine, Window } from '../../components';
import { remai } from '../../state/api';
import { plural } from '../../state/format';
import { set, usePick } from '../../state/store';

/** Only a version whose tests passed is offered. While it is installed, or when that failed, the row stays. */
export function UpdateRow() {
  const u = usePick('update').update;
  if (!u || (u.state !== 'passed' && !u.doing && !u.problem)) return null;
  return (
    <button type="button" id="open-update" className="row" title="A newer version of RemAI is ready" onClick={() => set({ updateOpen: true })}>
      <Icon name="retry" /><span className="grow">Update</span><span className="set">{u.doing ? 'Working' : u.problem ? 'Did not work' : 'Ready'}</span>
    </button>
  );
}
export function Update() {
  const { update: u, updateOpen } = usePick('update', 'updateOpen'), news: string[] = u?.news || [];
  const start = async () => { set({ update: await remai.update() }); };
  return (
    <Window id="update" label="Update RemAI" name="Update RemAI" about={!u ? 'You have the newest version' : u.from ? `From version ${u.from} to ${u.from + news.length}` : `${plural(news.length, 'change')} since your version`} open={updateOpen} onClose={() => set({ updateOpen: false })}>
      <div className="scroll">
        <ul className="news">{news.map((n, i) => <li key={i}>{n}</li>)}</ul>
        {u?.problem && <p className="bad" role="alert">It did not work, and your version is as it was. {u.problem}</p>}
      </div>
      <footer>
        {u?.doing ? <WaitLine>{u.doing}. RemAI closes and opens again by itself.</WaitLine>
          : <p className="quiet">It waits until no job or answer is running, then closes RemAI and opens it again. That takes about two minutes.</p>}
        {!u?.doing && <Button kind="edged" onClick={() => set({ updateOpen: false })}>Not now</Button>}
        {!u?.doing && <Button kind="primary" pic="retry" disabled={!u || u.state !== 'passed'} onClick={start}>{u?.problem ? 'Try again' : 'Update and reopen'}</Button>}
      </footer>
    </Window>
  );
}
