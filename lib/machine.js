// Live readings of this PC. Samples only while someone is looking.
const { spawn } = require('child_process');
const os = require('os');
const { windows, card } = require('./card');

const FIELDS = ['gpuLoad', 'vramUsed', 'vramTotal', 'gpuTemp', 'gpuPower', 'gpuPowerMax', 'gpuClock'];
const QUERY = 'utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,power.limit,clocks.sm';

class Machine {
  constructor(emit) {
    this.emit = emit;
    this.gpu = {};
  }

  watch(on) {
    if (!on) return this.stop();
    if (this.timer) return;
    this.cpu = os.cpus();
    this.timer = setInterval(() => this.sample(), 1000);
    this.sample();
    const child = (this.child = spawn('nvidia-smi', [`--query-gpu=${QUERY}`, '--format=csv,noheader,nounits', '-lms', '1000'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    }));
    // No NVIDIA card: Windows itself is asked, which knows the memory and the load of any card but not its heat.
    child.on('error', () => {
      const ask = () =>
        windows().then(r => {
          if (!r) return clearInterval(this.slow); // no card at all
          if (this.timer) this.gpu = { gpuLoad: r.load, vramUsed: r.used, vramTotal: r.all };
        });
      this.slow = setInterval(ask, 3000);
      ask();
    });
    let rest = '';
    child.stdout.on('data', d => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      const line = lines.at(-1);
      if (!line) return;
      const n = line.split(',').map(v => {
        const x = parseFloat(v);
        return Number.isFinite(x) ? x : null;
      });
      this.gpu = Object.fromEntries(FIELDS.map((f, i) => [f, n[i]]));
    });
  }

  sample() {
    const before = this.cpu;
    this.cpu = os.cpus();
    let busy = 0,
      all = 0;
    this.cpu.forEach((c, i) => {
      for (const k in c.times) {
        const d = c.times[k] - before[i].times[k];
        all += d;
        if (k !== 'idle') busy += d;
      }
    });
    this.emit({
      type: 'machine',
      ...this.gpu,
      cpuLoad: all ? (busy / all) * 100 : null,
      ramUsed: os.totalmem() - os.freemem(),
      ramTotal: os.totalmem()
    });
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.slow);
    this.timer = null;
    this.child?.kill();
    this.child = null;
    this.gpu = {};
  }
}

// Sizes that do not change, to tell which models fit.
const pc = () => (process.env.REMAI_VRAM ? Promise.resolve({ vram: +process.env.REMAI_VRAM, ram: os.totalmem() }) : measured()); // tests say which card there is
const measured = () => card().then(r => ({ vram: r ? r.all * 1024 ** 2 : 0, ram: os.totalmem() }));

module.exports = { Machine, pc };
