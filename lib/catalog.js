// Ollama's public model list. There is no official interface for it, so this
// reads the web page and gives an empty list if the page changes shape.
const SITE = process.env.REMAI_CATALOG || 'https://ollama.com';
const text = html =>
  html
    .replace(/<(svg|script|style)[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

async function page(path) {
  const r = await fetch(SITE + path, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`ollama.com answered ${r.status}.`);
  return r.text();
}

async function search(q = '') {
  const html = await page('/search?' + new URLSearchParams(q ? { q } : { c: 'tools', o: 'newest' }));
  return html
    .split('href="/library/')
    .slice(1)
    .map(b => {
      b = b.split('</li>')[0];
      const tags = [...b.matchAll(/<span[^>]*rounded-md[^>]*>([^<]+)<\/span>/g)].map(m => m[1].trim());
      return {
        name: /^[\w.-]+/.exec(b)?.[0],
        about: text(/<p[^>]*>([\s\S]*?)<\/p>/.exec(b)?.[1] || ''),
        updated: /title="Updated ([^"]+)"/.exec(b)?.[1] || '',
        downloads: /title="([\d,]+) downloads"/.exec(b)?.[1] || '',
        can: tags.filter(t => /^[a-z]+$/.test(t))
      };
    })
    .filter((m, i, all) => m.name && !m.can.includes('embedding') && all.findIndex(x => x.name === m.name) === i);
}

// The versions of one model that run on Windows, one per size.
async function versions(name) {
  if (!/^[\w.-]+$/.test(name)) throw new Error('That is not a model name.');
  const t = text(await page(`/library/${name}/tags`));
  const found = new Map();
  const re = new RegExp(
    `(${name.replace(/[.]/g, '\\.')}:[\\w.-]+)( MLX| latest)? ([0-9a-f]{12}) • ([\\d.]+)(GB|MB)(?: - [\\d.]+(?:GB|MB))? • (\\d+[KM]) context`,
    'g'
  );
  for (const [, tag, mark, id, n, unit, context] of t.matchAll(re)) {
    if (/MLX/.test(mark || '') || /mlx|bf16|fp16/.test(tag)) continue;
    const old = found.get(id);
    if (!old || /:latest$/.test(old.tag)) found.set(id, { tag, size: n * (unit === 'GB' ? 1e9 : 1e6), context });
  }
  return [...found.values()].sort((a, b) => a.size - b.size).slice(0, 12);
}
module.exports = { search, versions };
