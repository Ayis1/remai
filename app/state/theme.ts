// The theme lives as an attribute on <html>. public/theme.js sets it before the first paint.
import { remai } from './api';

const root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
let chosen = new URLSearchParams(location.search).get('theme'); // empty until one is chosen, and it follows Windows till then
dark.onchange = () => { if (!chosen) root.dataset.theme = dark.matches ? 'dark' : 'light'; };

/** Opens the new look in a circle from the button that was pressed. */
export function switchTheme(from: Element) {
  const theme = chosen = root.dataset.theme === 'dark' ? 'light' : 'dark', { left, top, width, height } = from.getBoundingClientRect();
  root.style.setProperty('--reveal-x', `${left + width / 2}px`);
  root.style.setProperty('--reveal-y', `${top + height / 2}px`);
  root.classList.add('theme-change');
  document.startViewTransition(() => { root.dataset.theme = theme; }).finished.finally(() => root.classList.remove('theme-change'));
  remai.theme(theme);
}
