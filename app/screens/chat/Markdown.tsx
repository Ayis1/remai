// Text of a model, as React draws it. Markdown becomes safe elements, code gets its colours and buttons, and new
// words fade in while they are written.
import DOMPurify from 'dompurify';
import hljs from '@highlightjs/cdn-assets/es/highlight.min.js';
import { marked } from 'marked';
import { createElement, memo, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, CodeBox } from '../../components';
import { canRun, runCode } from '../../state/stage';
import { CodeWritten } from '../work/Changes';

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
marked.use({
  gfm: true, breaks: true,
  renderer: {
    code: ({ text, lang }) => `<pre><code data-lang="${escapeHtml((lang || '').split(/\s/)[0])}">${escapeHtml(text)}</code></pre>`,
    html: ({ text }) => escapeHtml(text) // show tags the model writes instead of swallowing them
  }
});
const SAFE = { FORBID_TAGS: ['style', 'form', 'input', 'button'], FORBID_ATTR: ['style', 'class', 'id'], ADD_ATTR: ['data-lang'] };

export const knows = (lang: string) => !!hljs.getLanguage(lang);
/** The text with the colours of its language, when it is known. */
export const Highlighted = memo(({ text, lang }: { text: string; lang: string }) =>
  knows(lang) && text.length < 200000 ? <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: hljs.highlight(text, { language: lang }).value }} /> : <>{text}</>);
export const Coloured = ({ name, text, lang }: { name: string; text: string; lang: string }) => <CodeBox name={name} text={text}><Highlighted text={text} lang={lang} /></CodeBox>;

/* ---------- New words fade in ---------- */
const FADE = 450;
interface Arrived { total: number; seen: { from: number; at: number }[] }
// Words that arrived in the last moment are wrapped. They keep the time and the place they came, so drawing them again does not start them anew.
function markNew(node: HTMLElement, memory: Arrived) {
  const now = performance.now(), total = node.textContent!.length, { seen } = memory;
  if (total > memory.total) seen.push({ from: memory.total, at: now });
  memory.total = total;
  while (seen.length && (now - seen[0].at > FADE || seen[0].from >= total)) seen.shift();
  if (!seen.length) return;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), cuts: [Text, number][] = [];
  for (let n, at = 0; (n = walker.nextNode() as Text); at += n.length) if (at + n.length > seen[0].from) cuts.push([n, at]);
  for (const [n, start] of cuts) {
    const out = document.createDocumentFragment(), end = start + n.length;
    if (start < seen[0].from) out.append(n.data.slice(0, seen[0].from - start));
    seen.forEach((s, i) => {
      const a = Math.max(start, s.from), b = Math.min(end, seen[i + 1]?.from ?? Infinity);
      if (a >= b) return;
      const span = document.createElement('span');
      span.dataset.new = String(s.at); span.dataset.from = String(a); span.textContent = n.data.slice(a - start, b - start);
      out.append(span);
    });
    n.replaceWith(out);
  }
}
function Fresh({ at, children }: { at: number; children: ReactNode }) {
  const [delay] = useState(() => `${Math.round(at - performance.now())}ms`);
  return <span className="new" style={{ animationDelay: delay }}>{children}</span>;
}

/* ---------- From safe elements to React ---------- */
const NAMES: Record<string, string> = { class: 'className', colspan: 'colSpan', rowspan: 'rowSpan' };
function draw(node: Node, key: number, run: boolean): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return (node as Text).data;
  if (!(node instanceof HTMLElement)) return null;
  const inside = () => [...node.childNodes].map((n, i) => draw(n, i, run));
  if (node.dataset.new) return <Fresh key={`new${node.dataset.from}`} at={+node.dataset.new}>{inside()}</Fresh>;
  if (node.localName === 'pre' && node.firstElementChild?.localName === 'code') {
    const code = node.firstElementChild as HTMLElement, lang = code.dataset.lang || '', text = code.textContent!;
    const start = run && canRun(lang, text) && (
      <Button kind="bare" data-act="run-code" data-run="" title="Runs next to the chat, without internet and closed off from your files" onClick={() => runCode(lang, text)}>Run</Button>
    );
    return <CodeBox key={key} name={lang} text={text} extra={start}>{[...code.childNodes].map((n, i) => draw(n, i, run))}</CodeBox>;
  }
  const props = Object.fromEntries([...node.attributes].map(a => [NAMES[a.name] ?? a.name, a.value]));
  const children = inside();
  return createElement(node.localName, { ...props, key }, ...(children.length ? children : []));
}
interface Props { text: string; writing?: boolean; run?: boolean }
// One paragraph, list or piece of code. Those that are done are not drawn again while the next one is written.
const Block = memo(({ text, writing, run }: Props) => {
  const memory = useRef<Arrived>({ total: 0, seen: [] });
  return useMemo(() => {
    const box = document.createElement('div');
    box.append(DOMPurify.sanitize(marked.parse(text, { async: false }).trim(), { ...SAFE, RETURN_DOM_FRAGMENT: true })!);
    for (const code of box.querySelectorAll<HTMLElement>('pre > code')) {
      const lang = code.dataset.lang || '';
      if (knows(lang)) code.innerHTML = hljs.highlight(code.textContent!, { language: lang }).value;
    }
    if (writing) markNew(box, memory.current);
    return <>{[...box.childNodes].map((n, i) => draw(n, i, !!run))}</>;
  }, [text, run]);
});

export const Markdown = memo(({ text, writing, run }: Props) => {
  // Blocks that change files (lib/edits.js) are shown as the code they change, not read as headings and quotes.
  if (/^<{5,9} ?OLD/m.test(text)) return <CodeWritten text={text} />;
  const tokens = marked.lexer(text);
  if (Object.keys(tokens.links).length) return <Block text={text} writing={writing} run={run} />; // they are named in one place and used in another
  return <>{tokens.map((t, i) => t.type !== 'space' && <Block key={i} text={t.raw} writing={writing} run={run} />)}</>;
});
