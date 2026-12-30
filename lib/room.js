// Leaves room on the PC for a game, unless the user switched on Full speed. It holds for the whole app: chats, jobs
// from Claude and work at set times. While another program really uses the graphics card, models keep off it, a few
// threads do the work with the lowest priority, and a model that would need the last of the memory is not loaded.
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

const MB = 1048576, KEEP = 3000; // MiB of memory that stay free for everything else
const HOLDS = 3500, WORKS = 30; // MiB of the card that others hold and percent of its work, both together, that say a game runs
const AGAIN = 1200, CALM = 3; // ms after which a busy card is read once more, and quiet looks in a row before the card is used again
const THREADS = Math.max(2, Math.floor(os.cpus().length / 5)); // three of the eight cores of a usual processor
const SLOW = 30 * 60000; // reading a long text can take this long without a word
const FULL = /not enough memory free/;
const gb = mb => Math.max(0, Math.round(mb / 1024));

const numbers = t => { const [load, used, all] = String(t || '').split('\n')[0].split(',').map(Number); return all > 0 ? { load, used, all } : null; };
// The card now, or null without one of NVIDIA. REMAI_GAME is a file that plays it in tests.
const card = () => (process.env.REMAI_GAME ? Promise.resolve(numbers(fs.readFileSync(process.env.REMAI_GAME, 'utf8'))) : process.env.REMAI_CARD || process.env.REMAI_OLLAMA ? Promise.resolve(null)
  : new Promise(ok => execFile('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (e, out) => ok(e ? null : numbers(out)))));
// The programs in which Ollama runs its models step back behind everything else. They end with the model.
const step = () => new Promise(ok => execFile('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='llama-server.exe' or Name='ollama.exe'" | Where-Object { $_.Name -eq 'llama-server.exe' -or $_.CommandLine -match ' runner ' } | ForEach-Object { try { (Get-Process -Id $_.ProcessId).PriorityClass = 'Idle'; $_.ProcessId } catch {} }`], { windowsHide: true, timeout: 20000 }, (_e, out) => ok(String(out || '').split(/\s+/).filter(Boolean).map(Number))));
const lives = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

// What the biggest programs hold of the memory, in GB: [name, GB].
const holders = () => new Promise(ok => execFile('powershell', ['-NoProfile', '-Command', 'Get-Process | Group-Object ProcessName | ForEach-Object { "$($_.Name)|$(($_.Group | Measure-Object WorkingSet64 -Sum).Sum)" }'], { windowsHide: true, timeout: 10000 }, (_e, out) => ok(String(out || '').split(/\r?\n/).map(l => l.split('|')).map(([n, b]) => [n, Math.round(b / MB / 1024)]).filter(([, g]) => g >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3))));

class Room {
  // full(): whether Full speed is on. others(card): MiB of the card that other programs hold.
  constructor({ full, others, read = card, free = () => +process.env.REMAI_FREE || os.freemem() / MB, still = !!process.env.REMAI_OLLAMA, who = still ? async () => [] : holders }) { Object.assign(this, { full, others, read, free, still, who, low: false, quietLooks: 0, calmed: [] }); }
  // Looks whether a game runs now, before each answer. low: whether RemAI keeps off the card.
  async look() {
    if (this.full()) return this.low = false;
    const plays = async () => { const c = await this.read().catch(() => null); return !!c && c.load >= WORKS && await this.others(c) > HOLDS; };
    let now = await plays(); if (now && !this.low) { await new Promise(ok => setTimeout(ok, this.still ? 0 : AGAIN)); now = await plays(); } // the answer before may still count
    this.quietLooks = now ? 0 : this.quietLooks + 1;
    return this.low = now || this.low && this.quietLooks < CALM; // a game shows a menu now and then
  }
  options() { return { num_gpu: 0, num_thread: THREADS }; }
  need(bytes, context) { return bytes / MB * 1.05 + context * 0.06 + 500; }
  fits(bytes, context) { return !this.low || this.need(bytes, context) <= this.free() - KEEP; }
  // Says no before the model is loaded.
  check(model, bytes, context) {
    if (!this.fits(bytes, context)) throw new Error(`There is not enough memory free for ${model} next to your game: it needs about ${gb(this.need(bytes, context) + KEEP)} GB, and ${gb(this.free())} GB are free.`);
  }
  // Who holds the memory, and which of the models in the list would fit now: said after check() said no.
  async why(list, context) {
    const who = await this.who().catch(() => []), fit = [...list].sort((a, b) => b.size - a.size).find(m => this.fits(m.size, context)), said = who.map(([n, g]) => `${n} uses ${g} GB`);
    return `${said.length ? ` ${said.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : ''} ${fit ? `${fit.name} fits now.` : 'None of your models fits now, so close a program first.'}`;
  }
  async quiet() { if (this.still || this.calmed.some(lives)) return; await new Promise(ok => setTimeout(ok, 3000)); this.calmed = await step(); }
  patience(usual) { return usual && this.low ? Math.max(usual, SLOW) : usual; }
}
module.exports = { Room, FULL, THREADS };
