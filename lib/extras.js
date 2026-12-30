// Skills and connectors a model can look for and add from a chat. It finds them
// by itself, and nothing is added or switched on before the user says yes on a
// card that says what it is.
const { Connectors } = require('./connectors');
const library = require('./library');
const { pasted } = require('./pasted');

const MOST = 8,
  KEPT = 400;
const words = t =>
  String(t || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length > 2 && !/^(the|and|for|with|that|from|this|skill|skills|connector|connectors|mcp|server)$/.test(w));

class Extras {
  // look: the library, which tests replace
  constructor({ store, skills, connectors, look = library }) {
    Object.assign(this, { store, skills, connectors, look });
    this.known = new Map();
  }

  // What is here but switched off, found without going online.
  resting() {
    const off = this.store.settings().skillsOff || [];
    return [
      ...this.skills
        .list()
        .filter(s => !s.own && off.includes(s.name))
        .map(s => ({ id: `off-skill ${s.name}`, what: 'skill', off: true, name: s.name, about: s.description })),
      ...this.connectors
        .list()
        .filter(c => !c.on)
        .map(c => ({ id: `off-connector ${c.name}`, what: 'connector', off: true, name: c.name, about: c.where }))
    ];
  }
  keep(e) {
    this.known.delete(e.id);
    this.known.set(e.id, e);
    if (this.known.size > KEPT) this.known.delete(this.known.keys().next().value);
    return e;
  }

  // Connectors whose setup the user pasted into the chat, and that are not here yet.
  pasted(texts) {
    const have = new Set(this.connectors.list().map(c => c.name));
    return pasted(texts)
      .filter(e => !e.setup || !this.connectors.same(e.name, e.setup))
      .map(e =>
        this.keep({
          ...e,
          what: 'connector',
          pasted: true,
          ...(have.has(e.name) && !e.problem
            ? {
                problem: `There is already a connector called ${e.name}, with another setup. The user can remove that one under Connectors and skills first.`
              }
            : {})
        })
      );
  }

  async find(query, kind) {
    const want = words(query);
    if (!want.length) throw new Error('Say in a word or two what it should be able to do, such as image or calendar.');
    const score = e => {
      const name = e.name.toLowerCase(),
        about = String(e.about || '').toLowerCase();
      return want.reduce((n, w) => n + (name.includes(w) ? 3 : 0) + (about.includes(w) ? 1 : 0), 0);
    };
    const best = list =>
      list
        .map(e => [score(e), e])
        .filter(([n]) => n)
        .sort((a, b) => b[0] - a[0])
        .slice(0, MOST)
        .map(([, e]) => this.keep(e));
    const here = best(this.resting().filter(e => !kind || e.what === kind)),
      problems = [],
      out = [];
    const have = new Set(this.skills.list().map(s => s.name)),
      linked = new Set(this.connectors.list().map(c => c.name));
    if (kind !== 'connector') {
      const all = await Promise.all(
        this.look.SOURCES.map(s =>
          this.look.skills(s.repo).catch(e => {
            problems.push(e.message);
            return [];
          })
        )
      );
      out.push(
        ...best(
          all
            .flat()
            .filter(s => !have.has(s.name))
            .map(s => ({ id: `skill ${s.repo}/${s.dir}`, what: 'skill', name: s.name, about: s.about, skill: s }))
        )
      );
    }
    if (kind !== 'skill') {
      const lists = await Promise.all(
          want.slice(0, 3).map(w =>
            this.look.connectors(w).catch(e => {
              problems.push(e.message);
              return [];
            })
          )
        ),
        once = new Map(lists.flat().map(e => [e.id, e]));
      out.push(
        ...best(
          [...once.values()]
            .filter(e => !linked.has(e.name))
            .map(e => ({ id: `connector ${e.id}`, what: 'connector', name: e.name, about: e.about, entry: e }))
        )
      );
    }
    const line = e =>
      `- ${e.id}\n  ${e.name}: ${String(e.about || '')
        .replace(/\s+/g, ' ')
        .slice(0, 220)}${
        e.entry
          ? ` By ${e.entry.by}.${
              asks(e.entry).length
                ? ` It needs ${asks(e.entry)
                    .map(n => n.name)
                    .join(', ')} from the user.`
                : ''
            }${e.entry.sign ? ' The user signs in to it once.' : ''}`
          : ''
      }`;
    if (!here.length && !out.length)
      return `Nothing fits.${problems.length ? ` ${problems[0]}` : ' Try another word, such as the name of the service.'}`;
    return [
      here.length && `Here already, but switched off:\n${here.map(line).join('\n')}`,
      out.length && `Not here yet:\n${out.map(line).join('\n')}`,
      'Anyone can put a connector in the list, and what stands here is what its maker says. Pick the one that fits best and give its id to add_extra. The user then sees what it is and says yes or no.'
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  // What the user reads before it is added, or why it cannot be.
  card(id) {
    const e = this.known.get(String(id || '').trim()) || this.resting().find(e => e.id === String(id || '').trim());
    if (!e) return { no: 'There is nothing with that id. Copy one exactly, from find_extras or from your instructions.' };
    this.keep(e);
    if (e.pasted) {
      if (e.problem) return { no: e.problem };
      const c = e.setup,
        extra = e.secrets.length ? `\n\nIt gets these settings from what you pasted: ${e.secrets.join(', ')}.` : '';
      return {
        ask: c.command
          ? `This adds the connector ${e.name}, which you pasted. It runs a program on your PC with the same rights as you. It can read your files and use the internet, so add it only when you trust who made it:\n\n${[c.command, ...c.args].map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}${extra}`
          : `This adds the connector ${e.name}, which you pasted. What the model asks it for goes to this address:\n\n${c.url}${extra}\n\nIf it wants you to sign in, your browser opens.`
      };
    }
    if (e.off) return { ask: `This switches the ${e.what} ${e.name} on again. You switched it off earlier.` };
    if (e.skill)
      return {
        ask: `This adds the skill ${e.name}, ${e.skill.files === 1 ? 'one file' : `${e.skill.files} files`} from github.com/${e.skill.repo}. A skill is text that tells a model how to do something. RemAI never runs scripts in it, but its words steer the model, so add it only when you trust where it comes from.\n\nIt says: ${String(e.about).slice(0, 400)}`
      };
    const need = asks(e.entry);
    if (need.length)
      return {
        no: `This connector needs ${need.map(n => n.name).join(' and ')}, and only the user can fill that in. Tell the user to open Connectors and skills, then Browse, and search for "${e.name}". Do not ask for a key in the chat.`
      };
    return {
      ask: e.entry.command
        ? `This adds the connector ${e.name} by ${e.entry.by}. It runs a program on your PC with the same rights as you. It can read your files and use the internet, so add it only when you trust who made it:\n\n${e.entry.command}`
        : `This adds the connector ${e.name} by ${e.entry.by}. What the model asks it for goes to this address:\n\n${e.entry.url}${e.entry.sign ? '\n\nYour browser opens once, so that you can sign in.' : ''}`
    };
  }

  // Returns { text, connector } and connector is the name of one that is ready to use.
  async add(id) {
    const e = this.known.get(String(id || '').trim());
    if (!e) throw new Error('There is nothing with that id.');
    if (e.what === 'skill') {
      if (e.off) this.store.settings({ skillsOff: (this.store.settings().skillsOff || []).filter(n => n !== e.name) });
      else await this.look.fetchSkill(e.skill.repo, e.skill.dir, folder => this.skills.add(folder));
      return { text: `The skill ${e.name} is ready. Read it with use_skill before you go on.` };
    }
    if (e.off) await this.connectors.toggle(e.name, true);
    else if (e.pasted) {
      if (e.problem) throw new Error(e.problem);
      await this.connectors.add({ [e.name]: e.setup });
    } else await this.connectors.add(Connectors.parse(e.name, JSON.stringify({ [e.name]: this.look.setup(e.entry, {}) })));
    const now = this.connectors.list().find(c => c.name === e.name);
    if (now?.state === 'ready')
      return {
        connector: e.name,
        text: `The connector ${e.name} is connected. You have these tools of it now: ${now.tools.map(t => t.name).join(', ') || 'none'}. The user is asked before each use.`
      };
    return {
      text:
        now?.state === 'sign-in'
          ? `The connector ${e.name} was added, but the user still has to sign in, under Connectors and skills.`
          : `The connector ${e.name} was added, but it does not connect: ${now?.problem || 'no reason was given'}. The user can look at it under Connectors and skills.`
    };
  }
}
const asks = e => (e.needs || []).filter(n => n.required && !n.preset);
module.exports = { Extras };
