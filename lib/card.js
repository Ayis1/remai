// @ts-check
// The graphics card: how much memory it has, how much is in use and how busy it is.
// NVIDIA's own tool is asked first, because it is quick. Any other card, such as one of AMD or Intel, is read through Windows itself.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MB = 1048576;
const CLASS = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*';
// The card with the most memory counts. Its size stands in the registry as a whole number of bytes, which the usual question to Windows cuts off at 4 GB.
const WINDOWS = [
  "$ErrorActionPreference='SilentlyContinue'",
  `$all = (Get-ItemProperty '${CLASS}' -Name 'HardwareInformation.qwMemorySize' | ForEach-Object { [uint64]$_.'HardwareInformation.qwMemorySize' } | Measure-Object -Maximum).Maximum`,
  "$c = (Get-Counter '\\GPU Adapter Memory(*)\\Dedicated Usage','\\GPU Engine(*engtype_3D)\\Utilization Percentage').CounterSamples",
  "$used = ($c | Where-Object Path -like '*dedicated usage' | Measure-Object CookedValue -Maximum).Maximum",
  "$load = ($c | Where-Object Path -like '*utilization percentage' | Measure-Object CookedValue -Sum).Sum",
  '"$all,$used,$load"'
].join('; ');

const numbers = out => String(out).trim().split('\n')[0].split(',').map(Number);
/** @returns {Promise<{ used: number, all: number, load: number } | null>} */
const nvidia = () =>
  new Promise(ok =>
    execFile(
      'nvidia-smi',
      ['--query-gpu=memory.used,memory.total,utilization.gpu', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 5000 },
      (e, out) => {
        const [used, all, load] = e ? [] : numbers(out);
        ok(all > 0 ? { used, all, load: load || 0 } : null);
      }
    )
  );
/** @returns {Promise<{ used: number, all: number, load: number } | null>} */
const windows = () =>
  new Promise(ok => {
    if (process.platform !== 'win32') return ok(null);
    execFile('powershell', ['-NoProfile', '-Command', WINDOWS], { windowsHide: true, timeout: 15000 }, (e, out) => {
      const [all, used, load] = e ? [] : numbers(out);
      // A card built into the processor has no memory of its own worth counting.
      ok(
        all >= 1024 * MB
          ? { used: Math.round((used || 0) / MB), all: Math.round(all / MB), load: Math.min(100, Math.round(load || 0)) }
          : null
      );
    });
  });

// Asking Windows takes two seconds, and every job is a program of its own. So "there is no card" is kept in a file for ten minutes.
const NONE = path.join(os.tmpdir(), 'remai-no-card.txt');
const fresh = () => {
  try {
    return Date.now() - fs.statSync(NONE).mtimeMs < 600000;
  } catch {
    return false;
  }
};
let other = false; // once NVIDIA's tool is not there, it is not asked again
/** MiB in use and in all, and how busy the card is in percent. null when this PC has no graphics card with memory of its own. */
async function card() {
  if (!other) {
    const r = await nvidia();
    if (r) return r;
    other = true;
  }
  if (process.env.REMAI_OLLAMA || fresh()) return null; // a test with a stand-in for Ollama does not wait for Windows
  const r = await windows();
  if (!r)
    try {
      fs.writeFileSync(NONE, '');
    } catch {
      /* then it is asked again */
    }
  return r;
}
module.exports = { card, windows, nvidia };
