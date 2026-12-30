// Gives a job from the app, as a program of its own, because the app itself
// runs no jobs. It ends when the job has begun, and prints { id } or { error }.
// Usage: node bridge/ask.js '{"retry":"<job id>"}', or at: work for a set time, or give: work the user starts, or revive: jobs that were cut off
const path = require('path');
const { Jobs } = require('./jobs');
const { Times } = require('../lib/times');

(async () => {
  const o = JSON.parse(process.argv[2]),
    root = process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'),
    jobs = new Jobs(root);
  if (o.at) return { id: await new Times(root).run(o.at, jobs.projects.list(), folder => new Jobs(root, { folder })) };
  if (o.give) return { id: await new Jobs(root, { folder: o.give.folder }).submit({ ...o.give.wish, mine: true }) }; // started by the user in RemAI
  if (o.revive) {
    await jobs.reviveAll();
    return { id: null };
  }
  return { id: await jobs.retry(o.retry) };
})()
  .catch(e => ({ error: e.message }))
  .then(r => process.stdout.write(JSON.stringify(r) + '\n', () => process.exit(0)));
