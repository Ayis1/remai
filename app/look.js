// Theme and accent live as attributes on <html>, like in the portfolio this
// look comes from. Set before the first paint, so the window never flashes.
const ACCENTS = ['pink', 'green', 'blue', 'violet', 'orange'];
const root = document.documentElement;
const systemDark = matchMedia('(prefers-color-scheme: dark)');

const saved = new URLSearchParams(location.search);
let chosen = saved.get('theme'); // empty until one is chosen; follows Windows till then
const systemTheme = () => { root.dataset.theme = chosen || (systemDark.matches ? 'dark' : 'light'); };

root.dataset.accent = saved.get('accent') || 'pink';
systemTheme();
systemDark.onchange = systemTheme;

// Opens the new look in a circle from the button that was pressed.
function reveal(from, change) {
  const { left, top, width, height } = from.getBoundingClientRect();
  root.style.setProperty('--reveal-x', `${left + width / 2}px`);
  root.style.setProperty('--reveal-y', `${top + height / 2}px`);
  root.classList.add('theme-change');
  document.startViewTransition(change).finished.finally(() => root.classList.remove('theme-change'));
}

document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('swatches');
  const mark = () => { for (const b of box.children) b.setAttribute('aria-checked', b.dataset.accent === root.dataset.accent); };
  for (const name of ACCENTS) {
    const b = document.createElement('button');
    b.dataset.accent = b.title = name;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', name);
    b.onclick = () => {
      if (name === root.dataset.accent) return;
      reveal(b, () => { root.dataset.accent = name; mark(); });
      remai.settings({ accent: name });
    };
    box.append(b);
  }
  mark();
  document.getElementById('theme').onclick = e => {
    const theme = chosen = root.dataset.theme === 'dark' ? 'light' : 'dark';
    reveal(e.currentTarget, () => { root.dataset.theme = theme; });
    remai.theme(theme);
  };
});
