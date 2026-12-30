// Runs one connector made in RemAI. Started by RemAI with the description in a
// file; the key comes through the environment and never stands in that file.
const fs = require('fs');
const { McpServer, fromJsonSchema } = require('@modelcontextprotocol/server');
const { StdioServerTransport } = require('@modelcontextprotocol/server/stdio');
const { check, call } = require('../lib/made');

const made = check(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
const server = new McpServer({ name: made.name, version: '1.0.0' });
for (const t of made.tools) {
  const inputSchema = fromJsonSchema({
    type: 'object',
    additionalProperties: false,
    required: t.inputs.filter(i => i.required).map(i => i.name),
    properties: Object.fromEntries(t.inputs.map(i => [i.name, { type: i.type, description: i.about }]))
  });
  server.registerTool(
    t.name,
    {
      description: t.about || t.name,
      inputSchema,
      annotations: { readOnlyHint: t.method === 'GET', destructiveHint: t.method !== 'GET', openWorldHint: true }
    },
    async args => {
      try {
        return { content: [{ type: 'text', text: await call(made, t, args, process.env.CONNECTOR_KEY) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: e.message }], isError: true };
      }
    }
  );
}
server.connect(new StdioServerTransport());
process.stdin.on('close', () => process.exit(0));
