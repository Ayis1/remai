// A model that uses a tool writes the whole request first, such as the code of an app. Ollama hands over each token
// of it, so it can be watched while it is written. Models write a request in different ways; each gives
// { tool, args }, the last one unfinished.
import type { Message, Part } from '../../state/types';

interface Call { tool: string; args: Record<string, string> }

export function callsIn(raw: string): Call[] {
  // A closing mark that is only half there is not part of the text.
  const cut = (text: string, end: string) => { for (let n = Math.min(end.length, text.length); n; n--) if (text.endsWith(end.slice(0, n))) return text.slice(0, -n); return text; };
  if (raw.includes('<function=')) return raw.split('<function=').slice(1).map(part => {
    const args: Call['args'] = {}, name = /^[^>\n]*/.exec(part)![0].trim();
    for (const p of part.split('<parameter=').slice(1)) { const head = /^([^>\n]+)>\n?/.exec(p); if (!head) continue; const end = p.indexOf('</parameter>'); args[head[1].trim()] = end < 0 ? cut(cut(p, '\n</parameter>'), '</parameter>').slice(head[0].length) : p.slice(head[0].length, end).replace(/\n$/, ''); }
    return { tool: name, args };
  });
  if (/call:[\w.-]+\{/.test(raw)) { const mark = '<|"|>'; return raw.split(/call:(?=[\w.-]+\{)/).slice(1).map(part => {
    const args: Call['args'] = {}, name = /^[\w.-]+/.exec(part)![0]; let at = name.length + 1;
    for (;;) {
      const key = /^[\s,]*([\w-]+):/.exec(part.slice(at, at + 200)); if (!key) break; at += key[0].length;
      if (mark.startsWith(part.slice(at, at + mark.length)) && part.length - at < mark.length) break;
      if (part.startsWith(mark, at)) { at += mark.length; const end = part.indexOf(mark, at); if (end < 0) { args[key[1]] = cut(part.slice(at), mark); break; } args[key[1]] = part.slice(at, end); at = end + mark.length; }
      else { const plain = /^[^,}]*/.exec(part.slice(at))![0]; args[key[1]] = plain.trim(); at += plain.length; }
    }
    return { tool: name, args };
  }); }
  const name = /"name"\s*:\s*"([^"]+)"/.exec(raw); if (!name) return [];
  const args: Call['args'] = {}; for (const m of raw.slice(Math.max(0, raw.search(/"(arguments|parameters)"/))).matchAll(/"([\w-]+)"\s*:\s*"((?:[^"\\]|\\[^u]|\\u[\da-f]{4})*)/gi)) try { args[m[1]] = JSON.parse(`"${m[2]}"`); } catch { /* half a sign, the rest comes with the next word */ }
  return [{ tool: name[1], args }];
}
const TELL = 120; // a short request is over before anybody can read it
export const beingWritten = (m: Message): Part[] => (m.writing?.length > TELL ? callsIn(m.writing).slice(-1).map(c => ({ kind: 'writing' as const, ...c })) : []);
export const partsOf = (m: Message): Part[] => (m.parts?.length ? m.parts.filter(p => p && (p.kind !== 'thinking' || p.text))
  : [m.thinking && { kind: 'thinking', text: m.thinking }, m.content && { kind: 'text', text: m.content }].filter(Boolean));
