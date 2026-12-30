// A chat or a job as a file for elsewhere: Markdown to read, or JSON with everything in it.
const path = require('path');
const pictures = require('./pictures');

// A fence longer than any in the text, so that code inside it cannot end it.
const fence = (text, lang = '') => {
  const f = '`'.repeat(Math.max(3, ...[...String(text).matchAll(/`{3,}/g)].map(m => m[0].length + 1)));
  return `${f}${lang}\n${text}\n${f}`;
};
const code = text => (/`/.test(text) ? `\`\` ${text} \`\`` : `\`${text}\``),
  day = t => new Date(t).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' });
const signs = (t, sign) => (t ? t.split('\n').map(l => sign + l) : []);
function changed(list, undone) {
  if (!list?.length) return [];
  return [
    `**${undone ? 'Changed, and undone later' : 'Changed'}**`,
    ...list.map(
      f =>
        `${code(f.path)}${f.undone ? ', undone later' : ''}\n\n${fence(f.blocks.flatMap(b => [`@@ line ${b.line || 1} @@${b.undone && !f.undone ? ' undone later' : ''}`, ...signs(b.old, '-'), ...signs(b.now, '+')]).join('\n'), 'diff')}`
    )
  ];
}
function step(p) {
  const what =
      p.args &&
      (p.args.query ?? p.args.url ?? p.args.path ?? p.args.command ?? p.args.text ?? p.args.pattern ?? p.args.name ?? p.args.question),
    how = { failed: 'did not work', refused: 'blocked', denied: 'not allowed', stopped: 'stopped' }[p.status];
  return [
    `- ${p.server ? `${p.server}: ` : ''}${p.tool}${what ? ` ${code(String(what).replace(/\s+/g, ' ').slice(0, 200))}` : ''}${how ? `, ${how}` : ''}`,
    ...(p.changes ? changed(p.changes, p.undone) : [])
  ];
}
function markdown(c) {
  const out = [
      `# ${c.title.replace(/\s+/g, ' ')}`,
      [day(c.createdAt), c.job && `a job from Claude, ${c.job.state}`].filter(Boolean).join(', ')
    ],
    j = c.job;
  let asked;
  for (const m of c.messages) {
    if (m.role === 'user') {
      if (m.alone && m.content === asked) continue;
      asked = m.content; // the parts of a job ask the same
      out.push(
        `## ${m.alone ? 'Claude' : 'You'}`,
        m.content,
        ...(m.files || []).map(f =>
          m.alone
            ? `File: ${code(f.label || f.path)}`
            : `File ${code(f.label || f.path)}\n\n${fence(f.text, path.extname(f.path).slice(1))}`
        ),
        ...(m.pictures || []).map(p => `Picture: ${p.name}`)
      );
      continue;
    }
    out.push(`## ${m.model}`);
    const steps = [];
    const flush = () => {
      if (steps.length)
        out.push(
          steps
            .splice(0)
            .join('\n\n')
            .replace(/\n\n(?=- )/g, '\n')
        );
    };
    for (const p of m.parts?.length ? m.parts : [{ kind: 'text', text: m.content }])
      if (p.kind === 'tool') steps.push(...step(p));
      else if (p.kind === 'text' && p.text.trim()) {
        flush();
        out.push(p.text.trim());
      }
    flush();
    if (m.error || m.stopped) out.push(m.error ? `*${m.error}*` : '*Stopped.*');
  }
  if (j?.changes) out.push('## Changes', ...changed(j.changes, j.undone).slice(1));
  if (j?.verdict) out.push(`Claude's word on it: ${j.verdict.how}${j.verdict.why ? `, ${j.verdict.why}` : ''}`);
  return out.filter(Boolean).join('\n\n') + '\n';
}
// Pictures go into it, because the file has to stand by itself.
function json(root, c) {
  const { beat, ...rest } = c,
    all = list => list.map(m => (m.pictures ? { ...m, pictures: m.pictures.map(p => ({ ...p, jpeg: pictures.load(root, p.file) })) } : m));
  return JSON.stringify({ from: 'RemAI', savedAt: new Date().toISOString(), ...rest, messages: all(c.messages) }, null, 2) + '\n';
}
const nameFor = c =>
  c.title
    .replace(/[<>:"/\\|?*\x00-\x1f…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80) || 'Chat';
module.exports = { markdown, json, nameFor };
