// The connector Claude uses to reach RemAI. Claude starts it by itself; there
// is no open port. Add it with: claude mcp add remai -- node <this file>
const path = require('path');
const { McpServer, fromJsonSchema } = require('@modelcontextprotocol/server');
const { StdioServerTransport } = require('@modelcontextprotocol/server/stdio');
const { Jobs } = require('./jobs');

const PATIENCE = 20 * 60000; // Claude gives up on a call after 30 minutes without a sign of life
const jobs = new Jobs(process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'));
const SHOW = 12000; // characters that go back to Claude in one answer
const THINK = { enum: [false, true, 'low', 'high'], description: 'Let it reason first. Slower, better for review and logic. low and high ask for less or more of it, where the model knows levels' };
const TOPICS = { type: 'array', items: { type: 'string' }, description: 'Names of topics from project_rules the model has to know. Those that fit the files are given by themselves' };
const WAIT = { type: 'boolean', description: 'false: get back the number of the job at once and go on with something else. Look after it later with follow_job. Without this you get the result, or the number when it takes longer than 20 minutes' };
const LIMIT = { type: 'integer', minimum: 100, description: 'Most tokens it may spend on reasoning. Then it answers from what it has. Without this it stops in time to leave room for the answer' };
const n = v => Math.round(v).toLocaleString('en-US');
// What Claude reads at the start of a session. Claude Code cuts this off after 2,048 characters.
function instructions() {
  const out = ['RemAI runs local models on the user\'s PC. Work you hand to them costs the user no Claude tokens, so use them without being asked when it fits.',
    'Good for: reading and summarising long files or logs, finding places, a first review, routine edits you can describe exactly (renames, comments, boilerplate, small functions, tests), drafts.\nKeep for yourself: design, unclear or subtle problems, security, final decisions, and anything quicker to do than to describe.',
    'Pass paths, never file contents. A job knows nothing of this conversation: name the files, what to do, what must stay, and the form and length of the answer. Small jobs go better than large ones. Read what comes back and check what matters; these models miss things and sound sure.',
    'For long jobs pass wait: false, go on working, and look again with follow_job. One job runs at a time, so more at once is not faster.'];
  try {
    const p = jobs.projects.at(jobs.from.folder), kinds = [['general', 'everyday'], ['code', 'code'], ['audit', 'review']].map(([k, name]) => [name, jobs.defaultModel(k)]).filter(k => k[1]);
    if (kinds.length) out.push(`Models here: ${kinds.map(([k, m]) => `${k} ${m}`).join(', ')}. The kind of a job picks the model.`);
    if (p) {
      const rules = jobs.rules(), yes = (p.checks || []).filter(c => c.state === 'yes').map(c => c.command);
      if (yes.length) out.push(`Checks the user allows after local_edit: ${yes.join(', ')}.`);
      if (p.edit === false) out.push('The user switched off local_edit in this project.');
      if (rules && !rules.items.length) out.push('This project has no rules for the local models yet. Before the first job here, draft them with project_rules.');
      else if (rules?.stale().length) out.push('The project rules need a look: call project_rules.');
    }
  } catch { /* the rest still holds */ }
  return out.join('\n\n').slice(0, 2000);
}
const server = new McpServer({ name: 'remai', version: '1.0.0' }, { instructions: instructions() });
const object = (properties, required = []) => fromJsonSchema({ type: 'object', properties, required, additionalProperties: false });
const object2 = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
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
    topics: TOPICS, wait: WAIT,
    save_as: { type: 'string', description: 'Save the whole answer under this name in the shared notes folder and get back only its path and beginning' }
  }, ['task', 'kind', 'title']),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
}, (a, ctx) => run(a, ctx));

tool('local_edit', {
  title: 'Let the local model change files',
  description: 'Like local_job, but the model on the user\'s PC changes the files itself, to save tokens on routine edits: renames, comments, boilerplate, simple repeated changes, small well-described functions, tests. Works only on files you name inside the current project. You get the exact changes back: read them, build or test as usual, and correct what is wrong. A file whose changes do not fit is left as it was, and you are told which. The user sees every change in RemAI and can undo it. Do not edit the same files while it runs.',
  inputSchema: object({
    task: { type: 'string', description: 'Exactly what to change, and what must stay as it is' },
    files: { type: 'array', items: { type: 'string' }, description: 'Files or patterns that may be changed. To show the model only the lines it needs: a.cpp:10-40,80-95' },
    look_at: { type: 'array', items: { type: 'string' }, description: 'Files or lines it needs to read but may not change, written the same way' },
    new_files: { type: 'array', items: { type: 'string' }, description: 'Paths of files it may create' },
    each: { type: 'boolean', description: 'Do the task for every file separately' },
    check: { type: 'string', description: 'A command that checks the work, such as npm test. The model gets what it says and may repair its work twice. It runs only when the user allowed exactly that command in RemAI, and one that is new is put to them. In an Unreal project: build, or test to build and run its tests, not while the game or editor is open. Not while someone else is changing the same project' },
    fails_first: { type: 'boolean', description: 'With check, for new behaviour that a test already describes: do nothing unless the check fails before the work. Then a pass proves something' },
    change_tests: { type: 'boolean', description: 'With check: also lets it change tests and build settings among the files. Without it those are refused next to code, so a model cannot pass a test by changing it' },
    think: THINK, think_limit: LIMIT,
    thread: { type: 'string', description: 'As in local_job' },
    title: { type: 'string', description: 'What this changes, in a few plain words. The user sees it in RemAI' },
    topics: TOPICS, wait: WAIT,
    model: { type: 'string', description: 'Only when the user names a model for this job' }
  }, ['task', 'title']),
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
}, (a, ctx) => run({ ...a, kind: 'code', change: true }, ctx));

tool('project_rules', {
  title: 'Read or write the project rules',
  description: 'The rules every local model follows in this project. Without anything it returns them, with what needs a look. When there are none yet, draft them from CLAUDE.md, the architecture documents and the best practices of the repository. You write them, the user sees every change and can undo it. Rules always hold, together at most 4,000 characters. A topic links to a heading in a document of the project, and its text is given to jobs on files that fit, so link instead of copying. A limit is a pattern of files the local models may not change, which RemAI enforces.',
  inputSchema: object({
    add_rules: { type: 'array', items: { type: 'string' }, description: 'One or two plain sentences each, for a small model that knows nothing else about the project' },
    add_topics: { type: 'array', items: object2({ name: { type: 'string' }, file: { type: 'string', description: 'Path inside the project' }, heading: { type: 'string', description: 'Exactly as in the file' }, when: { type: 'array', items: { type: 'string' }, description: 'Files it is for, such as Source/Combat/' } }, ['name', 'file', 'heading', 'when']) },
    add_limits: { type: 'array', items: { type: 'string' }, description: 'Such as Docs/ or *.uasset' },
    change: { type: 'array', items: object2({ id: { type: 'string', description: 'Such as R3' }, text: { type: 'string' }, name: { type: 'string' }, file: { type: 'string' }, heading: { type: 'string' }, when: { type: 'array', items: { type: 'string' } } }, ['id']) },
    remove: { type: 'array', items: { type: 'string' }, description: 'Ids, such as R3' },
    checked: { type: 'boolean', description: 'true when you compared the rules with the documents as they are now' },
    why: { type: 'string', description: 'The reason, in a few plain words. The user sees it' }
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
}, async a => {
  const rules = jobs.rules(); if (!rules) throw new Error('Claude is not working in a project now.');
  const add = [...(a.add_rules || []).map(text => ({ kind: 'rule', text })), ...(a.add_topics || []).map(t => ({ ...t, kind: 'topic' })), ...(a.add_limits || []).map(text => ({ kind: 'limit', text }))];
  const writes = add.length || a.change?.length || a.remove?.length;
  if (writes && !a.why?.trim()) throw new Error('Say why, in a few words. The user sees it next to the change.');
  if (writes || a.checked) rules.write({ add, change: a.change, remove: a.remove, checked: a.checked }, 'claude', a.why);
  const list = (kind, name, f) => rules.of(kind).length && `${name}\n${rules.of(kind).map(i => `${i.id}  ${f(i)}`).join('\n')}`, stale = rules.stale();
  if (!rules.items.length) return `${rules.project.name} has no rules yet. Read what fits of these and draft them, with topics for the parts that matter only for some files:\n${jobs.documents().map(d => `${d.file}  ${n(d.size / 1000)} kB`).join('\n') || '(no documents were found, so go by the code)'}`;
  return [writes && 'Written.', list('rule', `Rules, ${n(rules.core().length)} of 4,000 characters`, i => i.text), list('topic', 'Topics', i => `${i.name}: "${i.heading}" in ${i.file}, for ${i.when.join(', ') || 'jobs that name it'}`), list('limit', 'May not be changed by local models', i => i.text), stale.length && `Needs a look. Compare, correct, and pass checked: true.\n${stale.map(s => '- ' + s).join('\n')}`].filter(Boolean).join('\n\n');
});

tool('follow_job', {
  title: 'Follow or stop a job',
  description: 'Look after a job you gave to the local model, by the number you got. Jobs go on when a session closes, also those from earlier sessions. Without a number it lists the latest jobs.',
  inputSchema: object({
    job: { type: 'string', description: 'The number of the job' },
    action: { type: 'string', enum: ['look', 'wait', 'stop'], description: 'look: how far it is, or its result when it is done. wait: until it is done, 20 minutes at most. stop: end it' }
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
}, async (a, ctx) => {
  if (!a.job) return jobs.records().slice(0, 20).map(r => `${short(r.id)}  ${new Date(r.askedAt).toISOString().slice(0, 16)}  ${r.over ? (r.error ? 'did not work' : r.result.stopped ? 'stopped' : 'done') : jobs.look(r.id).state}  ${r.title}`).join('\n') || 'There are no jobs.';
  const { id } = jobs.named(a.job.trim().toLowerCase());
  if (a.action === 'stop') { await jobs.stop(id); const r = jobs.record(id); return r && !r.over ? 'It was asked to stop.' : 'It is stopped or was already over.'; }
  if (a.action !== 'wait' && !jobs.record(id).over) { if (!await jobs.alive(id)) await jobs.revive(id); return about(id); }
  return follow(id, ctx);
});

const short = id => id.slice(0, 8);
const about = id => {
  const l = jobs.look(id);
  return [`Job ${short(id)}: ${l.doing || (l.state === 'waiting' ? 'waiting for its turn on the graphics card' : 'working')}${l.parts > 1 ? `, part ${l.part} of ${l.parts}` : ''}, ${n(l.seconds)} s, about ${n(l.written / 3.5)} tokens in this answer so far.`, l.last && `The latest:\n${l.last}`].filter(Boolean).join('\n');
};
// Other programs, such as a build loop, stop their work by closing the connection. Claude's jobs go on.
const claude = () => /^(claude|local-agent)/i.test(server.server.getClientVersion()?.name || '');
const mine = new Set(); // unfinished jobs of a program that is not Claude
let closing = false;

async function run(a, ctx) {
  const keep = claude(), id = await jobs.submit(a, keep);
  if (!keep) mine.add(id);
  if (a.wait === false) return `Started as job ${short(id)}. Look after it with follow_job.`;
  try { return await follow(id, ctx, { stops: true, patience: keep ? PATIENCE : Infinity }); } finally { mine.delete(id); }
}

// Waits for a job and says how far it is. stops: cancelling this call stops the job too.
async function follow(id, ctx, { stops = false, patience = PATIENCE } = {}) {
  const token = ctx?.mcpReq?._meta?.progressToken, signal = ctx?.mcpReq?.signal; let step = 0;
  const progress = l => { if (token != null) ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress: ++step, message: about(id).split('\n')[0] } }).catch(() => {}); };
  // Closing the connection cancels calls as well, and that is not a wish to stop.
  if (stops) signal?.addEventListener('abort', () => setTimeout(() => { if (!closing) jobs.stop(id).catch(() => {}); }, 300), { once: true });
  const r = await jobs.wait(id, { progress, patience, signal });
  return r ? told(r) : `${about(id)}\nIt goes on. Wait for it with follow_job, or do something else first.`;
}

function told(r) {
  const show = r.saved ? 600 : SHOW, by = `by ${r.model} on the user's PC`;
  return [r.change ? `Changed ${by}. Not checked.` : `Written ${by}. Not checked.`, r.text.slice(0, show) + (r.text.length > show ? '\n[...]' : ''),
    [r.missed.length && `NOT CHANGED, because it did not fit:\n${r.missed.map(m => '- ' + (m.file && !m.why.includes(m.file) ? m.file + ': ' : '') + m.why).join('\n')}`,
      r.saved && `Saved to ${r.saved}`, r.text.length > show && !r.saved && r.change && 'The rest of the changes: look at the files.', r.text.length > show && !r.saved && !r.change && `The rest: shared_chats with id ${r.id} and from ${show}`, r.doubts?.length && `LOOK AT THIS YOURSELF, it can make work seem done:\n${r.doubts.map(d => '- ' + d).join('\n')}`, r.check && `${r.check.text}${r.check.file ? `\nEverything it said: ${r.check.file}` : ''}${r.check.fixes ? ` It repaired its own work ${r.check.fixes === 1 ? 'once' : 'twice'}.` : ''}`, r.stopped && 'The user stopped the job.', r.swapped, r.rules?.topics.length && `It was given the topics ${r.rules.topics.join(', ')}.`, ...(r.rules?.problems || []), r.enough && 'It reached its limit for thinking, so it answered from its thoughts so far.', r.problem && `It broke off: ${r.problem}`,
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
setTimeout(() => jobs.reviveAll().catch(() => {}), 3000).unref();
for (const e of ['end', 'close']) process.stdin.on(e, async () => {
  if (closing) return;
  closing = true;
  await Promise.all([...mine].map(id => jobs.stop(id).catch(() => {})));
  process.exit(0);
});
