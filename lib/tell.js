// Says in a Windows message what happened while the user looked elsewhere: a
// job needs an answer, did not work, or something long is done.
const LONG = 120000,
  CHAT = 20000;
const cut = (t, n = 180) => {
  t = String(t || '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
};

class Tell {
  // looking(): whether the window is in front. show({ title, body, id }) shows it. wants(): { asks, failed, done }, all on unless false.
  constructor({ looking, show, wants }) {
    Object.assign(this, { looking, show, wants, seen: new Map(), ended: [] });
  }
  say(kind, title, body, id) {
    if (this.wants()?.[kind] !== false && !this.looking()) this.show({ title, body: cut(body), id });
  }
  asks(c) {
    const j = c.job;
    return j?.doing && j.question && !j.question.answer ? j.question.text : '';
  }
  // What is there when the app starts is not news.
  start(list) {
    for (const c of list) if (c.job) this.seen.set(c.id, { state: c.job.state, asks: this.asks(c) });
  }
  // A job changed. more: whether other jobs run or wait.
  job(c, more) {
    if (!c.job) return;
    const was = this.seen.get(c.id) || {},
      now = { state: c.job.state, asks: this.asks(c) };
    this.seen.set(c.id, now);
    const open = s => !s || s === 'waiting' || s === 'running';
    if (now.asks && now.asks !== was.asks)
      this.say('asks', c.job.question.user ? 'A job waits for your yes' : 'A job has a question', `${c.title}: ${now.asks}`, c.id);
    if (open(was.state) && !open(now.state)) {
      if (now.state === 'failed') this.say('failed', 'A job did not work', `${c.title}${c.job.note ? `: ${c.job.note}` : ''}`, c.id);
      else if (now.state === 'done')
        this.ended.push({
          id: c.id,
          title: c.title,
          long: c.updatedAt - c.job.startedAt > LONG || (c.job.endedAt || 0) - c.job.startedAt > LONG
        });
    }
    if (more || open(now.state) || !this.ended.length) return;
    const all = this.ended.splice(0);
    if (!all.some(e => e.long)) return; // together, when nothing is left to do
    if (all.length === 1) this.say('done', 'A job is done', all[0].title, all[0].id);
    else this.say('done', `${all.length} jobs are done`, all.map(e => e.title).join(', '), all.at(-1).id);
  }
  // A reply in a chat of the user.
  reply(c, reply) {
    if (reply.stopped || Date.now() - reply.at < CHAT) return;
    if (reply.error) this.say('failed', 'A reply did not work', `${c.title}: ${reply.error}`, c.id);
    else this.say('done', 'The answer is there', c.title, c.id);
  }
  step(c, part) {
    if (part.status === 'asking') this.say('asks', 'The model waits for your yes', `${c.title}: ${part.tool}`, c.id);
  }
}
module.exports = { Tell };
