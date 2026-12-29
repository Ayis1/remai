// The split screen next to the chat, see state/stage.ts.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton } from '../../components';
import { remai } from '../../state/api';
import { clearError, plural } from '../../state/format';
import { focusInput } from '../../state/models';
import { addressOf, changeStage, closeStage } from '../../state/stage';
import { get, set, usePick } from '../../state/store';
import type { Page } from '../../state/types';

function Top({ page }: { page: Page }) {
  const { stage, servers, chat } = usePick('stage', 'servers', 'chat'), [folded, setFolded] = useState(true), server = page.project && servers.find(s => s.project === page.project);
  const save = async () => {
    try { const f = await remai.saveApp(page.app, page.name); if (f) changeStage({ note: `Saved as ${f}.` }); } catch (e) { changeStage({ note: clearError(e) }); }
  };
  const repair = () => { set({ text: `${page.name} goes wrong:\n${stage.problems.join('\n')}\nRepair it.` }); focusInput(); };
  return (
    <header>
      <div className="bar drag">
        <b title={page.name}>{page.name}</b>
        <IconButton act="retry" label={page.app ? 'Start it again' : 'Load the page again'} onClick={() => changeStage({ turn: stage.turn + 1, problems: [] })} />
        {page.app && !page.loose && <IconButton act="save" label="Save it as a file" onClick={save} />}
        {page.url && <IconButton act="out" label="Open it in your browser" onClick={() => remai.openOutside(page.url)} />}
        <IconButton act="close" label="Close the split screen (Ctrl J)" onClick={closeStage} />
      </div>
      {/* Where a page of this PC comes from. It is only shown, because the page follows from what runs. */}
      {page.url && <p className="from"><Icon name="globe" /><span>{page.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span></p>}
      {server && <p className="serving"><i className="light on" /><span>{server.command}</span><Button doing="Stopping" onClick={async () => { await remai.stopServer(page.project); changeStage({ open: false, page: null }); }}>Stop it</Button></p>}
      {stage.note && <p className="quiet">{stage.note}</p>}
      {stage.problems.length > 0 && (
        <details className="wrong" open={!folded} onToggle={e => setFolded(!e.currentTarget.open)}>
          <summary>{plural(stage.problems.length, 'problem')}</summary><pre>{stage.problems.join('\n')}</pre>
          {chat && !page.loose && <Button onClick={repair}>Ask the model to repair it</Button>}
        </details>
      )}
    </header>
  );
}
export function Stage() {
  const { stage } = usePick('stage'), { page, open, turn, wide } = stage, box = useRef<HTMLElement>(null), frame = useRef<HTMLIFrameElement>(null), [pulled, setPulled] = useState(false), on = open && !!page;
  const width = (w: number) => Math.round(Math.max(320, Math.min(w, innerWidth - (document.getElementById('sidebar')!.offsetWidth || 0) - 380)));
  const [, resized] = useState(0);
  useEffect(() => { const fn = () => resized(n => n + 1); addEventListener('resize', fn); return () => removeEventListener('resize', fn); }, []);
  useLayoutEffect(() => { if (on && wide) box.current!.style.width = width(wide) + 'px'; });
  // What the page in it says: that it loaded, and what goes wrong.
  useEffect(() => {
    if (!on || !page.app) return;
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== `remai-app://${page.app}`) return;
      const { remai: kind, text } = e.data || {}, { problems } = get().stage;
      if (kind === 'error' && problems.length < 20 && !problems.includes(text)) changeStage({ problems: [...problems, String(text)] });
      if (kind === 'ready') remai.appSaid(page.app, problems);
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, [on, page]);
  return (
    <section id="stage" ref={box} aria-label="Split screen" hidden={!on} className={pulled ? 'pulled' : undefined}>
      {on && <>
        <Top page={page} />
        {/* Pull the edge to share the room. */}
        <div className="grip" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setPulled(true); }} onPointerMove={e => { if (pulled) changeStage({ wide: width(innerWidth - e.clientX) }); }}
          onPointerUp={() => { setPulled(false); remai.settings({ stage: get().stage.wide }); }} />
        {/* Its own origin, so it cannot reach this window. */}
        <iframe key={`${addressOf(page)} ${turn}`} ref={frame} title="" name="stage" aria-label={page.name} sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock" src={addressOf(page)} />
      </>}
    </section>
  );
}
