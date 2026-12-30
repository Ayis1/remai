// The same correction again and again is worth a rule. Claude says why it had to
// correct or throw away a job, and reasons that are alike are put together here.
const { alike } = require('./proof');

const TIMES = 3,
  DAYS = 60;
// chats: with their job. Returns [{ ids, whys }], the most frequent first. settled: ids that were dealt with.
function lessons(chats, project, settled = []) {
  const done = new Set(settled),
    all = chats
      .filter(
        c =>
          c.job?.verdict?.why &&
          c.job.verdict.how !== 'used' &&
          c.project === project &&
          !done.has(c.id) &&
          Date.now() - c.job.verdict.at < DAYS * 864e5
      )
      .sort((a, b) => b.job.verdict.at - a.job.verdict.at);
  const groups = [];
  for (const c of all) {
    // one that is like two groups makes them one, so the order says nothing
    const why = c.job.verdict.why,
      mine = groups.filter(g => g.whys.some(w => alike(w, why))),
      rest = groups.filter(g => !mine.includes(g));
    groups.splice(0, Infinity, ...rest, { ids: [...mine.flatMap(g => g.ids), c.id], whys: [...mine.flatMap(g => g.whys), why] });
  }
  return groups.filter(g => g.ids.length >= TIMES).sort((a, b) => b.ids.length - a.ids.length);
}
module.exports = { lessons, TIMES };
