// A stand-in for Claude Code: does what claude-script.json says, one entry for each start.
// { use: [[tool, args], ...], say, five, week, over, fail, wait }. It notes what it was started with.
const fs = require('fs'),
  path = require('path');
const dir = process.env.REMAI_CLAUDE_HOME,
  a = process.argv.slice(2),
  after = n => a[a.indexOf(n) + 1],
  out = o => process.stdout.write(JSON.stringify(o) + '\n');
if (a[0] === 'auth') {
  const f = path.join(dir, 'auth.json');
  if (a[1] === 'login') {
    fs.rmSync(f, { force: true });
    process.exit();
  }
  process.stdout.write(fs.existsSync(f) ? fs.readFileSync(f) : '{"loggedIn":true,"authMethod":"claude.ai"}');
  process.exit();
}
// The question how much is used, which has no tools: limits.json says what comes back.
if (!a.includes('--mcp-config') && a[0] === '-p') {
  let l;
  try {
    l = JSON.parse(fs.readFileSync(path.join(dir, 'limits.json'), 'utf8'));
  } catch {
    l = null;
  }
  if (l)
    out({
      type: 'rate_limit_event',
      rate_limit_info: {
        status: 'allowed',
        unifiedWindows: {
          five_hour: { utilization: l[0], resetsAt: Math.floor(Date.now() / 1000) + 3600 },
          seven_day: { utilization: l[1], resetsAt: Math.floor(Date.now() / 1000) + 86400 }
        }
      }
    });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'ok' });
  process.exit();
}
if (a[0] === '--desktop') {
  fs.writeFileSync(path.join(dir, 'desktop.json'), JSON.stringify({ args: a, folder: process.cwd() }));
  process.exit();
}
(async () => {
  let task = '';
  for await (const d of process.stdin) task += d;
  const file = path.join(dir, 'claude-script.json'),
    all = JSON.parse(fs.readFileSync(file, 'utf8')),
    now = all.shift() || { say: 'nothing' };
  fs.writeFileSync(file, JSON.stringify(all));
  const { url, headers } = JSON.parse(fs.readFileSync(after('--mcp-config'), 'utf8')).mcpServers.remai,
    seen = {
      task,
      args: a,
      system: fs.readFileSync(after('--system-prompt-file'), 'utf8'),
      env: Object.keys(process.env),
      results: [],
      folder: process.cwd()
    };
  if (now.gone && a.includes('--resume')) {
    fs.writeFileSync(file, JSON.stringify([{ say: now.say }, ...all]));
    process.stderr.write('No conversation found with session ID: x');
    process.exit(1);
  }
  const ask = async (method, params, h = headers) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...h },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
    });
    return r.ok ? JSON.parse(/^data: (.*)$/m.exec(await r.text())[1]).result : r.status;
  };
  const limits = (five, week) =>
    out({
      type: 'rate_limit_event',
      rate_limit_info: {
        status: 'allowed',
        rateLimitType: 'five_hour',
        isUsingOverage: !!now.over,
        unifiedWindows: {
          five_hour: { utilization: five, resetsAt: Math.floor(Date.now() / 1000) + 3600 },
          seven_day: { utilization: week, resetsAt: Math.floor(Date.now() / 1000) + 86400 }
        }
      }
    });
  const keep = () => fs.appendFileSync(path.join(dir, 'claude-seen.jsonl'), JSON.stringify(seen) + '\n');
  seen.stranger = await ask('tools/list', {}, { authorization: 'Bearer x' });
  await ask('initialize', { protocolVersion: '2025-06-18' });
  seen.tools = (await ask('tools/list', {})).tools.map(t => t.name);
  if (now.fail) {
    keep();
    process.stderr.write(now.fail);
    process.exit(1);
  }
  if (now.five != null && !now.late) {
    if (now.wait) keep();
    limits(now.five, now.week || 0.1);
    await new Promise(r => setTimeout(r, 150));
  }
  // Claude thinks, and its thoughts come without words.
  const mute = async () => {
    if (now.mute)
      for (let i = 0; i < 3; i++) {
        out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '' } } });
        await new Promise(r => setTimeout(r, 60));
      }
  };
  for (const [name, args] of now.use || []) {
    await mute();
    const r = await ask('tools/call', { name, arguments: args });
    seen.results.push([r.content[0].text, !!r.isError]);
  }
  await mute();
  if (now.late) {
    limits(now.five, now.week || 0.1);
    keep();
    await new Promise(r => setTimeout(r, 20000));
  }
  if (now.wait) await new Promise(r => setTimeout(r, now.wait));
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: now.say } } });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: now.say }] } });
  if (!now.wait) keep();
  out({ type: 'result', subtype: 'success', is_error: false, result: now.say });
})();
