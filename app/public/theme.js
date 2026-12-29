// Sets light or dark before the first paint, so the window never flashes. The rest is in state/theme.ts.
document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme')
  || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
