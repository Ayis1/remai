// Claude Code runs this by itself at the start of a session, with every message and
// at the end of a turn. It gives Claude what the user wrote in RemAI meanwhile.
// With "wait" it stays behind a finished turn, and wakes Claude when the user writes
// to it in RemAI. "Connect Claude" sets it up, see lib/projects.js.
const fs = require('fs');
const path = require('path');
const { Projects } = require('../lib/projects');
const feed = require('../lib/feed');
const { thread, belongs } = require('../lib/talks');

const root = process.env.REMAI_DATA || path.join(process.env.APPDATA || '', 'RemAI'),
  HOURS = 6 * 3600000;
let text = '';
process.stdin.setEncoding('utf8');
process.stdin
  .on('data', d => {
    text += d;
  })
  .on('end', () => {
    try {
      main(JSON.parse(text));
    } catch (e) {
      require('../lib/log').log('hook', e);
      process.exit(0);
    }
  }); // Claude never has to wait for a fault of RemAI
function main(now) {
  const session = String(now.session_id || ''),
    p = new Projects(root).at(now.cwd || process.cwd());
  if (!p || !session) process.exit(0);
  try {
    feed.meet(root, session);
  } catch {
    /* only for the screen */
  }
  // What the user started in RemAI, or what ran at a set time, is told once when it is finished: at the start the connector says it, see bridge/server.js.
  const done = () => {
    const list = feed.finished(root, p.folder);
    feed.tell(root, session, list);
    return list.length
      ? `Finished in RemAI meanwhile, started by the user or at a set time: ${list.map(j => `${j.title.slice(0, 60)}, job ${j.id.slice(0, 8)}${j.error ? ', which failed' : ''}`).join('; ')}. Read it with follow_job when it matters for what the user asks.`
      : '';
  };
  const lead = () => (now.transcript_path && belongs(now.transcript_path)) || thread(p.folder, session);
  const news = asked => {
    const of = lead(),
      list = feed.mail(root, feed.lately(root), p.id, session, new Projects(root).chosen(), !!of).filter(c => !asked || c.asked);
    feed.tell(root, session, list);
    return list.length ? feed.said(list, {}, of) : '';
  };
  if (process.argv[2] === 'wait') {
    if (/^sdk/.test(process.env.CLAUDE_CODE_ENTRYPOINT || '') && !process.env.REMAI_WAIT) process.exit(0);
    return wait(session, () => news(true));
  } // one question to claude -p is over when it is answered, so nothing stays behind
  if (now.hook_event_name === 'Stop') {
    const said = now.stop_hook_active ? '' : news(true);
    if (said) process.stdout.write(JSON.stringify({ decision: 'block', reason: said }));
    return;
  }
  const said = [news(false), now.hook_event_name === 'SessionStart' ? '' : done()].filter(Boolean).join('\n\n');
  if (said) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: now.hook_event_name, additionalContext: said } }));
}
// One for each session: a later one takes the place of the one before. It goes when Claude goes.
function wait(session, news) {
  const dir = path.join(root, 'waiting'),
    file = path.join(dir, session.replace(/[^\w-]/g, '') + '.txt'),
    me = `${process.pid} ${Date.now()}`,
    from = Date.now(),
    parent = process.ppid;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, me);
  fs.mkdirSync(path.join(root, 'conversations'), { recursive: true });
  const over = () => {
    try {
      if (fs.readFileSync(file, 'utf8') !== me) return true;
    } catch {
      return true;
    }
    try {
      process.kill(parent, 0);
    } catch {
      return true;
    }
    return Date.now() - from > HOURS;
  };
  const leave = code => {
    try {
      if (fs.readFileSync(file, 'utf8') === me) fs.rmSync(file, { force: true });
    } catch {
      /* another one is there */
    }
    process.exitCode = code;
    process.exit();
  };
  let soon;
  const look = () => {
    if (over()) return leave(0);
    const said = news();
    if (said) {
      fs.writeSync(2, said);
      leave(2);
    }
  };
  fs.watch(path.join(root, 'conversations'), () => {
    clearTimeout(soon);
    soon = setTimeout(look, 400);
  });
  setInterval(() => {
    if (over()) leave(0);
  }, 3000);
  look();
}
