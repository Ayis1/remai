// By hand, against a real Unreal editor that was started with Epic's connector
// (-ModelContextProtocolStartServer -ModelContextProtocolPort=8791).
// Usage: node tests/real-unreal.js <folder with a .uproject>
const path = require('path');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
(async () => {
  const c = new Client({ name: 'check', version: '1' });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(__dirname, '..', 'bridge', 'unreal.js')],
      env: { ...process.env, CLAUDE_PROJECT_DIR: process.argv[2] },
      stderr: 'inherit'
    })
  );
  const use = async (name, a = {}) => {
    const r = await c.callTool({ name, arguments: a }, { timeout: 120000 });
    const t = r.content[0].text;
    console.log(`\n== ${name} ${JSON.stringify(a)}${r.isError ? ' ERROR' : ''} (${t.length})\n${t.slice(0, +process.argv[3] || 900)}`);
    return t;
  };
  await use('editor_status');
  for (const l of process.argv.slice(4)) {
    const [n, a] = l.split('|');
    await use(n, a ? JSON.parse(a) : {});
  }
  await c.close();
  process.exit(0);
})();
