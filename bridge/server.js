// The connector Claude uses to reach RemAI. Claude starts it by itself; there
// is no open port. Add it with: claude mcp add remai -- node <this file>
const path = require('path');
const { McpServer, fromJsonSchema } = require('@modelcontextprotocol/server');
const { StdioServerTransport } = require('@modelcontextprotocol/server/stdio');
const { Jobs } = require('./jobs');

const jobs = new Jobs(process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'));
const SHOW = 12000; // characters that go back to Claude in one answer
const THINK = { enum: [false, true, 'low', 'high'], description: 'Let it reason first. Slower, better for review and logic. low and high ask for less or more of it, where the model knows levels' };
const LIMIT = { type: 'integer', minimum: 100, description: 'Most tokens it may spend on reasoning. Then it answers from what it has. Without this it stops in time to leave room for the answer' };
const n = v => Math.round(v).toLocaleString('en-US');
const server = new McpServer({ name: 'remai', version: '1.0.0' });
const object = (properties, required = []) => fromJsonSchema({ type: 'object', properties, required, additionalProperties: false });
const tool = (name, config, fn) => server.registerTool(name, config, async (args, ctx) => {
  try { return { content: [{ type: 'text', text: await fn(args, ctx) }] }; }
  catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true }; }
});

tool('local_job', {
  title: 'Give a job to the local model',
  description: 'Hand grunt work to a small model on the user\'s PC, to save tokens: summarising or searching long files, first-pass code review, extracting lists, drafting comments, docs or test data. Pass file paths, not file contents: the PC reads them, so they cost you nothing. The model has no tools and no memory of this conversation, so say exactly what you want and how long the answer may be. It makes mistakes: check anything that matters, and do not use it for final decisions.',
  inputSchema: object({
    task: { type: 'string', description: 'Complete instructions, including the wanted format and length' },
    files: { type: 'array', items: { type: 'string' }, description: 'Paths or patterns such as Source/**/*.cpp inside the shared folders' },
    each: { type: 'boolean', description: 'Do the task for every file separately. Happens by itself when the files do not fit together' },
    kind: { type: 'string', enum: ['general', 'code', 'audit'], description: 'The kind of work. The user chose a model for each: code for writing or changing code, audit for reviewing and finding mistakes, general for everything else' },
    thread: { type: 'string', description: 'The larger piece of work this belongs to, in a few plain words, such as Combat audit. The user follows your work by it in RemAI, so give related jobs exactly the same name' },
    think: THINK, think_limit: LIMIT,
    model: { type: 'string', description: 'Only when the user names a model for this job. Otherwise leave it out, so the model they chose for this kind of work is used' },
    title: { type: 'string', description: 'What this job does, in a few plain words. The user sees it in RemAI' },
    save_as: { type: 'string', description: 'Save the whole answer under this name in the shared notes folder and get back only its path and beginning' }
  }, ['task', 'kind', 'title']),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
}, (a, ctx) => run(a, ctx));

tool('local_edit', {
  title: 'Let the local model change files',
  description: 'Like local_job, but the model on the user\'s PC changes the files itself, to save tokens on routine edits: renames, comments, boilerplate, simple repeated changes, small well-described functions, tests. Works only on files you name inside the current project. You get the exact changes back: read them, build or test as usual, and correct what is wrong. Nothing is written when the model\'s changes do not fit. The user sees every change in RemAI and can undo it. Do not edit the same files while it runs.',
  inputSchema: object({
    task: { type: 'string', description: 'Exactly what to change, and what must stay as it is' },
    files: { type: 'array', items: { type: 'string' }, description: 'Files or patterns that may be changed. To show the model only the lines it needs: a.cpp:10-40,80-95' },
    look_at: { type: 'array', items: { type: 'string' }, description: 'Files or lines it needs to read but may not change, written the same way' },
    new_files: { type: 'array', items: { type: 'string' }, description: 'Paths of files it may create' },
    each: { type: 'boolean', description: 'Do the task for every file separately' },
    check: { type: 'string', enum: ['build', 'test'], description: 'For an Unreal project: build it after the change, or build and run its tests. The model gets the errors and may repair its work twice. Not while the game or editor is open, or while someone else is changing the same project' },
    think: THINK, think_limit: LIMIT,
    thread: { type: 'string', description: 'As in local_job' },
    title: { type: 'string', description: 'What this changes, in a few plain words. The user sees it in RemAI' },
    model: { type: 'string', description: 'Only when the user names a model for this job' }
  }, ['task', 'title']),
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
}, (a, ctx) => run({ ...a, kind: 'code', change: true }, ctx));

async function run(a, ctx) {
  const token = ctx?.mcpReq?._meta?.progressToken;
  const r = await jobs.run(a, (i, total, name) => { if (token != null) ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress: i, total, message: name } }).catch(() => {}); });
  const show = r.saved ? 600 : SHOW;
  return [a.change ? `Changed by ${r.model} on the user's PC. Not checked.` : `Written by ${r.model} on the user's PC. Not checked.`, r.text.slice(0, show) + (r.text.length > show ? '\n[...]' : ''),
    [r.saved && `Saved to ${r.saved}`, r.text.length > show && !r.saved && a.change && 'The rest of the changes: look at the files.', r.text.length > show && !r.saved && !a.change && `The rest: shared_chats with id ${r.id} and from ${show}`, r.check && `${r.check.text}${r.check.fixes ? ` It repaired its own work ${r.check.fixes === 1 ? 'once' : 'twice'}.` : ''}`, r.stopped && 'The user stopped the job.', r.swapped, r.enough && 'It reached its limit for thinking, so it answered from its thoughts so far.', r.problem && `It broke off: ${r.problem}`,
      `Local work: ${n(r.read)} tokens read, ${n(r.wrote)} written, ${n(r.ms / 1000)} s, ${r.finished} of ${r.rounds} parts. Chat id ${r.id}`, `Kept in RemAI under ${r.place}`].filter(Boolean).join('\n')].join('\n\n');
}

tool('shared_chats', {
  title: 'Read chats shared from RemAI',
  description: 'Chats the user shared with Claude in RemAI, and earlier local jobs. Without an id it lists them.',
  inputSchema: object({ id: { type: 'string' }, from: { type: 'integer', minimum: 0, description: 'Character to start at' }, search: { type: 'string' } }),
  annotations: { readOnlyHint: true, openWorldHint: false }
}, async a => {
  const all = jobs.sharedChats();
  if (!a.id) {
    const q = (a.search || '').toLowerCase();
    const hit = all.filter(c => !q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.content.toLowerCase().includes(q))).slice(0, 30);
    return hit.map(c => `${c.id}  ${new Date(c.updatedAt).toISOString().slice(0, 16)}  ${c.from === 'claude' ? `job${c.job ? `, ${c.job.state}, ${[c.projectName, c.job.thread].filter(Boolean).join(' > ')}` : ''}` : 'user'}  ${c.title}`).join('\n') || 'No shared chats fit.';
  }
  const c = all.find(c => c.id === a.id);
  if (!c) throw new Error('There is no shared chat with that id.');
  const answers = c.messages.filter(m => m.role === 'assistant').map(m => m.content.trim());
  // For a job only the answers count, joined the way local_job returned them.
  const text = c.from === 'claude' && c.messages.every(m => m.role === 'assistant' || m.alone)
    ? c.messages.flatMap((m, i) => (m.role === 'assistant' ? [(c.messages.length > 2 && c.messages[i - 1]?.files?.[0] ? `## ${c.messages[i - 1].files[0].label || c.messages[i - 1].files[0].path}\n` : '') + (m.content.trim() || '(no answer)')] : [])).join('\n\n')
    : c.messages.map(m => `${m.role === 'user' ? 'User' : m.model}: ${m.content}${m.files?.length ? `\n[files: ${m.files.map(f => f.label || f.path).join(', ')}]` : ''}`).join('\n\n');
  const from = a.from || 0;
  return text.slice(from, from + SHOW) + (text.length > from + SHOW ? `\n[continues at ${from + SHOW}]` : '');
});

tool('share_note', {
  title: 'Share a note with RemAI',
  description: 'Save text where the user and the local model can read it in RemAI, for example a plan, findings or a status. Returns the path.',
  inputSchema: object({ name: { type: 'string' }, text: { type: 'string' } }, ['name', 'text']),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
}, async a => jobs.shared.write(a.name, a.text));

server.connect(new StdioServerTransport());
process.stdin.on('close', () => { jobs.chats.stopAll(); process.exit(0); });
