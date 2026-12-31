// @ts-check
// Skills that come along with RemAI but belong to the user: they are copied in once, and can then be switched off or removed like any other.
// What was given is kept in the settings, so a skill the user removed does not come back.
const fs = require('fs');
const path = require('path');
const { log } = require('./log');

const FROM = path.join(__dirname, '..', 'extras');
/**
 * @param {{ add(folder: string): unknown, list(): { name: string }[] }} skills
 * @param {{ settings(patch?: object): any }} store
 * @param {string} [from]
 */
function give(skills, store, from = FROM) {
  const given = new Set(store.settings().given || []),
    have = new Set(skills.list().map(s => s.name));
  let more = false;
  for (const set of fs.existsSync(from) ? fs.readdirSync(from) : [])
    for (const name of fs.readdirSync(path.join(from, set))) {
      const folder = path.join(from, set, name);
      if (given.has(name) || !fs.existsSync(path.join(folder, 'SKILL.md'))) continue;
      try {
        if (!have.has(name)) skills.add(folder);
        given.add(name);
        more = true;
      } catch (e) {
        log('skills', `${name} could not be added: ${e.message}`);
      }
    }
  if (more) store.settings({ given: [...given] });
}
module.exports = { give };
