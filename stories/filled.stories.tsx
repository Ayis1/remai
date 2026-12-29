import { useState } from 'react';
import type { StoryObj } from '@storybook/react-vite';
import { AddLine, Dropdown, Labelled, SearchField, TextField } from '../app/components';

export default { title: 'What is filled in' };

export const Text: StoryObj = {
  parameters: { of: ['TextField'], about: 'On a card, on the background, and low in a row of settings.' },
  render: () => <><TextField label="A" place="Name" defaultValue="explain" /><TextField label="B" place="On the background" raised /><TextField label="C" place="Low" small /><TextField label="D" place="More lines" rows={3} /></>
};
function Models() { const [now, setNow] = useState(''); return <Dropdown label="Model" options={[['', 'Default'], ['a', 'gemma4:12b'], ['b', 'Not tested yet', true]]} value={now} onPick={setNow} />; }
export const Choice: StoryObj = { name: 'Dropdown', parameters: { of: ['Dropdown'], about: '' }, render: () => <Models /> };
export const WithAName: StoryObj = { name: 'With a name', parameters: { of: ['Labelled'], about: '' }, render: () => <Labelled name="Heading" about="The part under this heading is given to the model"><TextField place="How damage works" /></Labelled> };
function Finder({ start, looking }: { start: string; looking?: boolean }) { const [text, setText] = useState(start); return <SearchField label="Search" place="Search all models" value={text} looking={looking} onText={setText} />; }
export const Search: StoryObj = { parameters: { of: ['SearchField'], about: '' }, render: () => <><Finder start="" /><Finder start="coder" looking /></> };
export const AddALine: StoryObj = { name: 'Add a line', parameters: { of: ['AddLine'], about: '' }, render: () => <AddLine place="Add a rule" onAdd={() => {}} /> };
