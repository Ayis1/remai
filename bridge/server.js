// The connector Claude uses to reach RemAI. Claude starts it by itself; there
// is no open port. Add it with: claude mcp add remai -- node <this file>
const path = require('path');
const { McpServer, fromJsonSchema } = require('@modelcontextprotocol/server');
const { StdioServerTransport } = require('@modelcontextprotocol/server/stdio');
const { Jobs } = require('./jobs');
const { READY, ready } = require('../lib/ready');
const { unread } = require('../lib/times');
const feed = require('../lib/feed');
const { thread } = require('../lib/talks');
const { temporary } = require('../lib/projects');
const { log, watch } = require('../lib/log');
const { version, head, here } = require('../lib/version');

watch('connector');
// A session of Claude keeps the connector it started with. When the folder has moved on since, Claude is told once.
const OWN = version();
let toldOld = false;
function outdated() {
  const now = head(here);
  if (toldOld || !now || OWN === 'unknown' || now === OWN) return '';
  toldOld = true;
  return `\n\n---\nRemAI was updated since this session began (this connector is ${OWN}, RemAI is ${now}). Everything still works, but new tools and fixes reach you only in a new session. Tell the user in a sentence when it fits.`;
}

const PATIENCE = 20 * 60000; // Claude gives up on a call after 30 minutes without a sign of life
const jobs = new Jobs(process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'));
const SHOW = 12000; // characters that go back to Claude in one answer
const THINK = {
  enum: [false, true, 'low', 'high'],
  description:
    'Let it reason first. Slower, better for logic. A review does it unless you pass false. low and high ask for less or more of it, where the model knows levels'
};
const TOPICS = {
  type: 'array',
  items: { type: 'string' },
  description: 'Names of topics from project_rules the model has to know. Those that fit the files are given by themselves'
};
const WAIT = {
  type: 'boolean',
  description:
    'false: get back the number of the job at once and go on with something else. Look after it later with follow_job. Without this you get the result, or the number when it takes longer than 20 minutes'
};
const LIMIT = {
  type: 'integer',
  minimum: 100,
  description:
    'Most tokens it may spend on reasoning. Then it answers from what it has. Without this it stops in time to leave room for the answer'
};
const SHOWS = {
  type: 'string',
  enum: ['result', 'summary', 'changes'],
  description:
    'How much comes back. result: only how it ended. summary: also which files and how many lines, or the beginning of an answer. changes: every line. Without it a change that passed its check comes back as a summary, and everything else in full. follow_job gives the rest later'
};
const MEMORY = {
  type: 'integer',
  minimum: 4096,
  maximum: 262144,
  description:
    'How many tokens the model keeps in mind. Leave it out: files that do not fit get more by themselves, up to 32768. More makes a big model slower'
};
const COST = {
  type: 'boolean',
  description: 'true: do not start, only say how much it would read, about how long it takes, and what is waiting before it'
};
const GOES = {
  type: 'string',
  description:
    'The number of an earlier job this goes on from. The model gets what was asked and what came of it, and the same files unless you pass others, so say only what is new'
};
const n = v => Math.round(v).toLocaleString('en-US');
// Claude Desktop's chats have no folder. Then every tool takes the name of a project.
const NOWHERE = !process.env.CLAUDE_PROJECT_DIR && temporary(process.cwd());
const home = () => {
  const p = jobs.projects.at(jobs.from.folder);
  return p && { ...p, hears: jobs.projects.hears(p.folder) };
};
// What the user wrote in RemAI and this Claude does not know yet. only: just what waits for an answer.
const SESSION = jobs.from.session || (NOWHERE ? 'desktop' : `connector ${process.pid}`);
function mail(only, mark) {
  const list = feed
    .mail(jobs.root, feed.lately(jobs.root), NOWHERE ? null : home()?.id || 'none', SESSION, jobs.projects.chosen())
    .filter(c => !only || c.asked);
  if (mark) feed.tell(jobs.root, SESSION, list);
  return list.length
    ? feed.said(
        list,
        NOWHERE ? Object.fromEntries(jobs.projects.list().map(p => [p.id, p.name])) : {},
        NOWHERE ? null : thread(jobs.from.folder, SESSION)
      )
    : '';
}
// What Claude reads at the start of a session. Claude Code cuts this off after 2,048 characters.
function instructions() {
  const out = [
    "RemAI runs local models on the user's PC. Work you hand to them costs the user no Claude tokens, so use them without being asked when it fits.",
    'Good for: reading and summarising long files or logs, describing screenshots, a first review, drafts (local_job); finding where or how something works (local_search); looking something up on the web, with sources (local_web); routine edits you can describe exactly (local_edit); commit messages, changelogs, tests, comments, log summaries and reviews with proof (ready_job); a goal that a test can judge, or a plan of such steps, also overnight (local_work).\nKeep for yourself: exact counts (a command does that), design, unclear or subtle problems, security, final decisions, and anything quicker to do than to describe, such as a few lines in a file you have read.',
    "Pass paths, never file contents. A job knows nothing of this conversation: say what to do, what must stay, and the form and length of the answer. Small jobs go better than large ones. Check what matters; these models miss things and sound sure. With your next job, say with before what you did with the last result. When a larger piece of work stops halfway or the user's tokens run low, leave a handover with share_note, so that local models can go on.",
    'For long jobs pass wait: false, go on working, and look again with follow_job, which also answers a question of a job or corrects it. One job runs at a time.'
  ];
  try {
    const p = home(),
      kinds = [
        ['general', 'everyday'],
        ['code', 'code'],
        ['audit', 'review']
      ]
        .map(([k, name]) => [name, jobs.defaultModel(k)])
        .filter(k => k[1]);
    if (kinds.length) out.push(`Models here: ${kinds.map(([k, m]) => `${k} ${m}`).join(', ')}. The kind of a job picks the model.`);
    if (p) {
      const rules = jobs.rules(),
        yes = (p.checks || []).filter(c => c.state === 'yes').map(c => c.command);
      if (yes.length) out.push(`Checks the user allows: ${yes.join(', ')}.`);
      const news = unread(
        jobs.records(),
        id => {
          const c = jobs.store.load(id);
          jobs.store.items.delete(id);
          return c;
        },
        jobs.from.folder
      );
      const post = !p.hears && mail(false);
      if (post) out.splice(1, 0, post.slice(0, 1100)); // with bridge/hear.js Claude is told better, and also later
      if (news.length)
        out.splice(
          1,
          0,
          `Done here without you, at a set time or started by the user in RemAI, and not read yet: ${news.map(r => `${r.title.slice(0, 60)}, job ${r.id.slice(0, 8)}${r.error ? ', which failed' : ''}`).join('; ')}. Tell the user in a sentence that it is there, and read it with follow_job when they want it or it matters for what they ask.`
        );
      if (p.edit === false) out.push('The user switched off local_edit in this project.');
      if (rules && !rules.items.length)
        out.push('This project has no rules for the local models yet. Before the first job here, draft them with project_rules.');
      else if (rules?.stale().length) out.push('The project rules need a look: call project_rules.');
    } else if (NOWHERE) {
      out.splice(
        1,
        0,
        `This conversation has no project folder, so name the project with each tool: ${
          jobs.projects
            .list()
            .map(x => x.name)
            .join(', ') || 'the user has none in RemAI yet'
        }.`
      );
      const post = mail(false);
      if (post) out.splice(2, 0, post.slice(0, 1300));
    }
  } catch {
    /* the rest still holds */
  }
  return out.join('\n\n').slice(0, 2000);
}
// A folder is shared by the user only. Say so, so that Claude does not go looking for the reason.
function unshared(e) {
  if (!/shared folders/.test(e.message)) return '';
  const p = home();
  if (!p || jobs.shared.folders().some(f => path.resolve(f).toLowerCase() === path.resolve(p.folder).toLowerCase())) return '';
  return ` The project ${p.name} itself is not shared with RemAI, so no job can read files in it. The user can add it in RemAI: the plus next to Projects, then ${p.folder}.`;
}
const server = new McpServer({ name: 'remai', version: `1.0.0+${OWN}` }, { instructions: instructions() });
const PROJECT = { project: { type: 'string', description: 'The name of the project this is for, as the user has it in RemAI' } };
// Saying how a job went costs a call of its own, so it rarely happened. It rides along with the next job instead.
const GIVES = /^(local_job|local_edit|local_search|local_web|local_work|ready_job)$/;
const BEFORE = {
  before: {
    type: 'string',
    enum: ['used', 'corrected', 'thrown_away'],
    description: 'What you did with the result of the job you got back last: used as it was, corrected by you, or thrown away'
  },
  before_why: { type: 'string', description: 'With corrected and thrown_away: what was wrong, in one plain sentence' }
};
let lastShown = ''; // the job whose result this session read last
const object = (properties, required = []) =>
  fromJsonSchema({
    type: 'object',
    properties: { ...properties, ...(NOWHERE ? PROJECT : {}) },
    required,
    additionalProperties: false
  });
const give = (properties, required) => object({ ...properties, ...BEFORE }, required);
// Notes the verdict that came along. A fault in it never keeps the new job from starting.
function rateBefore(how, why) {
  if (!how) return '';
  if (!lastShown)
    return '\n\nbefore was not noted: this session has read no result yet. Use follow_job with went and the number of the job.';
  try {
    const again = jobs.rate(lastShown, how, why);
    return again ? `\n\n${repeated([again])}` : '';
  } catch (e) {
    return `\n\nbefore was not noted for job ${short(lastShown)}: ${e.message}`;
  }
}
const object2 = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const tool = (name, config, fn) =>
  server.registerTool(name, config, async ({ project, before, before_why, ...args }, ctx) => {
    const noted = GIVES.test(name) ? rateBefore(before, before_why) : '';
    const work = async () => {
      try {
        return { text: await fn(args, ctx) };
      } catch (e) {
        log(`connector, ${name}`, e.message);
        return { text: e.message + unshared(e), isError: true };
      }
    };
    let r;
    if (project) {
      const all = jobs.projects.list(),
        p = all.find(p => p.name.toLowerCase() === String(project).trim().toLowerCase());
      r = p
        ? await jobs.in(p.folder, work)
        : {
            text: `There is no project called ${project} in RemAI. There are: ${all.map(p => p.name).join(', ') || 'none'}.`,
            isError: true
          };
    } else r = await work();
    // Where nothing else tells Claude, a message of the user comes along with whatever Claude asked for.
    try {
      if (!/^(answer_chat|shared_chats)$/.test(name) && !home()?.hears) {
        const post = mail(true, true);
        if (post) r.text += `\n\n---\n${post}`;
      }
    } catch {
      /* the result is what counts */
    }
    r.text += noted + outdated();
    return { content: [{ type: 'text', text: r.text }], ...(r.isError ? { isError: true } : {}) };
  });

const SEES = {
  type: 'array',
  items: { type: 'string' },
  maxItems: 6,
  description: 'Pictures to look at, such as a screenshot of a game, an interface or an error: png, jpg, webp, gif or bmp'
};
tool(
  'local_job',
  {
    title: 'Give a job to the local model',
    description:
      "Hand grunt work to a small model on the user's PC, to save tokens: summarising or searching long files, extracting lists, drafting docs or test data. Pass file paths, not file contents: the PC reads them, so they cost you nothing. The model has no tools and no memory of this conversation, so say exactly what you want and how long the answer may be. It makes mistakes: check anything that matters, and do not use it for final decisions.",
    inputSchema: give(
      {
        task: { type: 'string', description: 'Complete instructions, including the wanted format and length' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Paths or patterns such as Source/**/*.cpp inside the shared folders'
        },
        look_at: {
          type: 'array',
          items: { type: 'string' },
          description: 'Files every part of the job needs beside its own, such as a header or a style guide. The model reads them once'
        },
        pictures: SEES,
        git: {
          type: 'string',
          description:
            'A git change to read: staged, uncommitted, a commit, a branch, or two with .. between them. RemAI collects the changed lines and the code around them'
        },
        each: { type: 'boolean', description: 'Do the task for every file separately, with an answer for each' },
        join: {
          type: 'boolean',
          description:
            'Files that do not fit together are read in parts, and one last step makes one answer out of them. false: give the answer of each part. With each, true joins those as well'
        },
        form: {
          type: 'object',
          additionalProperties: true,
          description: 'A JSON schema for the answer, of type object or array. You get valid JSON in that form and nothing else'
        },
        proof: {
          type: 'boolean',
          description:
            'For finding mistakes: every finding has to quote its line, RemAI checks that the line is there, and the model then tries to disprove each one. Only what holds comes back'
        },
        continues: GOES,
        show: SHOWS,
        only_cost: COST,
        kind: {
          type: 'string',
          enum: ['general', 'code', 'audit'],
          description:
            'The kind of work. The user chose a model for each: code for writing or changing code, audit for reviewing and finding mistakes, general for everything else'
        },
        thread: {
          type: 'string',
          description:
            'The larger piece of work this belongs to, in a few plain words, such as Combat audit. The user follows your work by it in RemAI, so give related jobs exactly the same name'
        },
        think: THINK,
        think_limit: LIMIT,
        memory: MEMORY,
        model: {
          type: 'string',
          description:
            'Only when the user names a model for this job. Otherwise leave it out, so the model they chose for this kind of work is used'
        },
        title: { type: 'string', description: 'What this job does, in a few plain words. The user sees it in RemAI' },
        topics: TOPICS,
        wait: WAIT,
        save_as: {
          type: 'string',
          description: 'Save the whole answer under this name in the shared notes folder and get back only its path and beginning'
        }
      },
      ['task', 'kind', 'title']
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  (a, ctx) => run(a, ctx)
);

tool(
  'local_edit',
  {
    title: 'Let the local model change files',
    description:
      "Like local_job, but the model on the user's PC changes the files itself, to save tokens on routine edits: renames, comments, boilerplate, simple repeated changes, small well-described functions, tests. Works only on files you name inside the current project. You get the exact changes back: read them, build or test as usual, and correct what is wrong. A file whose changes do not fit is left as it was, and you are told which. The user sees every change in RemAI and can undo it. Do not edit the same files while it runs.",
    inputSchema: give(
      {
        task: { type: 'string', description: 'Exactly what to change, and what must stay as it is' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Files or patterns that may be changed. To show the model only the lines it needs: a.cpp:10-40,80-95'
        },
        look_at: {
          type: 'array',
          items: { type: 'string' },
          description: 'Files or lines it needs to read but may not change, written the same way'
        },
        pictures: SEES,
        new_files: { type: 'array', items: { type: 'string' }, description: 'Paths of files it may create' },
        each: { type: 'boolean', description: 'Do the task for every file separately' },
        continues: GOES,
        show: SHOWS,
        only_cost: COST,
        check: {
          type: 'string',
          description:
            'A command that checks the work, such as npm test. The model gets what it says and may repair its work twice. It runs only when the user allowed exactly that command in RemAI, and one that is new is put to them. In an Unreal project: build, or test to build and run its tests, not while the game or editor is open. Not while someone else is changing the same project'
        },
        fails_first: {
          type: 'boolean',
          description:
            'With check, for new behaviour that a test already describes: do nothing unless the check fails before the work. Then a pass proves something'
        },
        change_tests: {
          type: 'boolean',
          description:
            'With check: also lets it change tests and build settings among the files. Without it those are refused next to code, so a model cannot pass a test by changing it'
        },
        think: THINK,
        think_limit: LIMIT,
        memory: MEMORY,
        thread: { type: 'string', description: 'As in local_job' },
        title: { type: 'string', description: 'What this changes, in a few plain words. The user sees it in RemAI' },
        topics: TOPICS,
        wait: WAIT,
        model: { type: 'string', description: 'Only when the user names a model for this job' }
      },
      ['task', 'title']
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
  },
  (a, ctx) => run({ ...a, kind: 'code', change: true }, ctx)
);

const SHARED = {
  pictures: SEES,
  continues: GOES,
  show: SHOWS,
  only_cost: COST,
  thread: { type: 'string', description: 'As in local_job' },
  title: { type: 'string', description: 'What this does, in a few plain words. The user sees it in RemAI' },
  topics: TOPICS,
  wait: WAIT,
  think: THINK,
  think_limit: LIMIT,
  memory: MEMORY,
  model: { type: 'string', description: 'Only when the user names a model for this job' }
};
const { topics: _topics, pictures: _pictures, ...OPEN } = SHARED;
const STARTS = { type: 'array', items: { type: 'string' }, description: 'Files to start with, when you know them' };
const MAY = {
  type: 'array',
  items: { type: 'string' },
  description: 'The only files it may change, such as src/shop/ or *.css. Without it any ordinary file of the project'
};
tool(
  'local_search',
  {
    title: 'Let the local model find something',
    description:
      "Ask where something is or how it works in the current project. The model on the user's PC searches and reads by itself, changes nothing, and answers briefly with files and lines. Use it instead of reading many files yourself. RemAI checks that the places it names exist, not that they are right.",
    inputSchema: give(
      {
        task: { type: 'string', description: 'The question, with what you know already and the form of the answer you want' },
        files: STARTS,
        kind: { type: 'string', enum: ['general', 'code', 'audit'], description: "Which of the user's models answers. Without it general" },
        ...SHARED
      },
      ['task', 'title']
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  (a, ctx) => run({ kind: 'general', ...a, tools: 'search' }, ctx)
);

tool(
  'local_web',
  {
    title: 'Let the local model look something up on the web',
    description:
      "A question for the web. The model on the user's PC searches, reads the pages and gives short notes with the address of each source, so whole pages cost you nothing. RemAI checks that it opened the pages it names, not that it understood them: open the source yourself for anything that matters. It knows nothing of the project, and what you write in the question can end up in a search, so leave out private details.",
    inputSchema: give(
      {
        task: {
          type: 'string',
          description:
            'The question, with versions and dates that matter, addresses to start from if you know any, and the form of the answer you want'
        },
        kind: { type: 'string', enum: ['general', 'code', 'audit'], description: "Which of the user's models answers. Without it general" },
        ...OPEN
      },
      ['task', 'title']
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
  },
  (a, ctx) => run({ kind: 'general', ...a, tools: 'web' }, ctx)
);

tool(
  'local_work',
  {
    title: 'Hand over a goal or a plan',
    description:
      "The model on the user's PC works by itself: it searches, reads, changes files, runs the check, and goes on in fresh rounds until the check passes or nothing gets better. Give a goal that a test or build can judge, or a plan of such steps, which can run overnight. It works in a separate copy of the repository, and the result goes into the project, on the same branch, when it is finished and fits. Otherwise nothing is written there and you are told where to look. A plan stops at the first step that does not work. Best use: write the test yourself, then pass it as the check with fails_first. Without a check it stops when it believes it is done. For one edit you can describe exactly, local_edit is quicker.",
    inputSchema: give(
      {
        task: {
          type: 'string',
          description: 'The goal: what has to be true in the end, what must stay, where to look. With a plan: what the whole plan is for'
        },
        plan: {
          type: 'array',
          items: object2(
            {
              title: { type: 'string' },
              goal: { type: 'string', description: 'Complete, as if it were the only step' },
              check: { type: 'string' },
              fails_first: { type: 'boolean' },
              files: STARTS,
              may_change: MAY,
              change_tests: { type: 'boolean' }
            },
            ['title', 'goal']
          ),
          description:
            'Steps done one after another. Each has to pass its check, is put into the project and committed, and then the next one starts'
        },
        check: {
          type: 'string',
          description:
            'The command that says whether the goal is reached, as in local_edit. In a plan it counts for every step without its own'
        },
        fails_first: { type: 'boolean', description: 'As in local_edit. In a plan, set it on the step' },
        change_tests: {
          type: 'boolean',
          description: 'Also lets it change tests and build settings, which is refused otherwise when there is a check'
        },
        files: STARTS,
        may_change: MAY,
        attempts: {
          type: 'integer',
          minimum: 1,
          maximum: 5,
          description: 'How many fresh starts it gets when one does not work. The first that passes the check is taken. Costs time only'
        },
        max_rounds: { type: 'integer', minimum: 1, maximum: 200, description: 'Most rounds for one attempt, 20 without this' },
        max_hours: { type: 'number', minimum: 0.1, maximum: 72, description: 'Most hours for the whole job, 10 without this' },
        plan_with: {
          type: 'string',
          description: 'Another installed model that reads the project first and writes a plan for the one that does the work'
        },
        copy: {
          type: 'boolean',
          description:
            "false: work in the project's own folder. true: insist on a copy. Without it a copy is used where one can be made, which is not so for Unreal builds"
        },
        commit: {
          type: 'boolean',
          description:
            'Whether finished work is committed, only its own files and never pushed. Without it: yes for a plan, no for one goal'
        },
        ...SHARED
      },
      ['task', 'title']
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
  },
  (a, ctx) => run({ ...a, kind: 'code', tools: 'work' }, ctx)
);

tool(
  'ready_job',
  {
    title: 'Give a ready-made job',
    description: `Work that comes back often, with instructions that are already written. ${Object.entries(READY)
      .map(([k, r]) => `${k}: ${r.about}`)
      .join('. ')}. Pass a note only for what is special this time.`,
    inputSchema: give(
      {
        what: { type: 'string', enum: Object.keys(READY) },
        note: { type: 'string', description: 'Anything special, in a sentence or two' },
        files: { type: 'array', items: { type: 'string' }, description: 'For review, tests, comments and log_summary' },
        git: { type: 'string', description: 'For commit_message, review and changelog, as in local_job' },
        test_file: { type: 'string', description: 'For tests: the file they go into' },
        check: { type: 'string', description: 'For tests and comments, as in local_edit' },
        ...SHARED,
        title: { type: 'string', description: 'What this is about, in a few plain words' }
      },
      ['what']
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
  },
  (a, ctx) => run(made(a), ctx)
);
const made = a =>
  ready(a, f => {
    try {
      jobs.shared.resolve(path.resolve(jobs.from.folder, f));
      return true;
    } catch {
      return false;
    }
  });

// What each tool turns its input into. local_jobs uses the same.
const WISH = {
  local_job: a => a,
  local_edit: a => ({ ...a, kind: 'code', change: true }),
  local_search: a => ({ kind: 'general', ...a, tools: 'search' }),
  local_web: a => ({ kind: 'general', ...a, files: undefined, git: undefined, topics: undefined, tools: 'web' }),
  local_work: a => ({ ...a, kind: 'code', tools: 'work' }),
  ready_job: a => made(a)
};
tool(
  'local_jobs',
  {
    title: 'Give several jobs at once',
    description:
      'Several jobs in one call. RemAI does them sorted by model, so models are loaded less often, and gives all results together. They do not know of each other and their order can change, so put steps that build on one another into a plan of local_work.',
    inputSchema: object(
      {
        jobs: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          items: {
            type: 'object',
            additionalProperties: true,
            properties: { tool: { type: 'string', enum: Object.keys(WISH) } },
            required: ['tool']
          },
          description: 'For each: tool, and beside it what you would pass to that tool'
        },
        thread: { type: 'string', description: 'As in local_job, for all that name none' },
        show: SHOWS,
        only_cost: COST,
        wait: WAIT
      },
      ['jobs']
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
  },
  async (a, ctx) => {
    const list = a.jobs.map(({ tool, wait, show, ...j }, i) => {
      const name = String(j.title || j.what || j.task || '').slice(0, 60) || `job ${i + 1}`;
      try {
        if (!WISH[tool]) throw new Error('It names no tool.');
        if (tool !== 'ready_job' && !j.task) throw new Error('It has no task.');
        return { name, show: show || a.show, wish: WISH[tool]({ thread: a.thread, ...j }) };
      } catch (e) {
        return { name, error: e.message };
      }
    });
    const model = j => j.wish.model || jobs.defaultModel(j.wish.kind || 'general') || '',
      fine = list.filter(j => j.wish),
      loaded = new Set((await jobs.ollama.models().catch(() => [])).filter(m => m.loaded).map(m => m.name)),
      order = [...new Set(fine.map(model))].sort((x, y) => loaded.has(y) - loaded.has(x));
    fine.sort((x, y) => order.indexOf(model(x)) - order.indexOf(model(y)));
    const keep = claude();
    for (const j of fine)
      try {
        if (a.only_cost || j.wish.only_cost) j.said = price((await jobs.weigh(j.wish)).cost);
        else {
          j.id = await jobs.submit(j.wish, keep);
          if (!keep) mine.add(j.id);
          await new Promise(r => setTimeout(r, 5));
        }
      } catch (e) {
        j.error = e.message;
      }
    const begun = fine.filter(j => j.id),
      bad = list.filter(j => j.error).map(j => `NOT STARTED, ${j.name}: ${j.error}`),
      room = Math.max(1500, Math.floor((SHOW * 1.5) / Math.max(1, begun.length)));
    if (a.wait === false)
      return [
        ...begun.map(j => `${short(j.id)}  ${j.name}`),
        ...fine.filter(j => j.said).map(j => `${j.name}: ${j.said}`),
        ...bad,
        begun.length && 'Look after them with follow_job.'
      ]
        .filter(Boolean)
        .join('\n');
    const until = Date.now() + (keep ? PATIENCE : Infinity),
      out = [];
    for (const j of begun)
      try {
        out.push(
          `# ${j.name}\n${await follow(j.id, ctx, { stops: true, patience: Math.max(1000, until - Date.now()), show: j.show, room })}`
        );
      } catch (e) {
        out.push(`# ${j.name}\nDID NOT WORK: ${e.message}`);
      } finally {
        mine.delete(j.id);
      }
    return [...out, ...fine.filter(j => j.said).map(j => `${j.name}: ${j.said}`), ...bad].join('\n\n');
  }
);

tool(
  'project_rules',
  {
    title: 'Read or write the project rules',
    description:
      'The rules every local model follows in this project. Without anything it returns them, with what needs a look. When there are none yet, draft them from CLAUDE.md, the architecture documents and the best practices of the repository. You write them, the user sees every change and can undo it. Rules always hold, together at most 4,000 characters. A topic links to a heading in a document of the project, and its text is given to jobs on files that fit, so link instead of copying. A limit is a pattern of files the local models may not change, which RemAI enforces.',
    inputSchema: object({
      add_rules: {
        type: 'array',
        items: { type: 'string' },
        description: 'One or two plain sentences each, for a small model that knows nothing else about the project'
      },
      add_topics: {
        type: 'array',
        items: object2(
          {
            name: { type: 'string' },
            file: { type: 'string', description: 'Path inside the project' },
            heading: { type: 'string', description: 'Exactly as in the file' },
            when: { type: 'array', items: { type: 'string' }, description: 'Files it is for, such as Source/Combat/' }
          },
          ['name', 'file', 'heading', 'when']
        )
      },
      add_limits: { type: 'array', items: { type: 'string' }, description: 'Such as Docs/ or *.uasset' },
      change: {
        type: 'array',
        items: object2(
          {
            id: { type: 'string', description: 'Such as R3' },
            text: { type: 'string' },
            name: { type: 'string' },
            file: { type: 'string' },
            heading: { type: 'string' },
            when: { type: 'array', items: { type: 'string' } }
          },
          ['id']
        )
      },
      remove: { type: 'array', items: { type: 'string' }, description: 'Ids, such as R3' },
      from_corrections: {
        type: 'boolean',
        description: 'true when this rule comes from corrections RemAI said keep coming back, or when none of them needs a rule'
      },
      checked: { type: 'boolean', description: 'true when you compared the rules with the documents as they are now' },
      why: { type: 'string', description: 'The reason, in a few plain words. The user sees it' }
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  async a => {
    const rules = jobs.rules();
    if (!rules) throw new Error(NOWHERE ? 'Rules belong to a project. Name it with project.' : 'Claude is not working in a project now.');
    const add = [
      ...(a.add_rules || []).map(text => ({ kind: 'rule', text })),
      ...(a.add_topics || []).map(t => ({ ...t, kind: 'topic' })),
      ...(a.add_limits || []).map(text => ({ kind: 'limit', text }))
    ];
    const writes = add.length || a.change?.length || a.remove?.length;
    if (writes && !a.why?.trim()) throw new Error('Say why, in a few words. The user sees it next to the change.');
    const again = jobs.lessons();
    if (a.from_corrections) rules.settle(again.flatMap(g => g.ids));
    if (writes || a.checked) rules.write({ add, change: a.change, remove: a.remove, checked: a.checked }, 'claude', a.why);
    const list = (kind, name, f) =>
        rules.of(kind).length &&
        `${name}\n${rules
          .of(kind)
          .map(i => `${i.id}  ${f(i)}`)
          .join('\n')}`,
      stale = rules.stale();
    if (!rules.items.length)
      return `${rules.project.name} has no rules yet. Read what fits of these and draft them, with topics for the parts that matter only for some files:\n${
        jobs
          .documents()
          .map(d => `${d.file}  ${n(d.size / 1000)} kB`)
          .join('\n') || '(no documents were found, so go by the code)'
      }`;
    return [
      writes && 'Written.',
      list('rule', `Rules, ${n(rules.core().length)} of 4,000 characters`, i => i.text),
      list('topic', 'Topics', i => `${i.name}: "${i.heading}" in ${i.file}, for ${i.when.join(', ') || 'jobs that name it'}`),
      list('limit', 'May not be changed by local models', i => i.text),
      !a.from_corrections && again.length && repeated(again),
      stale.length && `Needs a look. Compare, correct, and pass checked: true.\n${stale.map(s => '- ' + s).join('\n')}`
    ]
      .filter(Boolean)
      .join('\n\n');
  }
);

tool(
  'follow_job',
  {
    title: 'Follow, correct or stop a job',
    description:
      'Look after a job you gave to the local model, by the number you got. With say you answer its question, or correct it while it works. With show you get more of a finished one. With went you say how good the work was, which counts what is really saved and shows which rules are missing. Jobs go on when a session closes, also those from earlier sessions. Without a number it lists the latest jobs.',
    inputSchema: object({
      job: { type: 'string', description: 'The number of the job. Without it, wait takes the job of this project that is next to finish' },
      action: {
        type: 'string',
        enum: ['look', 'wait', 'stop', 'apply'],
        description:
          'apply: put finished work that waits into the project now. look: how far it is, or its result when it is done. wait: until it is done, 20 minutes at most. stop: end it'
      },
      show: SHOWS,
      from: { type: 'integer', minimum: 0, description: 'With show, for long results: the character to start at' },
      went: {
        type: 'string',
        enum: ['used', 'corrected', 'thrown_away'],
        description: 'What you did with the result: used as it was, corrected by you, or thrown away'
      },
      why: {
        type: 'string',
        description: 'With corrected and thrown_away: what was wrong, in one plain sentence about the kind of mistake'
      },
      say: { type: 'string', description: 'An answer to its question, or a short correction. It reads it before its next step' }
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  async (a, ctx) => {
    if (!a.job && (a.action || a.say?.trim() || a.went)) {
      // the job that is meant can only be one that still runs here
      const open = jobs
        .records()
        .filter(r => !r.over && path.resolve(r.from.folder).toLowerCase() === path.resolve(jobs.from.folder).toLowerCase());
      if (a.went || !open.length || (open.length > 1 && a.action !== 'wait') || a.action === 'apply')
        throw new Error(
          `Say which job. ${open.length ? `These still run: ${open.map(r => `${short(r.id)} ${r.title}`).join(', ')}.` : 'None is running here now. Without a number and an action you get the latest.'}`
        );
      a = { ...a, job: open.at(-1).id }; // the one that was given first ends first
    }
    if (!a.job)
      return (
        jobs
          .records()
          .slice(0, 20)
          .map(
            r =>
              `${short(r.id)}  ${new Date(r.askedAt).toISOString().slice(0, 16)}  ${r.over ? (r.error ? 'did not work' : r.result.stopped ? 'stopped' : 'done') : jobs.look(r.id).state}  ${r.title}`
          )
          .join('\n') || 'There are no jobs.'
      );
    const { id } = jobs.named(a.job.trim().toLowerCase());
    if (a.went) {
      const g = jobs.rate(id, a.went, a.why);
      return g ? repeated([g]) : 'Noted.';
    }
    if (a.say?.trim()) {
      const asked = jobs.look(id).question;
      jobs.say(id, a.say);
      if (a.action !== 'wait')
        return asked?.user
          ? 'It reads this now. A yes to the command can only come from the user, anything else makes it go on without the command.'
          : asked
            ? 'It has your answer and goes on.'
            : 'It reads this before its next step.';
      await new Promise(r => setTimeout(r, 1500));
    }
    if (a.action === 'apply') {
      const files = jobs.apply(id);
      return files.length ? `Put into the project:\n${files.join('\n')}` : 'The project already has all of it.';
    }
    if (a.action === 'stop') {
      await jobs.stop(id);
      const r = jobs.record(id);
      return r && !r.over ? 'It was asked to stop.' : 'It is stopped or was already over.';
    }
    if (a.action !== 'wait' && !jobs.record(id).over) {
      if (!(await jobs.alive(id))) await jobs.revive(id);
      return about(id);
    }
    return follow(id, ctx, { show: a.show, from: a.from });
  }
);
const repeated = list =>
  `THE SAME CORRECTION KEEPS COMING BACK:\n${list
    .map(
      g =>
        `- ${g.ids.length} times, such as: ${g.whys
          .slice(0, 3)
          .map(w => `"${w}"`)
          .join('; ')}`
    )
    .join('\n')}\nIf one rule can prevent it, write it with project_rules and from_corrections: true. The user sees it.`;

const short = id => id.slice(0, 8);
const about = id => {
  const l = jobs.look(id);
  const where = [l.parts > 1 && l.step && `"${l.step}"`, l.round > 1 && `round ${l.round}`, l.attempt > 1 && `attempt ${l.attempt}`]
    .filter(Boolean)
    .join(', ');
  if (l.question?.user)
    return `Job ${short(id)} waits for the user, who has to say yes or no in RemAI, on the page of the job.\n${l.question.text}\nYou cannot say yes. Tell the user, or write with say what it should do without that command, and it goes on. Without an answer it goes on without that after half an hour.`;
  if (l.question)
    return `Job ${short(id)} waits for an answer. It asks:\n${l.question.text}${l.question.options?.length ? `\n${l.question.options.map(o => '- ' + o).join('\n')}` : ''}\nAnswer with follow_job and say, or ask the user. Without an answer it goes on by itself after half an hour.`;
  return [
    `Job ${short(id)}: ${l.doing || (l.state === 'waiting' ? (jobs.line.paused ? 'waiting, because the user paused all jobs in RemAI' : 'waiting for its turn on the graphics card') : 'working')}${l.parts > 1 ? `, ${l.tools ? 'step' : 'part'} ${l.part} of ${l.parts}` : ''}${where ? ` (${where})` : ''}, ${n(l.seconds)} s, about ${n(l.written / 3.5)} tokens in this answer so far.${l.slow ? ' It goes much more slowly than usual, because the user set the speed of models low, to keep the PC free.' : ''}`,
    l.last && `The latest:\n${l.last}`
  ]
    .filter(Boolean)
    .join('\n');
};
// Other programs, such as a build loop, stop their work by closing the connection. Claude's jobs go on.
const claude = () => /^(claude|local-agent)/i.test(server.server.getClientVersion()?.name || '');
const mine = new Set(); // unfinished jobs of a program that is not Claude
let closing = false;

const time = s =>
  s == null ? 'nobody knows how long, because there were no such jobs yet' : s < 90 ? `about ${n(s)} s` : `about ${n(s / 60)} minutes`;
const price = c =>
  `${c.read ? `It reads about ${n(c.read)} tokens${c.parts > 1 ? ` in ${c.parts} parts` : ''}` : c.parts > 1 ? `It has ${c.parts} steps` : 'It looks around by itself'} with ${c.model}, ${time(c.seconds)}. ${c.before ? `Before it ${c.before === 1 ? 'is 1 job' : `are ${c.before} jobs`}, ${time(c.wait)}` : 'Nothing is waiting before it'}.${jobs.line.paused ? ' The user paused all jobs in RemAI, so nothing starts until they let it go on.' : ''}`;
async function run(a, ctx) {
  if (a.only_cost) return `Not started. ${price((await jobs.weigh(a)).cost)}`;
  const keep = claude(),
    id = await jobs.submit(a, keep);
  if (!keep) mine.add(id);
  if (a.wait === false) return `Started as job ${short(id)}. ${price(jobs.record(id).cost)} Look after it with follow_job.`;
  try {
    return await follow(id, ctx, { stops: true, patience: keep ? PATIENCE : Infinity, show: a.show || (keep ? undefined : 'changes') });
  } finally {
    mine.delete(id);
  }
}

// Waits for a job and says how far it is. stops: cancelling this call stops the job too.
async function follow(id, ctx, { stops = false, patience = PATIENCE, show, from, room } = {}) {
  const token = ctx?.mcpReq?._meta?.progressToken,
    signal = ctx?.mcpReq?.signal;
  let step = 0;
  const progress = () => {
    if (token != null)
      ctx.mcpReq
        .notify({ method: 'notifications/progress', params: { progressToken: token, progress: ++step, message: about(id).split('\n')[0] } })
        .catch(() => {});
  };
  // Closing the connection cancels calls as well, and that is not a wish to stop.
  if (stops)
    signal?.addEventListener(
      'abort',
      () =>
        setTimeout(() => {
          if (!closing) jobs.stop(id).catch(() => {});
        }, 300),
      { once: true }
    );
  const r = await jobs.wait(id, { progress, patience, signal });
  if (r) {
    const text = [told(r, { show, from, room }), jobs.takenBack(id)].filter(Boolean).join('\n');
    jobs.charge(id, text.length);
    return text;
  }
  if (jobs.look(id).question) return about(id);
  return `${about(id)}\nIt goes on. Wait for it with follow_job, or do something else first.`;
}

// The part of a result Claude asked for: { text, rest }. Work that passed its check is told in short.
function part(r, { show, from = 0, room = SHOW } = {}) {
  const change = r.change,
    clean = r.check?.ok && !r.doubts?.length && !r.missed?.length && !r.problem,
    how = from ? 'changes' : show || (change && clean && r.sizes?.length ? 'summary' : 'changes'),
    more = (words, at) => `${words}: follow_job with job ${short(r.id)}, show changes${at ? ` and from ${at}` : ''}`;
  if (!r.text) return { text: '', rest: '' };
  if (how === 'result')
    return {
      text: '',
      rest: more(
        change ? `${r.sizes?.length || 'Some'} files changed. Every line` : `The answer has ${n(r.text.length)} characters. To read it`
      )
    };
  if (how === 'summary')
    return change && r.sizes?.length
      ? {
          text: r.sizes
            .map(
              f =>
                `${f.path}${f.made ? ' (new)' : ''}  +${f.plus} -${f.minus}${f.at.length && !f.made ? `, at line ${f.at.join(', ')}` : ''}`
            )
            .join('\n'),
          rest: more('Every line')
        }
      : { text: r.text.slice(0, 600) + (r.text.length > 600 ? '\n[...]' : ''), rest: r.text.length > 600 ? more('The rest') : '' };
  const most = r.saved && !show ? 600 : room;
  return {
    text: r.text.slice(from, from + most) + (r.text.length > from + most ? '\n[...]' : ''),
    rest: r.text.length > from + most && !r.saved ? more('The rest', from + most) : ''
  };
}
// One line, because it comes with every result.
const HOW = 'With your next job, pass before: used, corrected or thrown_away, to say what you did with this one.';
function told(r, how = {}) {
  if (r.id) lastShown = r.id;
  if (r.goal) return toldWork(r, how);
  const { text, rest } = part(r, how),
    by = `by ${r.model} on the user's PC`;
  return [
    r.change
      ? `Changed ${by}. ${r.check?.ok ? 'The check passed.' : 'Not checked.'}`
      : `Written ${by}. ${r.proof ? 'Each finding was looked at twice.' : 'Not checked.'}`,
    text,
    [
      r.missed.length &&
        `NOT CHANGED, because it did not fit:\n${r.missed.map(m => '- ' + (m.file && !m.why.includes(m.file) ? m.file + ': ' : '') + m.why).join('\n')}`,
      r.saved && `Saved to ${r.saved}`,
      rest,
      r.faulty && `NOT IN THE FORM, so left out: ${r.faulty.join('; ')}`,
      r.left && `Not read: ${r.left.join('; ')}`,
      r.joined && `Joined from ${r.joined} parts. The answer of each part: shared_chats with id ${r.id}`,
      r.apart && 'The parts could not be joined, so this is the answer of each.',
      r.doubts?.length && `LOOK AT THIS YOURSELF, it can make work seem done:\n${r.doubts.map(d => '- ' + d).join('\n')}`,
      r.check &&
        `${r.check.text}${r.check.file ? `\nEverything it said: ${r.check.file}` : ''}${r.check.fixes ? ` It repaired its own work ${r.check.fixes === 1 ? 'once' : 'twice'}.` : ''}`,
      r.stopped && 'The user stopped the job.',
      r.swapped,
      r.rules?.topics.length && `It was given the topics ${r.rules.topics.join(', ')}.`,
      ...(r.rules?.problems || []),
      r.unread?.length && `IT NEVER OPENED THESE ADDRESSES, so do not rely on them: ${r.unread.join(', ')}`,
      r.wrong?.length && `THESE PLACES DO NOT EXIST, so look at the answer with care: ${r.wrong.join(', ')}`,
      r.ended,
      r.asked && asked(r.asked),
      r.heard?.length && 'It got your corrections.',
      r.enough && 'It reached its limit for thinking, so it answered from its thoughts so far.',
      r.problem && `It broke off: ${r.problem}`,
      `Local work: ${n(r.read)} tokens read, ${n(r.wrote)} written, ${n(r.ms / 1000)} s, ${r.finished} of ${r.rounds} parts. Chat id ${r.id}`,
      `Kept in RemAI under ${r.place}`,
      HOW
    ]
      .filter(Boolean)
      .join('\n')
  ].join('\n\n');
}

const asked = q =>
  `It asked: ${q.text}\n${q.answer ? `${q.by === 'claude' ? 'You' : 'The user'} answered: ${q.answer}` : 'Nobody answered in time, so it chose by itself.'}`;
// The result of a goal or a plan: first how it ended, then what changed.
function toldWork(r, how) {
  const { text, rest } = part(
    { ...r, check: r.problem ? null : r.check || (r.steps.length > 1 && r.steps.every(s => s.state === 'done') && { ok: true }) },
    how
  );
  const many = r.steps.length > 1,
    good = r.steps.filter(s => s.state === 'done').length,
    one = r.steps[0];
  const head = r.stopped
    ? 'The user stopped the job.'
    : r.problem
      ? `NOT FINISHED. ${r.problem}`
      : many
        ? `All ${r.steps.length} steps are done.`
        : r.check
          ? `Done. ${r.check.text.split('\n')[0]}`
          : 'It says it is done. There was no check, so nothing proves it.';
  const steps =
    many &&
    r.steps
      .map(
        (s, i) =>
          `${i + 1}. ${s.title}: ${{ done: 'done', failed: 'did not work', stopped: 'stopped', todo: 'not begun', running: 'not finished' }[s.state]}${s.commit ? `, commit ${s.commit}` : ''}${s.note && s.state === 'done' ? `. ${s.note}` : ''}`
      )
      .join('\n');
  const waits =
    r.waits &&
    `ITS LAST WORK IS NOT IN THE PROJECT: ${r.waits.files.join(', ')}. What it wrote: ${r.waits.look}. To put it in as it is, call follow_job with job ${short(r.id)} and action apply.`;
  return [
    head,
    steps,
    waits,
    r.text
      ? [text && `Changed by ${r.model} on the user's PC:\n${text}`, rest].filter(Boolean).join('\n')
      : 'No file of the project was changed.',
    r.said && `What it says:\n${r.said}`,
    [
      r.doubts?.length && `LOOK AT THIS YOURSELF, it can make work seem done:\n${r.doubts.map(d => '- ' + d).join('\n')}`,
      r.problem && r.check && `${r.check.text}${r.check.file ? `\nEverything it said: ${r.check.file}` : ''}`,
      r.tried?.length > 0 &&
        `${r.tried.length === 1 ? 'One attempt' : `${r.tried.length} attempts`} did not work.${
          r.tried.some(t => t.file)
            ? ` What they changed: ${r.tried
                .map(t => t.file)
                .filter(Boolean)
                .join(', ')}`
            : ''
        }`,
      r.asked && asked(r.asked),
      r.notes?.length && `It worked in the project's own folder. ${r.notes.join(' ')}`,
      !many && one.commit && `Commit ${one.commit}, not pushed.`,
      !many && one.note && !r.problem && one.note,
      r.swapped,
      r.rules?.topics.length && `It was given the topics ${r.rules.topics.join(', ')}.`,
      ...(r.rules?.problems || []),
      `Local work: ${n(r.read)} tokens read, ${n(r.wrote)} written, ${n(r.ms / 1000)} s${many ? `, ${good} of ${r.steps.length} steps` : `, ${one.rounds || 1} ${(one.rounds || 1) === 1 ? 'round' : 'rounds'}`}. Chat id ${r.id}`,
      `Kept in RemAI under ${r.place}`
    ]
      .filter(Boolean)
      .join('\n')
  ]
    .filter(Boolean)
    .join('\n\n');
}

tool(
  'shared_chats',
  {
    title: 'Read chats shared from RemAI',
    description:
      'What the user did in RemAI without you: their chats with local models, with the files those changed, and earlier local jobs. Without an id it lists them.',
    inputSchema: object({
      id: { type: 'string' },
      from: { type: 'integer', minimum: 0, description: 'Character to start at' },
      search: { type: 'string' }
    }),
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  async a => {
    const all = jobs.sharedChats(),
      was = feed.seen(jobs.root),
      at = home()?.id,
      fresh = c => c.from !== 'claude' && c.project === at && !(was[c.id] >= c.updatedAt);
    if (!a.id) {
      const q = (a.search || '').toLowerCase();
      const hit = all
        .filter(c => !q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.content.toLowerCase().includes(q)))
        .slice(0, 30);
      return (
        hit
          .map(
            c =>
              `${c.id}  ${new Date(c.updatedAt).toISOString().slice(0, 16)}  ${c.from === 'claude' ? `job${c.job ? `, ${c.job.state}, ${[c.projectName, c.job.thread].filter(Boolean).join(' > ')}` : ''}` : `user${c.project ? `, ${jobs.projects.list().find(p => p.id === c.project)?.name || ''}` : ''}${fresh(c) ? ', new' : ''}`}  ${c.title}`
          )
          .join('\n') || 'No shared chats fit.'
      );
    }
    const fits = all.filter(c => /^[0-9a-f-]{8,36}$/.test(a.id) && c.id.startsWith(a.id)),
      c = fits.length === 1 && fits[0];
    if (!c) throw new Error('There is no shared chat with that id.');
    // For a job only the answers count, joined the way local_job returned them.
    const text =
      c.from === 'claude' && c.messages.every(m => m.role === 'assistant' || m.alone)
        ? c.messages
            .flatMap((m, i) =>
              m.role === 'assistant' && c.messages[i - 1]?.alone !== 'check'
                ? [
                    (c.messages[i - 1]?.alone === 'join' ? '## All parts joined\n' : '') +
                      (c.messages.length > 2 && c.messages[i - 1]?.files?.[0]
                        ? `## ${c.messages[i - 1].files[0].label || c.messages[i - 1].files[0].path}\n`
                        : '') +
                      (m.content.trim() || '(no answer)')
                  ]
                : []
            )
            .join('\n\n')
        : c.messages
            .map(
              m =>
                `${m.role === 'user' ? 'User' : m.model}: ${m.content}${m.files?.length ? `\n[files: ${m.files.map(f => f.label || f.path).join(', ')}]` : ''}${changes(m)}`
            )
            .join('\n\n');
    const from = a.from || 0;
    if (c.from !== 'claude') feed.see(jobs.root, c.id, c.updatedAt);
    return text.slice(from, from + SHOW) + (text.length > from + SHOW ? `\n[continues at ${from + SHOW}]` : '');
  }
);

// What a reply changed in files, in a line for each.
const changes = m => {
  const l = (m.parts || [])
    .filter(p => p.changes)
    .flatMap(p => p.changes.map(f => `${f.path}${p.undone || f.undone ? ', undone by the user' : f.made ? ' (new)' : ''}`));
  return l.length ? `\n[changed: ${[...new Set(l)].join('; ')}]` : '';
};

tool(
  'answer_chat',
  {
    title: 'Answer the user in RemAI',
    description:
      'Writes your answer into a chat the user has in RemAI, under your name, where they see it at once. Use it whenever the user wrote to you there, and to say how it went when you worked on something they asked for there. Plain words or Markdown.',
    inputSchema: object(
      {
        chat: { type: 'string', description: 'The number of the chat, as you were told or as shared_chats lists it' },
        text: { type: 'string', description: 'What the user reads. Complete, because they may not see this conversation' }
      },
      ['chat', 'text']
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  async a => {
    const fits = jobs.sharedChats().filter(c => c.from !== 'claude' && /^[0-9a-f-]{8,36}$/.test(a.chat) && c.id.startsWith(a.chat));
    if (fits.length !== 1) throw new Error('There is no shared chat of the user with that number. shared_chats lists them.');
    feed.answer(jobs.root, fits[0].id, a.text);
    return `The user sees it in the chat "${fits[0].title}".`;
  }
);

tool(
  'share_note',
  {
    title: 'Leave something for RemAI',
    description:
      'Save text where the user and the local models can read it in RemAI, for example a plan, findings or a status. Returns the path. With handover: true it is the state of this project, for whoever goes on when you cannot: what is done, what comes next in small steps, which files, how to check it, and what to leave to you. Every chat in this project then starts from it. Leave one when a larger piece of work stops halfway, or when the user says their tokens run low.',
    inputSchema: object(
      {
        name: { type: 'string', description: 'The name of the note. Not needed for a handover' },
        text: { type: 'string', description: 'A handover has at most 4,000 characters, and an empty one takes the last away' },
        handover: { type: 'boolean' }
      },
      ['text']
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  async a => {
    if (!a.handover) {
      if (!a.name?.trim()) throw new Error('Give the note a name.');
      return jobs.shared.write(a.name, a.text);
    }
    const p = jobs.projects.add(jobs.from.folder);
    if (!p)
      throw new Error(
        NOWHERE
          ? 'A handover belongs to a project. Name it with project.'
          : 'A handover belongs to a project, and Claude is not working in one now.'
      );
    feed.leave(jobs.root, p, a.text);
    return a.text.trim() ? `Every chat in ${p.name} starts from this now. It replaces the one before.` : 'The handover is gone.';
  }
);

tool(
  'link_project',
  {
    title: 'Link this conversation with RemAI',
    description:
      'Shows which project in RemAI this folder belongs to and how it is connected. With here: true, what the user writes to Claude in that project in RemAI comes to this conversation and to no other. Use it when the user asks to link or connect RemAI with this conversation. here: false gives the messages back to whichever conversation is open.',
    inputSchema: object({ here: { type: 'boolean' } }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  async a => {
    const p = a.here === undefined ? home() : jobs.projects.add(jobs.from.folder);
    if (!p)
      throw new Error(`This folder is no project in RemAI yet. ${NOWHERE ? 'Name one with project.' : 'With here: true it becomes one.'}`);
    if (a.here !== undefined && (NOWHERE || !jobs.from.session))
      throw new Error(
        'A chat without a folder cannot be woken by RemAI. The user can link a session of Claude Code in the folder of the project instead.'
      );
    if (a.here !== undefined) jobs.projects.setTalk(p.id, a.here ? SESSION : '');
    const now = jobs.projects.list().find(x => x.id === p.id),
      hears = jobs.projects.hears(p.folder);
    return [
      `This is the project ${now.name} in RemAI, in ${now.folder}.`,
      now.talk
        ? now.talk === SESSION
          ? 'What the user writes to Claude there comes to this conversation.'
          : 'What the user writes to Claude there goes to another conversation, which the user or Claude chose.'
        : 'What the user writes to Claude there goes to whichever conversation is open.',
      hears
        ? ''
        : 'Claude does not hear the user in this folder yet. Only the user can switch that on: in RemAI, on the page of the project, with the button Connect Claude or Update the connection.'
    ]
      .filter(Boolean)
      .join(' ');
  }
);

// The ready-made jobs as commands the user can type in Claude Code.
for (const [name, r] of Object.entries(READY))
  server.registerPrompt(
    name,
    {
      title: r.title,
      description: `${r.title} by the local model, ${r.about}`,
      argsSchema: object({ about: { type: 'string', description: 'What it is about: a git change, files, or anything special' } })
    },
    a => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Let the local model do this with the RemAI tool ready_job, what: ${name}.${a?.about?.trim() ? ` The user says: ${a.about.trim()}` : ''} Work out git, files and the other fields from that and from what we are working on. Then check the result, show it to me, and tell follow_job how it went. Commit nothing unless I ask.`
          }
        }
      ]
    })
  );

server.connect(new StdioServerTransport());
setTimeout(() => jobs.reviveAll().catch(() => {}), 3000).unref();
for (const e of ['end', 'close'])
  process.stdin.on(e, async () => {
    if (closing) return;
    closing = true;
    await Promise.all([...mine].map(id => jobs.stop(id).catch(() => {})));
    process.exit(0);
  });
