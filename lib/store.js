// Conversations and settings as plain JSON files, one file per conversation.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

class Store {
  constructor(root) {
    this.dir = path.join(root, 'conversations');
    this.settingsFile = path.join(root, 'nook-settings.json');
    fs.mkdirSync(this.dir, { recursive: true });
    this.items = new Map();
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const c = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8'));
        if (c.id + '.json' === name && Array.isArray(c.messages)) this.items.set(c.id, c);
      } catch { /* leave an unreadable file alone */ }
    }
    try { this.prefs = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8')); } catch { this.prefs = {}; }
  }

  create(title) {
    const c = { id: crypto.randomUUID(), title, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
    this.items.set(c.id, c);
    return c;
  }
  get(id) { return this.items.get(id) || null; }
  has(id) { return this.items.has(id); }
  list() {
    return [...this.items.values()]
      .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
  save(c) { if (this.items.has(c.id)) writeJson(path.join(this.dir, c.id + '.json'), c); }
  rename(id, title) {
    const c = this.get(id);
    if (c && title.trim()) { c.title = title.trim().slice(0, 120); this.save(c); }
  }
  remove(id) {
    if (this.items.delete(id)) fs.rmSync(path.join(this.dir, id + '.json'), { force: true });
  }
  settings(patch) {
    if (patch) { Object.assign(this.prefs, patch); writeJson(this.settingsFile, this.prefs); }
    return this.prefs;
  }
}

module.exports = { Store };
