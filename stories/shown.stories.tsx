import type { StoryObj } from '@storybook/react-vite';
import { AddLine, Alive, AskNote, Bar, Button, CodeBox, Cut, EmptyState, Entry, Fold, Icon, ICON_NAMES, Keys, LoadingCards, Mark, RemoveButton, SettingRow, Tag, TextField, Toggle, Shares, Usage, WaitLine } from '../app/components';
import { Highlighted } from '../app/screens/chat/Markdown';

export default { title: 'What is shown' };
const no = () => {}, CODE = 'const total = lines.reduce((sum, l) => sum + l.price * l.count, 0); // 18';

export const AnEntry: StoryObj = {
  name: 'Entry',
  parameters: { of: ['Entry', 'Cut'], about: 'A thing in a list, and what can be done with it.' },
  render: () => <Entry name="blender" about={['http://localhost:9876', <Cut key="long">{'A long line is cut, and stands in full in the tooltip. '.repeat(4)}</Cut>]}><RemoveButton label="Remove" onRemove={no} /><Toggle on label="blender" onChange={no} /></Entry>
};
export const Settings: StoryObj = {
  parameters: { of: ['SettingRow', 'Fold'], about: 'Rows in one card. What needs more room folds out.' },
  render: () => (
    <div className="settings">
      <SettingRow name="RemAI may change files" about="You see every change and can undo it."><Toggle on label="x" onChange={no} /></SettingRow>
      <SettingRow name="Name" about="Optional."><TextField label="Name" small /></SettingRow>
      <Fold name="Checks" about="npm test may run after a change" open><AddLine place="Add a command" onAdd={no} /></Fold>
      <Fold name="Project rules" about="None yet" />
    </div>
  )
};
export const ItAsks: StoryObj = {
  name: 'It asks for something',
  parameters: { of: ['AskNote'], about: '' },
  render: () => <AskNote name="Claude asks to run a check" about={[<code key="c">npm test</code>, 'It runs after a model changed files.']}><Button kind="edged">No</Button><Button kind="primary">Allow</Button></AskNote>
};
export const Tags: StoryObj = { parameters: { of: ['Tag'], about: '' }, render: () => <><Tag>Backup</Tag><Tag tone="soon">Waiting</Tag><Tag tone="good" pic="check">Fitted</Tag><Tag tone="own" pic="sliders">Customised</Tag><Tag tone="fits-now" pic="cpu">Being fitted</Tag></> };
export const HowItWent: StoryObj = { name: 'How it went', parameters: { of: ['Mark'], about: 'Not begun, at work, done, did not work.' }, render: () => <><Mark /><Mark state="running" /><Mark state="done" /><Mark state="failed" /></> };
export const HowFar: StoryObj = { name: 'How far', parameters: { of: ['Bar'], about: '' }, render: () => <Bar label="How far" value={2} max={5} /> };
export const HowMuch: StoryObj = {
  name: 'How much is used',
  parameters: { of: ['Usage'], about: 'With a line at the most it may be, and red beyond it.' },
  render: () => <Usage windows={[{ name: '5 hours', used: 42 }, { name: 'This week', used: 93 }]} limit={90} />
};
export const Busy: StoryObj = { name: 'At work', parameters: { of: ['Alive', 'WaitLine'], about: '' }, render: () => <><Alive /><WaitLine>Reading src/cart.js</WaitLine></> };
export const Code: StoryObj = { parameters: { of: ['CodeBox'], about: '' }, render: () => <><CodeBox name="js" text={CODE}><Highlighted text={CODE} lang="js" /></CodeBox><pre>ok - 28 test groups</pre></> };
export const StillComing: StoryObj = { name: 'Still coming', parameters: { of: ['LoadingCards'], about: '' }, render: () => <LoadingCards n={1}>Looking for connectors</LoadingCards> };
export const NothingHere: StoryObj = { name: 'Nothing here', parameters: { of: ['EmptyState'], about: 'Says why, and what one can do.' }, render: () => <EmptyState pic="folder" name="No work yet" actions={[['New chat', 'chat', no]]}>Start a chat, or ask Claude to hand something over.</EmptyState> };
export const Shortcut: StoryObj = { name: 'Keys', parameters: { of: ['Keys'], about: '' }, render: () => <Keys>Ctrl K</Keys> };
export const Pictures: StoryObj = { parameters: { of: ['Icon'], about: '' }, render: () => <>{ICON_NAMES.map(k => <span key={k} className="swatch"><Icon name={k} />{k}</span>)}</> };
export const WhereItSits: StoryObj = {
  parameters: { of: ['Shares'], about: 'What something is made of. Parts of nothing are left out of the numbers.' },
  render: () => <div style={{ width: 300 }}><Shares label="A model" say={n => `${n} GB`} parts={[['Graphics card', 7], ['Memory', 9], ['SSD', 3]]} /><Shares label="A small model" say={n => `${n} GB`} parts={[['Graphics card', 0], ['Memory', 8], ['SSD', 0]]} /></div>
};
