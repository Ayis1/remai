// Gives the graphics card back. A model that nobody uses holds its memory, and
// that hurts when a game or Unreal wants the card. Only models RemAI loaded are
// let go, and never while a chat or a job is working.
const fs = require('fs');

const EVERY = 15000,
  BUSY = 40,
  FULL = 0.85; // percent of work, and part of the memory, that say somebody else needs it
const TIMES = 2; // one reading can be a window that moves

// { load, used } of the card now, or null without a graphics card. REMAI_CARD is a file that plays the card in tests.
const card = () =>
  process.env.REMAI_CARD
    ? Promise.resolve(JSON.parse(fs.readFileSync(process.env.REMAI_CARD, 'utf8')))
    : require('./card')
        .card()
        .then(r => r && { load: r.load, used: r.used / r.all });
const busy = r => !!r && (r.load >= BUSY || r.used >= FULL); // no place for a model beside it
const wanted = r => !!r && r.load >= BUSY && r.used >= FULL;

class Idle {
  // working(): whether a chat or job uses the card. mine(): the names of models RemAI loaded.
  constructor({ ollama, working, mine, freed = () => {}, read = card }) {
    Object.assign(this, { ollama, working, mine, freed, read, seen: 0 });
  }
  watch() {
    this.timer = setInterval(() => this.look().catch(() => {}), EVERY);
    this.timer.unref?.();
  }
  stop() {
    clearInterval(this.timer);
  }
  async look() {
    if (await this.working()) {
      this.seen = 0;
      return;
    }
    const names = (await this.ollama.running(true)).map(m => m.name).filter(n => this.mine().includes(n));
    if (!names.length) {
      this.seen = 0;
      return;
    }
    this.seen = wanted(await this.read()) ? this.seen + 1 : 0;
    if (this.seen < TIMES || (await this.working())) return;
    this.seen = 0;
    await this.ollama.unload(names);
    this.freed(names);
  }
}
module.exports = { Idle, card, wanted, busy };
