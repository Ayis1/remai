// The Unreal connector. It runs a project's build, tests and playtests, opens
// the editor, and passes calls on to the connector Epic ships with the editor
// (the "Unreal MCP" plugin, on in 5.9), which can do most of what a person can there.
// Usage: node bridge/unreal.js <RemAI's data folder>, or in a folder with a .uproject.
const { McpServer, fromJsonSchema } = require('@modelcontextprotocol/server');
const { StdioServerTransport } = require('@modelcontextprotocol/server/stdio');
const { Client, StreamableHTTPClientTransport } = require('@modelcontextprotocol/client');
const unreal = require('../lib/unreal');
const { Projects } = require('../lib/projects');

const server = new McpServer({ name: 'unreal', version: '1.0.0' });
const folders = () =>
  process.argv[2] ? new Projects(process.argv[2]).list().map(p => p.folder) : [process.env.CLAUDE_PROJECT_DIR || process.cwd()];
function project(name) {
  const all = folders().map(unreal.find).filter(Boolean),
    p = name ? all.find(p => p.name.toLowerCase() === String(name).toLowerCase()) : all.length === 1 && all[0];
  if (!p)
    throw new Error(
      all.length
        ? `Say which project: ${all.map(p => p.name).join(', ')}`
        : 'None of the projects here is an Unreal project. Add its folder as a project first.'
    );
  return p;
}
const PROJECT = { project: { type: 'string', description: 'Only needed when there is more than one Unreal project' } };
function tool(name, title, description, properties, required, hints, work) {
  server.registerTool(
    name,
    {
      title,
      description,
      inputSchema: fromJsonSchema({ type: 'object', properties: { ...properties, ...PROJECT }, required }),
      annotations: { openWorldHint: false, readOnlyHint: false, destructiveHint: false, ...hints }
    },
    async (a, ctx) => {
      const req = ctx?.mcpReq,
        token = req?._meta?.progressToken,
        signal = req?.signal;
      let n = 0,
        last = 'Working'; // regular signs of life, so a long build is not taken for a hung one
      const tick = setInterval(() => {
        if (token != null)
          req.notify({ method: 'notifications/progress', params: { progressToken: token, progress: ++n, message: last } }).catch(() => {});
      }, 5000);
      try {
        return {
          content: [
            {
              type: 'text',
              text: String(
                await work(a || {}, project(a?.project), {
                  signal,
                  line: l => {
                    if (l.trim()) last = l.trim().slice(0, 160);
                  }
                })
              )
            }
          ]
        };
      } catch (e) {
        return { content: [{ type: 'text', text: e.message }], isError: true };
      } finally {
        clearInterval(tick);
      }
    }
  );
}

/* ---------- The editor ---------- */
let line = null;
const NOT_OPEN = 'The editor is not open with its connector. Call open_editor first, and wait until editor_status says it is ready.';
async function editor(name, args, signal) {
  if (!(await unreal.answers(unreal.PORT))) {
    line = null;
    throw new Error(NOT_OPEN);
  }
  if (!line) {
    const c = new Client({ name: 'RemAI', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    c.onclose = () => {
      if (line === c) line = null;
    };
    await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${unreal.PORT}/mcp`)), { timeout: 30000 });
    line = c;
  }
  let r;
  try {
    r = await line.callTool({ name, arguments: args }, { signal, timeout: 110000 });
  } catch (e) {
    line.close().catch(() => {});
    line = null;
    throw e;
  }
  const text =
    (r.content || []).map(p => (p.type === 'text' ? p.text : p.type === 'resource' ? p.resource?.text || '' : `[${p.type}]`)).join('\n') ||
    JSON.stringify(r.structuredContent || {});
  if (r.isError) throw new Error(text.slice(0, 4000));
  return text;
}
// Epic's lists run to 50,000 characters, more than a local model can hold. One short line each.
const brief = (t, n) => {
  t = String(t || '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? t.slice(0, n).replace(/\s\S*$/, '') + ' …' : t;
};
function groups(text, search) {
  const low = String(search || '').toLowerCase(),
    all = text
      .split(/^- (?=[\w.]+:)/m)
      .map(t => t.trim())
      .filter(Boolean);
  const hit = low ? all.filter(t => t.toLowerCase().includes(low)) : all;
  return hit.length
    ? hit
        .map(t => '- ' + brief(t, low ? 300 : 80))
        .join('\n')
        .slice(0, 14000)
    : 'No group fits. Leave out search to see them all.';
}
function inside(text) {
  let d;
  try {
    d = JSON.parse(text);
  } catch {
    return text.slice(0, 14000);
  }
  const lines = Object.entries(d.toolsets || {}).flatMap(([name, t]) => [
    name,
    ...(Array.isArray(t.tools)
      ? t.tools
      : Object.entries(t.tools || {}).map(([n, v]) => ({ name: n, ...(typeof v === 'string' ? { description: v } : v) }))
    ).map(x => `- ${x.name}: ${brief(x.description, 160)}`)
  ]);
  return [...lines, ...Object.entries(d.errors || {}).map(([n, m]) => `${n}: ${m}`)].join('\n').slice(0, 14000) || text.slice(0, 14000);
}
async function status(p) {
  const up = await unreal.answers(unreal.PORT),
    all = await unreal.open(p),
    eds = all.filter(o => !o.game);
  return [
    up
      ? 'The editor is open and ready for editor_toolsets, editor_describe and editor_call.'
      : eds.length
        ? 'The editor is open, but its connector does not answer. If it was just started, wait a minute and ask again. Otherwise the user opened it: they can type ModelContextProtocol.StartServer ' +
          unreal.PORT +
          ' in its console.'
        : 'The editor is not open.',
    all.length > eds.length && 'A game or test of this project is running in its own window.',
    `Project: ${p.file}, Unreal ${p.version}`,
    unreal.scripts(p).length && `Playtests: ${unreal.scripts(p).join(', ')}`
  ]
    .filter(Boolean)
    .join('\n');
}
tool(
  'editor_status',
  'Look if the editor is open',
  'Whether the Unreal editor has the project open and can be used, and which playtests there are.',
  {},
  [],
  { readOnlyHint: true },
  (_a, p) => status(p)
);
tool(
  'open_editor',
  'Open the project in Unreal',
  'Opens the project in the Unreal editor, with the connector that lets you work in it. Build first after changing C++.',
  {},
  [],
  {},
  async (_a, p, { signal }) => {
    if (await unreal.answers(unreal.PORT)) return status(p);
    if ((await unreal.open(p)).some(o => !o.game)) return status(p);
    await unreal.openEditor(p);
    for (let i = 0; i < 45 && !signal?.aborted; i++) {
      await new Promise(r => setTimeout(r, 2000));
      if (await unreal.answers(unreal.PORT)) return status(p);
    }
    return 'The editor is still starting. Ask editor_status again in a minute.';
  }
);
tool(
  'editor_toolsets',
  'List what the editor can do',
  'The groups of tools inside the open editor: actors, levels, assets, blueprints, materials, screenshots and more.',
  { search: { type: 'string', description: 'Only groups with this word' } },
  [],
  { readOnlyHint: true },
  async (a, _p, { signal }) => groups(await editor('list_toolsets', {}, signal), a.search)
);
tool(
  'editor_describe',
  'Look up editor tools',
  'The tools in a group, or the exact inputs of a tool. Always look before editor_call.',
  {
    toolset: { type: 'string', description: 'A name from editor_toolsets' },
    tool: { type: 'string', description: 'The full name of one tool, to see its inputs' }
  },
  [],
  { readOnlyHint: true },
  async (a, _p, { signal }) => {
    if (a.tool) return editor('describe_tools', { tool_names: [a.tool] }, signal);
    if (a.toolset) return inside(await editor('describe_toolsets', { toolset_names: [a.toolset] }, signal));
    throw new Error('Give a toolset or a tool.');
  }
);
tool(
  'editor_call',
  'Do something in the editor',
  'Uses one tool inside the open editor.',
  { toolset: { type: 'string' }, tool: { type: 'string' }, arguments: { type: 'object', description: 'As editor_describe showed' } },
  ['tool'],
  { destructiveHint: true },
  (a, _p, { signal }) => {
    const group = a.toolset || (String(a.tool).includes('.') ? a.tool.slice(0, a.tool.lastIndexOf('.')) : ''); // Epic's connector finds nothing without the group
    return editor('call_tool', { ...(group ? { toolset_name: group } : {}), tool_name: a.tool, arguments: a.arguments || {} }, signal).then(
      t =>
        t.length > 12000 ? `${t.slice(0, 12000)}\n[Cut off: ${t.length} characters in all. Ask for less, for example with a filter.]` : t
    );
  }
);

/* ---------- Code ---------- */
tool(
  'build',
  'Build the game',
  'Compiles the C++ of the project. Gives back the errors. The editor and the game must be closed.',
  {},
  [],
  {},
  async (_a, p, how) => (await unreal.build(p, how)).text
);
tool(
  'run_tests',
  'Run the tests',
  'Runs the automated tests without opening a window. Build first.',
  { filter: { type: 'string', description: 'Such as MMO.Rules. Leave out to run all of the project' } },
  [],
  {},
  async (a, p, how) => (await unreal.test(p, a.filter, how)).text
);
tool(
  'playtest',
  'Play a script in the game',
  "Plays one of the project's playtests in a game window and tells where the pictures are.",
  { name: { type: 'string', description: 'A name from editor_status' } },
  ['name'],
  {},
  async (a, p, how) => (await unreal.playtest(p, a.name, how)).text
);
tool('play', 'Start the game', 'Starts the game in a window, for the user to play. Build first.', {}, [], {}, async (_a, p) => {
  await unreal.play(p);
  return 'The game is starting.';
});
tool(
  'read_log',
  'Read the log',
  'The newest lines of the Unreal log.',
  { search: { type: 'string', description: 'Only lines with this, such as Error' } },
  [],
  { readOnlyHint: true },
  (a, p) => unreal.log(p, a.search)
);

server.connect(new StdioServerTransport());
process.stdin.on('close', () => process.exit(0));
