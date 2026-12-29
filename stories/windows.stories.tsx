import { useState } from 'react';
import type { StoryObj } from '@storybook/react-vite';
import { Button, Entry, Window } from '../app/components';

export default { title: 'Windows' };

function Example() {
  const [open, setOpen] = useState(false);
  return <>
    <Button onClick={() => setOpen(true)}>Open one</Button>
    <Window id="window" label="A window" name="A window" about="With a line below its name" open={open} onClose={() => setOpen(false)}>
      <div className="scroll"><Entry name="In the window" about="This part scrolls" /></div>
      <footer><p className="quiet">A foot that stays in sight.</p><Button kind="primary" onClick={() => setOpen(false)}>Fine</Button></footer>
    </Window>
  </>;
}
export const AWindow: StoryObj = { name: 'Window', parameters: { of: ['Window'], about: 'A press outside or Esc closes it.' }, render: () => <Example /> };
