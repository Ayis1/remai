// The pill at the bottom of the list. The switch is for Full speed only. A press on the words opens the modes,
// one of which holds whenever Full speed is off. What each mode does is in lib/room.js.
import { useEffect, useState } from 'react';
import { Icon, MenuItem, Shares, Toggle, type IconName } from '../../components';
import { remai } from '../../state/api';
import { gb } from '../../state/format';
import { get, set, useApp } from '../../state/store';
import { closeMenu, openMenu } from './Menu';

type Mode = 'shared' | 'quiet' | 'whisper';
type Places = Record<Mode, { card: number; memory: number; disk: number }>;
const MODES: [Mode, string, IconName, string][] = [
  ['shared', 'Shared', 'half', 'Up to half of your graphics card. For small games and work beside it.'],
  ['quiet', 'Quiet', 'moon', 'Keeps off your graphics card, and uses the memory that is free. Slow.'],
  ['whisper', 'Whisper', 'feather', 'Hardly any memory either, for the biggest games. Very slow.']
];
const modeOf = (d: Record<string, any>) => MODES.find(([id]) => id === d.mode) || MODES[1];
const keep = async (patch: { fullSpeed?: boolean; mode?: Mode }) => { set(s => ({ defaults: { ...s.defaults, ...patch } })); await remai.settings(patch); };

/** Where the model of the message box would sit in each mode, as the PC is right now. */
function Modes() {
  const { mode, fullSpeed } = useApp(s => s.defaults), model = useApp(s => s.model), [places, setPlaces] = useState<Places | null>(null), now = modeOf({ mode })[0];
  useEffect(() => { let here = true; if (model) remai.spread(model).then((p: Places | null) => { if (here) setPlaces(p); }); return () => { here = false; }; }, [model]);
  const pick = (mode: Mode) => { keep({ mode, fullSpeed: false }); closeMenu(); };
  return <>
    <p>{fullSpeed !== false ? 'Full speed is on. Pick a mode to leave it.' : 'How far models step back'}</p>
    {MODES.map(([id, name, pic, about]) => {
      const p = places?.[id];
      return (
        <MenuItem key={id} pic={pic} on={fullSpeed === false && now === id} onClick={() => pick(id)}>
          {name}<small>{about}</small>
          <Shares label={`${model || 'A model'} in ${name}`} parts={[['Graphics card', p?.card || 0], ['Memory', p?.memory || 0], ['SSD', p?.disk || 0]]} say={gb} />
        </MenuItem>
      );
    })}
    <p className="under">{model ? `Where ${model} would sit right now` : 'Choose a model to see where it would sit'}</p>
  </>;
}
/** For the whole app: chats, jobs from Claude and work at set times. */
export function Speed() {
  const d = useApp(s => s.defaults), on = d.fullSpeed !== false, [, name, pic, about] = modeOf(d), open = useApp(s => s.menu?.owner === 'modes');
  return (
    <div id="full-speed" className="row">
      <button type="button" className="grow" aria-haspopup="menu" aria-expanded={open} title={on ? 'Models use your graphics card, so games run badly. Best overnight. Click to pick another mode.' : `${about} Click to pick another mode.`}
        onClick={e => { e.stopPropagation(); openMenu(e.currentTarget.parentElement!, 'modes', <Modes />); }}>
        <Icon name={on ? 'bolt' : pic} /><span>Full speed<small>{on ? `Then back to ${name}` : `${name} mode`}</small></span>
      </button>
      <Toggle on={on} label="Full speed" onChange={fullSpeed => { if (get().menu) closeMenu(); return keep({ fullSpeed }); }} />
    </div>
  );
}
