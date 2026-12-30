import { useState } from 'react';
import type { StoryObj } from '@storybook/react-vite';
import { Answers, Button, ConfirmButton, CopyButton, Crumbs, Gauge, IconButton, MenuItem, Pressed, RemoveButton, Steps, Toggle } from '../app/components';

export default { title: 'What can be pressed' };
const no = () => {};

export const Buttons: StoryObj = {
  parameters: { of: ['Button'], about: 'One primary button in a place, for what one most likely wants. Chips for everything beside it.' },
  render: () => <><Button kind="primary" pic="play">Start</Button><Button kind="edged">Cancel</Button><Button kind="plain">Change key</Button><Button pic="retry">Try again</Button><Button kind="link">Choose another model</Button><Button kind="primary" disabled>Not yet</Button></>
};
export const AtWork: StoryObj = {
  name: 'A button at work',
  parameters: { about: 'A pressed button says what it is doing.' },
  render: () => <><Button kind="primary" busy="Connecting">Connect Claude</Button><Button doing="Stopping" onClick={() => new Promise(done => setTimeout(done, 2000))}>Stop</Button></>
};
export const IconButtons: StoryObj = {
  name: 'Icon buttons',
  parameters: { of: ['IconButton', 'CopyButton'], about: 'Always with words for the tooltip and for who cannot see it.' },
  render: () => <>{(['edit', 'trash', 'close', 'sliders'] as const).map(k => <IconButton key={k} act={k} label={k} />)}<CopyButton text="Copied from the storybook" /></>
};
export const PressTwice: StoryObj = {
  name: 'Press twice',
  parameters: { of: ['RemoveButton', 'ConfirmButton'], about: 'What takes something away asks once more, in the same spot.' },
  render: () => <><RemoveButton label="Remove it" onRemove={no} /><ConfirmButton pic="trash" words="Remove? Jobs are kept" onConfirm={no}>Remove from the list</ConfirmButton></>
};
function Switch({ start, label }: { start: boolean; label: string }) { const [on, setOn] = useState(start); return <Toggle on={on} label={label} onChange={setOn} />; }
export const OnOrOff: StoryObj = {
  name: 'On or off',
  parameters: { of: ['Toggle'], about: 'It shows the new state at once, and goes back when the change did not work.' },
  render: () => <><Switch start label="On" /><Switch start={false} label="Off" /></>
};
function Days() { const [on, setOn] = useState(['Monday']); return <>{['Monday', 'Tuesday'].map(d => <Pressed key={d} on={on.includes(d)} onClick={() => setOn(on.includes(d) ? on.filter(x => x !== d) : [...on, d])}>{d}</Pressed>)}</>; }
export const PickSeveral: StoryObj = { name: 'Pick several', parameters: { of: ['Pressed'], about: '' }, render: () => <Days /> };
export const WhereOneIs: StoryObj = { name: 'Where one is', parameters: { of: ['Crumbs'], about: '' }, render: () => <Crumbs steps={[['Work', no], ['MMO', no]]} last="Combat" /> };
export const Menu: StoryObj = {
  parameters: { of: ['MenuItem'], about: 'With a picture, with a line below, or as a choice with a tick.' },
  render: () => <div className="menu"><MenuItem pic="rename" onClick={no}>Rename</MenuItem><MenuItem on onClick={no}>Every project</MenuItem><MenuItem on={false} under="C:/Projects/MMO" onClick={no}>MMO</MenuItem><hr /><MenuItem pic="trash" className="bad" onClick={no}>Delete</MenuItem></div>
};
export const ButtonRow: StoryObj = { name: 'A row of buttons', parameters: { of: ['Answers'], about: '' }, render: () => <Answers><Button kind="primary">Allow</Button><Button kind="edged">No</Button></Answers> };
function HowFast() { const all = ['Minimal', 'Low', 'Balanced', 'Full'], [now, setNow] = useState('Balanced'); return <div style={{ width: 340 }}><Steps label="Speed" ends={['Slower', 'Faster']} now={now} onPick={setNow} options={all.map((n, i) => [n, n, `${(i + 1) * 9} /s`])} /><Gauge at={all.indexOf(now) + 1} of={4} /></div>; }
export const FromLittleToMuch: StoryObj = { name: 'From little to much', parameters: { of: ['Steps', 'Gauge'], about: 'For a choice with an order, so that the more is seen before it is read. The small sign shows the same.' }, render: () => <HowFast /> };
