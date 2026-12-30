// The switch Full speed, for the whole app: chats, jobs from Claude and work at set times. On, models use the
// graphics card as well as they can. Off, they keep off it. Then a second Ollama of RemAI's own, which sees no
// card, maps the file of the model instead of loading it: what fits into free memory stays there, and the rest is
// read from the disk while it works. So any model runs beside a game, only slowly, and nothing is ever too big.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

const HOST = '127.0.0.1:11435', URL = 'http://' + HOST; // the Ollama of the user is on 11434
const THREADS = Math.max(2, Math.floor(os.cpus().length / 5)); // three of the eight cores of a usual processor
const SLOW = 60 * 60000; // reading a long text from the disk can take this long without a word
const KEPT = path.join(os.tmpdir(), 'remai-slow-ollama.txt'); // its number, so that it can be ended by whoever comes last
// Without a card, and with the weights as they are in the file: a copy of them that is quicker to work on would have to fit into memory.
const ENV = { OLLAMA_HOST: HOST, OLLAMA_NOPRUNE: '1', OLLAMA_MAX_LOADED_MODELS: '1', OLLAMA_NUM_PARALLEL: '1', OLLAMA_VULKAN: '0', CUDA_VISIBLE_DEVICES: '-1', LLAMA_ARG_DEVICE: 'none', LLAMA_ARG_REPACK: '0', LLAMA_ARG_CACHE_RAM: '256' };
// Its runner steps back behind everything else: processor, memory and disk. Ollama starts it above the others.
const CALM = `Add-Type -Namespace R -Name K -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr h,int c,ref int v,int n); [DllImport("ntdll.dll")] public static extern int NtSetInformationProcess(IntPtr h,int c,ref int v,int n);'
for ($i = 0; $i -lt 20; $i++) { $all = @(Get-CimInstance Win32_Process -Filter "Name='llama-server.exe'" | Where-Object { $_.CommandLine -match '-ngl 0\\b' })
foreach ($r in $all) { try { $p = Get-Process -Id $r.ProcessId; $p.PriorityClass = 'Idle'; $m = 1; [void][R.K]::SetProcessInformation($p.Handle, 0, [ref]$m, 4); $d = 1; [void][R.K]::NtSetInformationProcess($p.Handle, 33, [ref]$d, 4); $p.Id } catch {} }
if ($all.Count) { break }; Start-Sleep -Milliseconds 1000 }`;
const calm = () => new Promise(ok => execFile('powershell', ['-NoProfile', '-Command', CALM], { windowsHide: true, timeout: 60000 }, (_e, out) => ok(String(out || '').split(/\s+/).filter(Boolean).map(Number))));
const lives = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const answers = () => fetch(URL + '/api/version', { signal: AbortSignal.timeout(1500) }).then(r => r.ok, () => false);

class Room {
  // full(): whether Full speed is on. still: there is only one Ollama, as in tests, and it gets the options.
  constructor({ full, still = !!process.env.REMAI_OLLAMA }) { Object.assign(this, { full, still, calmed: [] }); }
  get low() { return !this.full(); }
  options() { return { num_gpu: 0, num_thread: THREADS, use_mmap: true }; }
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
  async quiet() { if (this.still || this.calmed.some(lives) || this.busy) return; this.busy = true; try { this.calmed = await calm(); } finally { this.busy = false; } }
  patience(usual) { return usual && this.low ? Math.max(usual, SLOW) : usual; }
}
module.exports = { Room, URL };
