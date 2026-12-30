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
  { id: 'whisper', name: 'Minimal', pace: 'Slowest', models: 'Very slow. They are read from your SSD while they work.', pc: 'All yours. The graphics card and nearly all memory stay free.' },
  { id: 'quiet', name: 'Low', pace: 'Slow', models: 'Slow. They run on the processor instead of the graphics card.', pc: 'Runs as usual. The graphics card stays free, but free memory is used.' },
  { id: 'shared', name: 'Balanced', pace: 'Medium', models: 'Quick when they are small, slower when they are big.', pc: 'A little slower. About half of the graphics card stays free.' },
  { id: 'full', name: 'Full', pace: 'Fastest', models: 'As fast as this PC can. Best when you are away.', pc: 'Noticeably slower. The graphics card is taken.' }
];
/** Which step holds now. */
export const speedOf = (d: Record<string, any>) => SPEEDS.find(s => s.id === (d.fullSpeed !== false ? 'full' : d.mode)) || SPEEDS[1];
const keep = async (id: Speed) => { const patch = id === 'full' ? { fullSpeed: true } : { fullSpeed: false, mode: id }; set(s => ({ defaults: { ...s.defaults, ...patch } })); await remai.settings(patch); };
const perSecond = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} /s`;

function Speeds() {
  const now = useApp(s => speedOf(s.defaults)), model = useApp(s => s.model), [known, setKnown] = useState<Spread | null>(null), p = known?.places[now.id], pace = known?.pace || {};
  useEffect(() => { let here = true; if (model) remai.spread(model).then((k: Spread | null) => { if (here) setKnown(k); }); return () => { here = false; }; }, [model]);
  return (
    <div className="speeds" onClick={e => e.stopPropagation()}>
      <header><b>{now.name}</b><span>{now.pace}</span></header>
      <Steps label="Speed of the models" now={now.id} onPick={keep} ends={['Slower', 'Faster']} options={SPEEDS.map(s => [s.id, s.name, pace[s.id] ? perSecond(pace[s.id]!) : ''])} />
      <dl><dt><Icon name="bolt" />Models</dt><dd>{now.models}</dd><dt><Icon name="cpu" />Your PC</dt><dd>{now.pc}</dd></dl>
      <footer>
        <small>{model ? `Where ${model} sits` : 'Choose a model to see where it sits'}</small>
        <Shares label={`${model || 'A model'} at ${now.name}`} parts={[['Graphics card', p?.card || 0], ['Memory', p?.memory || 0], ['SSD', p?.disk || 0]]} say={gb} />
        <small>{Object.keys(pace).length ? '/s: tokens a second in its last answer at that speed' : 'After an answer you see its tokens a second here'}</small>
      </footer>
    </div>
  );
}
export function SpeedRow() {
  const now = useApp(s => speedOf(s.defaults)), open = useApp(s => s.menu?.owner === 'speed');
  return (
    <button type="button" id="speed" className="row" aria-haspopup="dialog" aria-expanded={open} title={`Models: ${now.models} Your PC: ${now.pc}`}
      onClick={e => { e.stopPropagation(); openMenu(e.currentTarget, 'speed', <Speeds />); }}>
      <Gauge at={SPEEDS.indexOf(now) + 1} of={SPEEDS.length} /><span className="grow">Speed</span><span className="now">{now.name}</span>
    </button>
  );
}
