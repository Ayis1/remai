// Numbers, sizes and times, in words.
export const fmt = {
  n: (v?: number | null) => (v == null ? '–' : Math.round(v).toLocaleString('en-US')),
  s: (ms?: number | null) => (ms == null ? '–' : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s`
    : `${Math.floor(ms / 60000)} m ${Math.round((ms % 60000) / 1000)} s`),
  speed: (v?: number | null) => (v == null ? '–' : v >= 10 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1)),
  gb: (b?: number | null) => (b == null ? '–' : (b / 1024 ** 3).toFixed(1)),
  pct: (v?: number | null) => (v == null ? '–' : `${v >= 0.9995 ? 100 : (v * 100).toFixed(v < 0.1 ? 1 : 0)}%`)
};
export const gb = (n: number) => (n / 1e9).toFixed(1) + ' GB';
export const bytes = (n: number) => (n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1000).toFixed(1)} kB` : `${(n / 1e6).toFixed(1)} MB`);
export const plural = (n: number, one: string, many = one + 's') => `${fmt.n(n)} ${n === 1 ? one : many}`;
export const namesOf = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);
export const fileName = (path: string) => path.split(/[\\/]/).pop()!;
export const listed = (...parts: unknown[]) => parts.filter(Boolean).join(' · ');

export function group(time: number) {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const age = (+day - time) / 864e5;
  return age <= 0 ? 'Today' : age <= 1 ? 'Yesterday' : age <= 7 ? 'Last 7 days' : 'Older';
}
export function when(t: number) {
  const d = new Date(t), days = group(t);
  if (days === 'Today') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return days === 'Yesterday' ? days : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
export const clock = (t: number) => new Date(t).toLocaleString([], { ...(t - Date.now() > 12 * 3600e3 ? { weekday: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
/** The hour, with the day when that is not today. */
export const clockOf = (t: number) => new Date(t).toLocaleString('en-GB', { ...(new Date(t).toDateString() !== new Date().toDateString() ? { weekday: 'long' } : {}), hour: '2-digit', minute: '2-digit' });

/** An error of the main process, without what Electron puts before it. */
export const clearError = (e: any): string => String(e?.message ?? e).replace(/^Error invoking remote method '\w+': (\w*Error: )?/, '');
