import type { CSSProperties, ReactNode } from 'react';
import type { StoryObj } from '@storybook/react-vite';

export default { title: 'Tokens' };

/** The names of all tokens, read from tokens.css as the page has it. */
function tokens(like: RegExp) {
  const rules = [...document.styleSheets].flatMap(s => [...s.cssRules]).filter((r): r is CSSStyleRule => r instanceof CSSStyleRule && /^(:root|\[data-theme="?(light|dark)"?\])$/.test(r.selectorText));
  return [...new Set(rules.flatMap(r => [...r.style]).filter(n => n.startsWith('--') && like.test(n)))];
}
const Swatch = ({ name, style }: { name: string; style: CSSProperties }) => <span className="swatch"><i style={style} />{name}</span>;
const Sample = ({ name, children }: { name: string; children: ReactNode }) => <div className="sample"><small>{name}</small>{children}</div>;

export const Colours: StoryObj = {
  parameters: { about: 'One value each for light and for dark. A token never uses another token.' },
  render: () => <>{tokens(/^--(canvas|surface|sunken|raised|line|text|soft|accent|on-accent|good|bad|warn|glow|veil|edge|code-|chart|shade|paper)/).map(n => <Swatch key={n} name={n} style={{ background: `var(${n})` }} />)}</>
};
export const Letters: StoryObj = {
  parameters: { about: 'Nine sizes and three weights.' },
  render: () => <>
    {tokens(/^--size/).map(n => <Sample key={n} name={n}><span style={{ fontSize: `var(${n})`, lineHeight: 1.2 }}>Models on this PC</span></Sample>)}
    {tokens(/^--weight/).map(n => <Sample key={n} name={n}><span style={{ fontWeight: `var(${n})` }}>Models on this PC</span></Sample>)}
  </>
};
export const Room: StoryObj = {
  parameters: { about: 'Every gap, padding and margin is one of these.' },
  render: () => <>{tokens(/^--space/).map(n => <Sample key={n} name={n}><i style={{ width: `var(${n})` }} /></Sample>)}</>
};
export const Corners: StoryObj = {
  parameters: { about: 'Small things have small corners.' },
  render: () => <>{tokens(/^--(corner|round)/).map(n => <Swatch key={n} name={n} style={{ borderRadius: `var(${n})` }} />)}</>
};
