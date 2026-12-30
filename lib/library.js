// Connectors and skills to pick from. Connectors come from the official MCP
// registry, skills from public GitHub repositories. Nothing here is started or
// saved without the user pressing Add on a card that shows what it is.
const fs = require('fs');
const os = require('os');
const path = require('path');

const REGISTRY = process.env.REMAI_REGISTRY || 'https://registry.modelcontextprotocol.io';
const API = process.env.REMAI_GITHUB || 'https://api.github.com',
  RAW = process.env.REMAI_GITHUB || 'https://raw.githubusercontent.com';

const SAFE = process.env.REMAI_REGISTRY ? /^https?:/ : /^https:/; // tests bring their own server

// Run by the services themselves. Checked by hand on 28 December 2026; sign: opens the browser once.
const KNOWN = [
  ['Context7', 'https://mcp.context7.com/mcp', 'Up-to-date documentation and examples for code libraries', 'context7.com'],
  ['DeepWiki', 'https://mcp.deepwiki.com/mcp', 'Ask questions about any public GitHub repository', 'deepwiki.com'],
  ['Hugging Face', 'https://huggingface.co/mcp', 'Find models, datasets, papers and spaces', 'huggingface.co'],
  ['Microsoft Learn', 'https://learn.microsoft.com/api/mcp', 'Search and read Microsoft documentation', 'microsoft.com'],
  ['Notion', 'https://mcp.notion.com/mcp', 'Read and change your pages and databases', 'notion.com', true],
  ['Linear', 'https://mcp.linear.app/mcp', 'Find, create and update issues and projects', 'linear.app', true],
  ['Sentry', 'https://mcp.sentry.dev/mcp', 'Look into errors and performance of your apps', 'sentry.dev', true],
  ['Supabase', 'https://mcp.supabase.com/mcp', 'Work with your databases and projects', 'supabase.com', true],
  ['Atlassian', 'https://mcp.atlassian.com/v1/mcp', 'Jira issues and Confluence pages', 'atlassian.com', true],
  ['Canva', 'https://mcp.canva.com/mcp', 'Find and create designs', 'canva.com', true]
].map(([title, url, about, by, sign]) => ({
  id: url,
  name: title.toLowerCase().replace(/\W+/g, '-'),
  title,
  url,
  about,
  by,
  sign: !!sign,
  known: true,
  needs: []
}));

const SOURCES = [
  { repo: 'anthropics/skills', about: 'From Anthropic, the makers of Claude' },
  { repo: 'obra/superpowers', about: 'Ways of working for planning, debugging and testing code' },
  { repo: 'openai/skills', about: 'From OpenAI' },
  { repo: 'vercel-labs/agent-skills', about: 'From Vercel, for React and the web' }
];

async function get(url, as = 'json') {
  const r = await fetch(url, { headers: { 'User-Agent': 'local-chat-app' }, signal: AbortSignal.timeout(20000) });
  if (r.status === 403 || r.status === 429) throw new Error('GitHub asks to wait a while before looking again.');
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}.`);
  return as === 'json' ? r.json() : as === 'text' ? r.text() : Buffer.from(await r.arrayBuffer());
}

/* ---------- Connectors ---------- */
async function connectors(q = '') {
  q = String(q).trim();
  if (!q) return KNOWN;
  const low = q.toLowerCase(),
    known = KNOWN.filter(k => `${k.title} ${k.about}`.toLowerCase().includes(low));
  const found = (await get(`${REGISTRY}/v0.1/servers?${new URLSearchParams({ search: q, limit: '60', version: 'latest' })}`)).servers || [];
  const list = found
    .filter(s => (s._meta?.['io.modelcontextprotocol.registry/official']?.status ?? 'active') === 'active')
    .map(s => entry(s.server))
    .filter(Boolean);
  const seen = new Set(known.map(k => k.url));
  return [
    ...known,
    ...list
      .filter(e => {
        const key = e.url || e.command;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => b.name.includes(low) - a.name.includes(low))
  ];
}
// One entry of the registry as something that can be added, or null when RemAI cannot run it.
function entry(s) {
  const tail = s.name.split('/').pop(),
    owner = s.name.split('/')[0].split('.');
  // The registry checks that a publisher owns this name.
  const by = owner[0] === 'io' && owner[1] === 'github' ? `github.com/${owner.slice(2).join('.')}` : owner.reverse().join('.');
  const base = {
    id: `${s.name}@${s.version}`,
    name: tail.replace(/[^\w-]+/g, '-').slice(0, 32),
    title: s.title || tail,
    about: s.description || '',
    by,
    site: /^https:/.test(s.repository?.url || s.websiteUrl || '') ? s.repository?.url || s.websiteUrl : ''
  };
  const need = (at, v) => ({
    at,
    name: v.name,
    about: v.description || '',
    secret: !!v.isSecret,
    required: !!v.isRequired,
    preset: v.value || v.default || ''
  });
  const web = (s.remotes || []).find(r => r.type === 'streamable-http' && SAFE.test(r.url));
  if (web)
    return {
      ...base,
      url: web.url,
      needs: [
        ...[...web.url.matchAll(/\{(\w+)\}/g)].map(m => need('url', { name: m[1], isRequired: true, ...(web.variables?.[m[1]] || {}) })),
        ...(web.headers || []).map(h => need('header', h))
      ]
    };
  const p = (s.packages || []).find(
    p =>
      /^(npm|pypi)$/.test(p.registryType) &&
      p.transport?.type === 'stdio' &&
      /^[@\w][\w./-]*$/.test(p.identifier) &&
      /^[\w.+-]*$/.test(p.version || '')
  );
  if (!p) return null;
  const args = [],
    needs = (p.environmentVariables || []).map(v => need('env', v));
  for (const a of p.packageArguments || []) {
    const value = a.value || a.default;
    if (value == null) {
      if (a.isRequired) return null;
      continue;
    }
    if (a.type === 'named') args.push(a.name);
    args.push(String(value));
  }
  const program =
    p.registryType === 'npm'
      ? ['npx', '-y', `${p.identifier}${p.version ? '@' + p.version : ''}`]
      : ['uvx', `${p.identifier}${p.version ? '==' + p.version : ''}`];
  return { ...base, command: [...program, ...args].join(' '), run: [...program, ...args], needs };
}
// The setup to save, with what the user filled in.
function setup(e, values = {}) {
  const filled = at =>
    Object.fromEntries(
      e.needs.filter(n => n.at === at && (values[n.name] || n.preset)).map(n => [n.name, String(values[n.name] || n.preset)])
    );
  const missing = e.needs.find(n => n.required && !values[n.name] && !n.preset);
  if (missing) throw new Error(`Fill in ${missing.name} first.`);
  if (e.run) return { command: e.run[0], args: e.run.slice(1), env: filled('env') };
  const inUrl = filled('url');
  return { url: e.url.replace(/\{(\w+)\}/g, (_, n) => encodeURIComponent(inUrl[n])), headers: filled('header') };
}

/* ---------- Skills ---------- */
const trees = new Map(); // repo -> { at, files, skills }
const repoOf = text => /^(?:https?:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(String(text).trim())?.[1];

async function skills(from) {
  const repo = repoOf(from);
  if (!repo) throw new Error('Type a GitHub address, such as github.com/anthropics/skills.');
  const old = trees.get(repo);
  if (old && Date.now() - old.at < 3600e3) return old.skills;
  const files = ((await get(`${API}/repos/${repo}/git/trees/HEAD?recursive=1`)).tree || []).filter(
    f => f.type === 'blob' && f.mode !== '120000'
  );
  const found = files.filter(f => /(^|\/)SKILL\.md$/.test(f.path)).slice(0, 80);
  const list = await Promise.all(
    found.map(async f => {
      const dir = path.posix.dirname(f.path),
        own = files.filter(x => dir === '.' || x.path.startsWith(dir + '/'));
      const { name, description } = head(await get(raw(repo, f.path), 'text').catch(() => ''));
      return name && description
        ? {
            repo,
            dir,
            name,
            about: description,
            files: own.length,
            size: own.reduce((n, x) => n + (x.size || 0), 0),
            scripts: own.some(x => /\.(py|sh|js|ts|ps1)$/.test(x.path))
          }
        : null;
    })
  );
  const skills = list.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  trees.set(repo, { at: Date.now(), files, skills });
  return skills;
}
// Public places on GitHub that call themselves skills, most saved first.
async function repos(q) {
  const words = String(q)
    .replace(/[^\p{L}\p{N} _-]+/gu, ' ')
    .trim();
  if (!words) return [];
  const r = await get(
    `${API}/search/repositories?${new URLSearchParams({ q: `${words} skill in:name,description,topics`, sort: 'stars', per_page: '8' })}`
  );
  return (r.items || []).filter(i => !i.archived).map(i => ({ repo: i.full_name, about: i.description || '', stars: i.stargazers_count }));
}
const raw = (repo, file) => `${RAW}/${repo}/HEAD/${file.split('/').map(encodeURIComponent).join('/')}`;

// Fetches a skill into an empty folder of its own and hands it to `add`. Files that are not text are left out.
async function fetchSkill(repo, dir, add) {
  await skills(repo);
  const all = trees.get(repo)?.files.filter(f => dir === '.' || f.path.startsWith(dir + '/')) || [];
  const files = all.filter(
    f => !/\.(ttf|otf|woff2?|png|jpe?g|gif|webp|ico|zip|gz|exe|dll|so|bin|pdf|docx|xlsx|pptx)$/i.test(f.path) && (f.size || 0) < 1e6
  );
  if (!files.length || files.length > 300 || files.reduce((n, f) => n + (f.size || 0), 0) > 12e6)
    throw new Error('This skill is too big to fetch.');
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-skill-'));
  try {
    for (let i = 0; i < files.length; i += 12)
      await Promise.all(
        files.slice(i, i + 12).map(async f => {
          const target = path.resolve(to, dir === '.' ? f.path : f.path.slice(dir.length + 1));
          if (!target.startsWith(to + path.sep)) throw new Error('This skill has a file with an odd name.');
          const data = await get(raw(repo, f.path), 'bytes');
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, data);
        })
      );
    return add(to);
  } finally {
    fs.rmSync(to, { recursive: true, force: true });
  }
}

const { head } = require('./skills');
module.exports = { connectors, setup, skills, repos, fetchSkill, SOURCES, entry };
