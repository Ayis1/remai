import { useState } from 'react';
import type { StoryObj } from '@storybook/react-vite';
import { ButtonGroup } from '../app/components';

export default { title: 'Button group' };

function Group({ of, at = 0, wide }: { of: string[]; at?: number; wide?: boolean }) {
  const [now, setNow] = useState(of[at]);
  return <ButtonGroup wide={wide} label={of.join(', ')} options={of.map(o => [o, o])} now={now} onPick={setNow} />;
}

export const Two: StoryObj = { parameters: { of: ['ButtonGroup'], about: 'One of a few, side by side. Click, or use the arrow keys. For more than five, or for long words, take a dropdown.' }, render: () => <Group of={['Once, now', 'Repeat']} /> };
export const Three: StoryObj = { parameters: { about: 'As the pages of a window.' }, render: () => <Group of={['Yours', 'Browse', 'Make your own']} at={1} /> };
export const Wide: StoryObj = { parameters: { about: 'wide fills its place, in equal parts.' }, render: () => <div style={{ width: 380 }}><Group wide of={['Low', 'Medium', 'High', 'Very high']} at={3} /></div> };
export const Five: StoryObj = { parameters: { about: '' }, render: () => <div style={{ width: 380 }}><Group wide of={['Off', 'Low', 'Medium', 'High', 'Very high']} at={2} /></div> };
