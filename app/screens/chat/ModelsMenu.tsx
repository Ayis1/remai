// The menu of models next to the send button, and what is said about how a model sits on the graphics card.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button, IconButton, MenuItem, ButtonGroup, Tag } from '../../components';
import { remai } from '../../state/api';
import { fmt, gb } from '../../state/format';
import { asksClaude, atProject, CLAUDE, CLOUD, focusInput, itself, levelName, levelOf, memoryOf, MOST, openShop, pick, pickClaude, pickTalk, refreshModels, roomFor, setLevel, speedOf, talkId, thinker } from '../../state/models';
import { usePick } from '../../state/store';
import type { Model } from '../../state/types';

/** What RemAI knows about how a model sits on the card. Only what holds for the memory it uses now counts. */
export function FitMark({ m }: { m: Model }) {
  const { pc, fits, tuned } = usePick('pc', 'fits', 'tuned');
  if (!pc?.vram || !fits) return null;
  if (fits.now?.model === m.name) return <Tag tone="fits-now" pic="cpu" title={fits.now.doing}>Being fitted</Tag>;
  const r = fits.best[m.name]?.[memoryOf(m.name, { tuned, fits })];
  if (!r) return null;
  const how = r.layers ? `Up to ${r.layers}${r.total ? ` of ${r.total}` : ''} layers go on the graphics card` : r.fits ? 'All of it fits on the graphics card' : 'The way Ollama does it is the best for this model';
  return <Tag tone="good" pic="check" title={how + (r.at ? `. Tried on ${new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : '')}>Fitted</Tag>;
}
/** A model that is too big for the card and was not fitted yet has a line that leads to the fitting. One that simply fits needs no word. */
export function FitLink({ m, go }: { m: Model; go: () => void }) {
  const { pc, fits, tuned } = usePick('pc', 'fits', 'tuned');
  if (!pc?.vram || !fits || fits.now?.model === m.name || fits.best[m.name]?.[memoryOf(m.name, { tuned, fits })] || roomFor(m.size, pc)[0] === 'good') return null;
  return <Button kind="link" className="to-fit" label={`Fitting available for ${m.name}`} title="It is too big for your graphics card as a whole. RemAI can find out how many of its layers fit, so that it runs faster" onClick={e => { e.stopPropagation(); go(); }}>Fitting available</Button>;
}

// A click anywhere picks it, and green is the one in use. The name is a button in it, for the keyboard.
function Pick({ name, about, on, mark, link, end, talk, onPick }: { name: string; about: string; on: boolean; mark?: ReactNode; link?: ReactNode; end?: ReactNode; talk?: boolean; onPick: () => void }) {
  return (
    <div className={`pickrow${talk ? ' talkrow' : ''}${on ? ' used' : ''}`} onClick={onPick}>
      <div className="words">
        <button className="pick" aria-current={on || undefined}><span className="who"><span className="name"><b>{name}</b>{mark}</span><small>{about}</small></span></button>
        {link}
      </div>
      {end}
    </div>
  );
}
/** How much the chosen model thinks before it answers. It stands above the models, because it belongs to the one that is picked. */
function Think() {
  usePick('model', 'models', 'think', 'levels', 'defaults');
  const m = thinker(), now = levelOf(m), cloud = m === CLOUD;
  if (!m?.thinking) return null;
  const list = [...(cloud ? [''] : m.always ? [] : ['off']), ...(itself(m) ? m.levels! : Object.keys(MOST))];
  const about = cloud && !now ? 'As much as Claude decides.' : !now ? 'It answers at once.' : itself(m) ? now === m.usual ? 'As much as it usually does.' : 'More is slower, and better on hard questions.' : MOST[now] ? `Up to ${fmt.n(MOST[now])} tokens, then it answers.` : 'As long as it needs.';
  return (
    <div id="think">
      <div><b>Thinking</b><small>{about}</small></div>
      <ButtonGroup wide label="How much it thinks" options={list.map(l => [l, l === 'off' ? 'Off' : l ? levelName(l) : 'Usual'])} now={now || (cloud ? '' : 'off')} onPick={l => setLevel(cloud || l !== 'off', l === 'off' ? undefined : l)} />
    </div>
  );
}
export function ModelsMenu() {
  const { models, model, pace, claude, pull } = usePick('models', 'model', 'pace', 'claude', 'pull', 'projects', 'chat', 'project');
  const menu = useRef<HTMLDivElement>(null), pulling = pull && !pull.finished, project = atProject();
  const talks = (project?.hears ? project.talks || [] : []).filter(t => (t.open && t.hears) || t.id === project!.talk).slice(0, 4);
  // It opens to the side with more room, and scrolls when even that is too little.
  const fit = () => {
    const m = menu.current!, box = m.parentElement!.getBoundingClientRect(), above = box.top - 10 - 60, below = innerHeight - box.bottom - 10 - 12; // 60 is the bar at the top
    const under = below > above && m.scrollHeight + 2 > above;
    m.classList.toggle('opens-down', under); m.style.maxHeight = `${Math.max(120, Math.min(560, under ? below : above))}px`;
  };
  useLayoutEffect(fit);
  useEffect(() => { addEventListener('resize', fit); return () => removeEventListener('resize', fit); }, []);
  useLayoutEffect(() => { (menu.current!.querySelector<HTMLElement>('[aria-current]') || menu.current!.querySelector('button'))?.focus(); }, []);
  const choose = (fn: () => void) => () => { fn(); focusInput(); };
  const sizes = (m: Model) => `${gb(m.size)}${m.params ? ` · ${m.params}` : ''}${speedOf(m.name, pace)}${m.loaded ? ` · loaded${m.onCard != null && m.onCard < 0.995 ? `, ${fmt.pct(m.onCard)} on the card` : ''}` : ''}`;
  return (
    <div id="models" className="menu" ref={menu} onKeyDown={e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...menu.current!.querySelectorAll<HTMLElement>('.pick, .menu > button')];
      all.at((all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)) % all.length)!.focus();
    }}>
      <Think />
      {models.map(m => (
        <Pick key={m.name} name={m.name} about={sizes(m)} on={m.name === model} mark={<FitMark m={m} />} onPick={choose(() => pick(m.name))}
          link={<FitLink m={m} go={() => openShop({ tuning: m.name, split: true })} />}
          end={<IconButton act="sliders" label={`Settings of ${m.name}`} className="tuning" onClick={e => { e.stopPropagation(); openShop({ tuning: m.name }); }} />} />
      ))}
      <Pick name={CLAUDE} on={asksClaude()} onPick={pickClaude} about={claude.state && claude.state !== 'ready' ? 'Set it up first' : 'Your own Claude Code, on your Claude plan'} />
      {talks.map(t => <Pick key={t.id} talk name={t.title} on={talkId() === t.id} onPick={choose(() => pickTalk(t.id))} about={`Your conversation in Claude, ${!t.open ? 'not open now' : t.busy ? 'at work now' : 'open now'}`} />)}
      {models.some(m => m.loaded) && <><hr /><MenuItem under="The next message loads the model again." onClick={async e => { e.stopPropagation(); await remai.unload(); setTimeout(refreshModels, 400); }}>Free the graphics memory</MenuItem></>}
      <MenuItem pic="plus" className="stay" onClick={e => { e.stopPropagation(); openShop({ adding: !pulling }); }}>
        {pulling ? `Downloading ${pull.name}${pull.total ? `, ${Math.round((pull.completed / pull.total) * 100)}%` : ''}` : models.length ? 'Add models' : 'Get your first model'}
      </MenuItem>
    </div>
  );
}
