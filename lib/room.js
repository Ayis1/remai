// How fast models may be, for the whole app: chats, jobs from Claude and work at set times. At Full they use the
// graphics card as well as they can. At Low and Minimal they keep off it. Then a second Ollama of RemAI's own, which sees no
// card, maps the file of the model instead of loading it: what fits into free memory stays there, and the rest is
// read from the disk while it works. So any model runs, only slowly, and nothing is ever too big.
// The steps between, as they are called in the settings. shared, Balanced: at most half of the card. quiet, Low: none
// of it, and the memory that is free. whisper, Minimal: next to no memory either, so nearly all comes from the disk.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

const HOST = '127.0.0.1:11435', URL = 'http://' + HOST; // the Ollama of the user is on 11434
const MODES = ['shared', 'quiet', 'whisper'], CAP = 6144, WORKS = 3300; // MiB of memory in whisper, and how much of that is not the model itself
const THREADS = Math.max(2, Math.floor(os.cpus().length / 5)); // three of the eight cores of a usual processor
const SLOW = 60 * 60000; // reading a long text from the disk can take this long without a word
const KEPT = path.join(os.tmpdir(), 'remai-slow-ollama.txt'); // its number, so that it can be ended by whoever comes last
// Without a card, and with the weights as they are in the file: a copy of them that is quicker to work on would have to fit into memory.
const ENV = { OLLAMA_HOST: HOST, OLLAMA_NOPRUNE: '1', OLLAMA_MAX_LOADED_MODELS: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_VULKAN: '0', CUDA_VISIBLE_DEVICES: '-1', LLAMA_ARG_DEVICE: 'none', LLAMA_ARG_REPACK: '0', LLAMA_ARG_CACHE_RAM: '256' };
// Its runner steps back behind everything else: processor, memory and disk. Ollama starts it above the others.
// known: runners from before, so that it waits for the one that is loading now. cap: MiB of memory it may hold at the most.
const CALM = (known, cap) => `Add-Type -Namespace R -Name K -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr h,int c,ref int v,int n); [DllImport("kernel32.dll")] public static extern bool SetProcessWorkingSetSizeEx(IntPtr h,IntPtr a,IntPtr b,int f); [DllImport("ntdll.dll")] public static extern int NtSetInformationProcess(IntPtr h,int c,ref int v,int n);'
$known = @(${known.join(',')})
for ($i = 0; $i -lt 60; $i++) { $all = @(Get-CimInstance Win32_Process -Filter "Name='llama-server.exe'" | Where-Object { $_.CommandLine -match '-ngl 0\\b' })
foreach ($r in $all) { try { $p = Get-Process -Id $r.ProcessId; $p.PriorityClass = 'Idle'; $m = 1; [void][R.K]::SetProcessInformation($p.Handle, 0, [ref]$m, 4); $d = 1; [void][R.K]::NtSetInformationProcess($p.Handle, 33, [ref]$d, 4);${cap ? ` [void][R.K]::SetProcessWorkingSetSizeEx($p.Handle, [IntPtr](50MB), [IntPtr](${cap}MB), 6);` : ''} $p.Id } catch {} }
if (@($all | Where-Object { $known -notcontains $_.ProcessId }).Count) { break }; Start-Sleep -Milliseconds 1000 }`;
const calm = (known, cap) => new Promise(ok => execFile('powershell', ['-NoProfile', '-Command', CALM(known, cap)], { windowsHide: true, timeout: 90000 }, (_e, out) => ok(String(out || '').split(/\s+/).filter(Boolean).map(Number))));
const lives = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const answers = () => fetch(URL + '/api/version', { signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false);

class Room {
  // settings(): fullSpeed and mode, as the user chose them. still: there is only one Ollama, as in tests, and it gets the options.
  constructor({ settings, still = !!process.env.REMAI_OLLAMA }) { Object.assign(this, { settings, still, calmed: [] }); }
  get now() { const { fullSpeed, mode } = this.settings() || {}; return fullSpeed !== false ? 'full' : MODES.includes(mode) ? mode : 'quiet'; }
  get half() { return this.now === 'shared'; }
  get low() { return !['full', 'shared'].includes(this.now); } // off the card
  options() { return { num_gpu: 0, num_thread: this.now === 'whisper' ? Math.max(1, THREADS - 1) : THREADS, use_mmap: true }; }
  // How many MiB of a model stay in memory, when so many are not on the card.
  memory(mb, free, mode) { return Math.max(0, Math.min(mb, mode === 'whisper' ? CAP - WORKS : free - 2048)); }
  // MiB that the runners hold now. They make room for the next model.
  holds() { return this.still ? 0 : new Promise(ok => execFile('tasklist', ['/fi', 'imagename eq llama-server.exe', '/fo', 'csv', '/nh'], { windowsHide: true, timeout: 5000 }, (_e, out) => ok(String(out || '').split('\n').reduce((n, l) => n + (+(l.split('","')[4] || '').replace(/\D/g, '') || 0) / 1024, 0)))); }
  // The address of the second Ollama, or null when it cannot run. The usual one then does it with the same options, as well as it can.
  async up(exe, model) {
    if (this.still) return null;
    if (!await answers()) {
      if (!fs.existsSync(exe)) return null;
      const child = spawn(exe, ['serve'], { detached: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, ...ENV } }); child.on('error', () => {}); child.unref();
      for (let i = 0; i < 30 && !await answers(); i++) await new Promise(ok => setTimeout(ok, 500));
      if (!await answers()) return null; try { fs.writeFileSync(KEPT, String(child.pid)); } catch { /* it stays until the PC restarts */ }
    }
    const { models = [] } = await (await fetch(URL + '/api/tags')).json().catch(() => ({})) || {}; return models.some(m => m.name === model) ? URL : null; // the user can keep the models elsewhere
  }
  // What it holds now, as Ollama tells it.
  async held() { if (this.still) return []; try { return (await (await fetch(URL + '/api/ps', { signal: AbortSignal.timeout(3000) })).json()).models || []; } catch { return []; } }
  // Ends it, when nobody works with it any more.
  end() { let pid = 0; try { pid = +fs.readFileSync(KEPT, 'utf8'); fs.rmSync(KEPT); } catch { return Promise.resolve(); } return !this.still && pid > 0 ? new Promise(ok => execFile('taskkill', ['/f', '/t', '/fi', `pid eq ${pid}`, '/fi', 'imagename eq ollama.exe'], { windowsHide: true }, () => ok())) : Promise.resolve(); }
  // loading: its runner is not there yet, or starts anew.
  async quiet(loading) {
    const now = this.now; if (this.still || this.busy || !loading && this.as === now && this.calmed.some(lives)) return; this.busy = true;
    try { this.calmed = await calm(loading ? this.calmed.filter(lives) : [], now === 'whisper' ? CAP : 0); this.as = now; } finally { this.busy = false; }
  }
  patience(usual) { return usual && this.low ? Math.max(usual, SLOW) : usual; }
}
module.exports = { Room, URL, MODES, THREADS };
