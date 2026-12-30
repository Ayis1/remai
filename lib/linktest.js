// @ts-check
// "Test the link": whether Claude and RemAI can reach each other in one project, found out without asking Claude
// anything, so it costs no tokens. It reads the files both sides use, and starts the connector the way Claude would.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const files = require('./claudefiles');
const { bridge } = require('./projects');
const { version, head, here } = require('./version');

const plain = f => path.resolve(f).replaceAll('\\', '/').toLowerCase();
/** Starts the connector, greets it and asks for its tools, as Claude Code does. */
function startConnector(server, folder, env = process.env, patience = 15000) {
  return new Promise(done => {
    const p = spawn('node', [server], { cwd: folder, windowsHide: true, env: { ...env, ELECTRON_RUN_AS_NODE: undefined } });
    let out = '',
      said = '',
      over = false;
    const end = r => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      p.kill();
      done(r);
    };
    const timer = setTimeout(
      () => end({ ok: false, why: `It did not answer within ${patience / 1000} seconds. ${said.trim().split('\n').at(-1) || ''}`.trim() }),
      patience
    );
    const send = o => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
    p.on('error', e => end({ ok: false, why: `It did not start: ${e.message}. Node.js has to be installed for Claude to start it.` }));
    p.on('close', code =>
      end({ ok: false, why: `It ended at once${code ? ` with code ${code}` : ''}. ${said.trim().split('\n').at(-1) || ''}`.trim() })
    );
    p.stderr.on('data', d => {
      said += d;
    });
    p.stdout.on('data', d => {
      out += d;
      let at;
      while ((at = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, at);
        out = out.slice(at + 1);
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (m.id === 1) {
          send({ method: 'notifications/initialized' });
          send({ id: 2, method: 'tools/list' });
        }
        if (m.id === 2) {
          const n = m.result?.tools?.length || 0;
          end({ ok: n > 0, why: n ? `It started and offers ${n} tools.` : 'It started, but offers no tools.' });
        }
      }
    });
    send({
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'remai-link-test', version: '1' } }
    });
  });
}
/**
 * @param {InstanceType<typeof import('./projects').Projects>} projects
 * @param {import('./types').Project} p
 * @returns {Promise<import('./types').Found[]>}
 */
async function test(projects, p, env = process.env) {
  const out = files.check(p.folder),
    say = (name, ok, why) => out.push({ name, ok, why });
  const setup = projects.claudeSetup(),
    own = Object.entries(setup.projects || {}).find(([f, s]) => s.mcpServers?.remai && plain(f) === plain(p.folder))?.[1].mcpServers.remai,
    remai = own || setup.mcpServers?.remai,
    server = remai?.args?.find(a => /server\.js$/.test(a));
  say(
    'Claude knows RemAI in this folder',
    !!remai,
    remai ? (own ? 'Set up for this folder.' : 'Set up for every folder.') : 'It is not set up. Press Connect Claude.'
  );
  if (remai) {
    const there = !!server && fs.existsSync(server),
      same = there && plain(server) === plain(bridge());
    say(
      'It points at this RemAI',
      there ? (same ? true : null) : false,
      !there
        ? `It starts ${server || 'a program'} that is not there any more. Press Update the connection.`
        : same
          ? server
          : `It starts ${server}, and this RemAI would use ${bridge()}. Both work when they are the same version.`
    );
    if (there) {
      const r = await startConnector(server, p.folder, env);
      say('The connector starts', r.ok, r.why);
    }
  }
  const hears = projects.hears(p.folder);
  say(
    'Claude is told what you write here',
    hears,
    hears
      ? 'The hooks stand in .claude/settings.local.json of this folder.'
      : 'The hooks are not set. Press Connect Claude, or Update the connection.'
  );
  const app = version(),
    folder = head(path.dirname(path.dirname(bridge())));
  say(
    'The app and the connector are the same version',
    !folder || app === 'unknown' ? null : folder === app,
    !folder || app === 'unknown'
      ? 'The version of one of them is not known.'
      : folder === app
        ? app
        : `The app is ${app}, and Claude's connector runs ${folder} from ${path.dirname(path.dirname(bridge()))}. Run npm run update there.`
  );
  return out;
}
module.exports = { test, startConnector, here };
