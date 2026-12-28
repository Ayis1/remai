// What a job really saved Claude, in tokens. An estimate, and an honest one: what
// Claude would have read and written itself, less what it wrote to ask for the
// job, less what it read of the answer, less what it had to do again.
// Returns null when that was not counted, as for jobs from before this was.
const PER = 3.5; // characters in a token, about
function tokensSaved(job) {
  if (!job?.claude) return null;
  const how = job.verdict?.how, blocks = job.undone ? [] : (job.changes || []).flatMap(f => f.blocks || []);
  const written = how === 'used' || !how ? blocks.reduce((n, b) => n + (b.old || '').length + (b.now || '').length, 0) : 0;
  return Math.round(((how === 'thrown_away' ? 0 : job.given || 0) + written - job.claude.sent - job.claude.got) / PER);
}
if (typeof module !== 'undefined') module.exports = { tokensSaved, PER };
