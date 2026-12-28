// Gives a job from the app, as a program of its own, because the app itself
// runs no jobs. It ends when the job has begun, and prints { id } or { error }.
// Usage: node bridge/ask.js '{"retry":"<job id>"}'
const path = require('path');
const { Jobs } = require('./jobs');

(async () => {
  const o = JSON.parse(process.argv[2]), jobs = new Jobs(process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI'));
  return { id: await jobs.retry(o.retry) };
})().catch(e => ({ error: e.message })).then(r => process.stdout.write(JSON.stringify(r) + '\n', () => process.exit(0)));
