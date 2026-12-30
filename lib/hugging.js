// Models on Hugging Face that Ollama can run. For every version it has an
// address that says what Ollama would get: the size, whether it can see
// pictures, and a refusal when Ollama cannot use it. So nothing is guessed.
const SITE = process.env.REMAI_HUGGING || 'https://huggingface.co';
const NAME = /^[\w.-]+\/[\w.-]+$/;
const CHAT = new Set(['text-generation', 'image-text-to-text', 'any-to-any', 'conversational', undefined]);
const PART = /-\d{5}-of-\d{5}\.gguf$/i,
  ASIDE = /(^|\/)[^/]*(mmproj|imatrix|draft|dflash|embed)[^/]*$/i;
const KIND = /(?:^|[-._])((?:I?Q\d+(?:_[A-Z0-9]+)*)|BF16|F16|F32)(?=[-._]|$)/gi;

async function ask(path) {
  const r = await fetch(SITE + path, { headers: { 'User-Agent': 'RemAI' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`huggingface.co answered ${r.status}.`);
  return r.json();
}
// The names of the versions Ollama can ask for: files in one piece, named after how far they were rounded.
const tagsOf = files => [
  ...new Set(
    files
      .filter(f => /\.gguf$/i.test(f) && !PART.test(f) && !ASIDE.test(f))
      .map(f =>
        f
          .split('/')
          .pop()
          .replace(/\.gguf$/i, '')
      )
      .map(f => [...f.matchAll(KIND)].at(-1)?.[1].toUpperCase())
      .filter(Boolean)
  )
];

async function search(q = '', free = false) {
  const words = [q, free ? 'uncensored' : ''].filter(Boolean).join(' '),
    about = ['downloads', 'siblings', 'tags', 'lastModified', 'gated', 'pipeline_tag'].map(e => `expand[]=${e}`).join('&');
  const list = await ask(
    `/api/models?filter=gguf&sort=${words ? 'downloads' : 'trendingScore'}&limit=40&${about}${words ? '&search=' + encodeURIComponent(words) : ''}`
  );
  return list
    .filter(m => !m.gated && CHAT.has(m.pipeline_tag) && tagsOf((m.siblings || []).map(s => s.rfilename)).length)
    .slice(0, 24)
    .map(m => {
      const base = m.tags?.find(t => /^base_model:[^:]+$/.test(t))?.slice(11),
        free = m.tags?.some(t => /^(uncensored|abliterated|decensored|heretic)$/i.test(t)) || /uncensored|abliterated/i.test(m.id);
      return {
        name: m.id,
        about: base && base !== m.id ? `Made from ${base}` : '',
        can: [m.pipeline_tag !== 'text-generation' && m.pipeline_tag && 'vision', free && 'uncensored'].filter(Boolean),
        downloads: (m.downloads || 0).toLocaleString('en-US'),
        updated: m.lastModified
          ? new Date(m.lastModified).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : '',
        hugging: true
      };
    });
}

// Each version as Ollama would get it, smallest first.
async function versions(name) {
  if (!NAME.test(name)) throw new Error('That is not a model name.');
  const tags = tagsOf(((await ask(`/api/models/${name}?expand[]=siblings`)).siblings || []).map(s => s.rfilename))
    .filter(t => !/^(BF16|F16|F32)$/.test(t))
    .slice(0, 30);
  const look = async tag => {
    try {
      const layers = (await ask(`/v2/${name}/manifests/${tag}`)).layers || [],
        model = layers.find(l => /image\.model$/.test(l.mediaType));
      if (!model) return null;
      return {
        tag: `hf.co/${name}:${tag}`,
        size: layers.reduce((n, l) => n + l.size, 0),
        sees: layers.some(l => /projector$/.test(l.mediaType)),
        id: model.digest
      };
    } catch {
      return null;
    } // Ollama could not get it either
  };
  const out = [];
  for (let i = 0; i < tags.length; i += 6) out.push(...(await Promise.all(tags.slice(i, i + 6).map(look))));
  const list = out.filter((v, i) => v && out.findIndex(x => x?.id === v.id) === i).sort((a, b) => a.size - b.size),
    fine = list.filter(v => !/:I?Q[12]_?/.test(v.tag)); // rounded so far that the answers suffer
  return fine.length ? fine : list;
}
module.exports = { search, versions, tagsOf };
