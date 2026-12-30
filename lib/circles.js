// Notices a model that does the same thing again and again. It gets one hint,
// and when that does not help, its tools are taken away and it answers with what
// it has. Work that gets somewhere is never stopped here, however long it takes.
const crypto = require('crypto');
const print = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

class Circles {
  // state: a function that says how the files are now. The same call after a change is not the same call.
  constructor(state = () => '') {
    Object.assign(this, { state, seen: new Map(), errors: 0, hinted: false });
  }
  // Returns '' to go on, or { hint } or { end } with what to tell the model.
  see(name, args, result, failed) {
    const key = print([name, args, this.state()]),
      was = this.seen.get(key),
      same = was?.result === print(result) ? was.n + 1 : 1;
    this.seen.set(key, { result: print(result), n: same });
    this.errors = failed ? this.errors + 1 : 0;
    const why =
      same >= 3
        ? `You used ${name} ${same} times in exactly this way, and it gave the same each time.`
        : this.errors >= 4
          ? `The last ${this.errors} uses of tools did not work.`
          : '';
    if (!why) return '';
    if (this.hinted && (same >= 4 || this.errors >= 7))
      return {
        end: `${why} You are going in circles, so there are no more tools. Say what you found out or did, and what is still missing.`
      };
    this.hinted = true;
    return { hint: `[${why} Do not do it again. Think about what you know now, and take another way or finish.]` };
  }
}
module.exports = { Circles, print };
