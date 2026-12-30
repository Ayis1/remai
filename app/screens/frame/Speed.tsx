// How fast models may be, for the whole app: chats, jobs from Claude and work at set times. More speed for them
// leaves less of the PC for everything else. What each step does is in lib/room.js.
import { useEffect, useState } from 'react';
import { Gauge, Icon, Shares, Steps } from '../../components';
import { remai } from '../../state/api';
import { gb } from '../../state/format';
import { set, useApp } from '../../state/store';
import { openMenu } from './Menu';

type Speed = 'whisper' | 'quiet' | 'shared' | 'full';
interface Spread { places: Record<Speed, { card: number; memory: number; disk: number }>; pace: Partial<Record<Speed, number>> }
// From the slowest to the fastest.
const SPEEDS: { id: Speed; name: string; pace: string; models: string; pc: string }[] = [
  { id: 'whisper', name: 'Minimal', pace: 'Slowest', models: 'Run mostly from your SSD, so answers take a while.', pc: 'Barely notices. The graphics card and most of the memory stay free.' },
  { id: 'quiet', name: 'Low', pace: 'Slow', models: 'Run on the processor, with the memory that is free.', pc: 'Works as usual. The graphics card stays free.' },
  { id: 'shared', name: 'Balanced', pace: 'Medium', models: 'Use up to half of the graphics card. Small ones stay quick.', pc: 'May feel a little slower during an answer.' },
  { id: 'full', name: 'Max', pace: 'Fastest', models: 'Use all of the graphics card they can get.', pc: 'Feels slower during an answer. Best when you are away.' }
];
/** Which step holds now. */
export const speedOf = (d: Record<string, any>) => SPEEDS.find(s => s.id === (d.fullSpeed !== false ? 'full' : d.mode)) || SPEEDS[1];
export const speedName = (id: string) => SPEEDS.find(s => s.id === id)?.name || id;
const keep = async (id: Speed) => { const patch = id === 'full' ? { fullSpeed: true } : { fullSpeed: false, mode: id }; set(s => ({ defaults: { ...s.defaults, ...patch } })); await remai.settings(patch); };
const perSecond = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} /s`;

function Speeds() {
  const now = useApp(s => speedOf(s.defaults)), model = useApp(s => s.model), busy = useApp(s => s.busy.size > 0 || s.list.some(c => c.job?.state === 'running')), [known, setKnown] = useState<Spread | null>(null), p = known?.places[now.id], pace = known?.pace || {};
  useEffect(() => { let here = true; if (model) remai.spread(model).then((k: Spread | null) => { if (here) setKnown(k); }); return () => { here = false; }; }, [model]);
  return (
    <div className="speeds" onClick={e => e.stopPropagation()}>
      <header><b>{now.name}</b><span>{now.pace}</span></header>
      <Steps label="Speed of the models" now={now.id} onPick={keep} ends={['Slower', 'Faster']} options={SPEEDS.map(s => [s.id, s.name, pace[s.id] ? perSecond(pace[s.id]!) : ''])} />
      <dl><dt><Icon name="bolt" />Models</dt><dd>{now.models}</dd><dt><Icon name="cpu" />Your PC</dt><dd>{now.pc}</dd></dl>
      {busy && <p className="later">An answer is being written now. It finishes this step as it is. Another speed counts from its next step, or from your next message.</p>}
      <footer>
        <small>{model ? `Where ${model} runs` : 'Choose a model to see where it runs'}</small>
        <Shares label={`${model || 'A model'} at ${now.name}`} parts={[['Graphics card', p?.card || 0], ['Memory', p?.memory || 0], ['SSD', p?.disk || 0]]} say={gb} />
        {Object.keys(pace).length > 0 && <small>{pace[now.id] ? `${perSecond(pace[now.id]!).replace(' /s', '')} tokens per second in its last answer at ${now.name}` : '\u00a0'}</small>}
      </footer>
    </div>
  );
}
export function SpeedRow() {
  const now = useApp(s => speedOf(s.defaults)), open = useApp(s => s.menu?.owner === 'speed');
  return (
    <button type="button" id="speed" className="row" aria-haspopup="dialog" aria-expanded={open} title="How fast models run, and how much of your PC they take"
      onClick={e => { e.stopPropagation(); openMenu(e.currentTarget, 'speed', <Speeds />); }}>
      <Gauge at={SPEEDS.indexOf(now) + 1} of={SPEEDS.length} /><span className="grow">Speed</span><span className="now">{now.name}</span>
    </button>
  );
}
