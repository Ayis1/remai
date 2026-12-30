// Every story on one page, in the window tests/look.js opens. To look through them by hand: npm run storybook
import '../app/tokens.css';
import '../app/components.css';
import './stories.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StoryObj } from '@storybook/react-vite';
import { ButtonGroup } from '../app/components';
import * as filled from './filled.stories';
import * as pressed from './pressed.stories';
import * as shown from './shown.stories';
import * as tokens from './tokens.stories';
import * as windows from './windows.stories';

const PARTS = [tokens, pressed, filled, shown, windows].map(({ default: meta, ...stories }) => ({
  title: meta.title,
  stories: Object.entries(stories as Record<string, StoryObj>).map(([key, s]) => ({ name: s.name || key, id: (s.name || key).replace(/\W+/g, '-').toLowerCase(), about: s.parameters?.about, of: s.parameters?.of as string[] | undefined, Draw: s.render as () => React.ReactNode }))
}));
function All() {
  const [theme, setTheme] = useState('light');
  document.documentElement.dataset.theme = theme;
  return <>
    <nav id="index" aria-label="Components">
      <h1>RemAI</h1><ButtonGroup label="Theme" options={[['light', 'Light'], ['dark', 'Dark']]} now={theme} onPick={setTheme} />
      {PARTS.map(p => [<h2 key={p.title}>{p.title}</h2>, ...p.stories.map(s => <a key={s.id} href={`#${s.id}`}>{s.name}</a>)])}
    </nav>
    <main id="stories">{PARTS.flatMap(p => p.stories).map(({ id, name, of, about, Draw }) => (
      <section key={id} id={id} className="story"><h3>{name}</h3>{of && <code>{of.join(', ')}</code>}<p>{about}</p><div className="show"><Draw /></div></section>
    ))}</main>
  </>;
}
createRoot(document.getElementById('root')!).render(<All />);
