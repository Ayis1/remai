// Jobs with real models, the way Claude gives them. Every part writes down what
// came out and goes on, so one weak answer does not hide the rest. It works in a
// throwaway project and data folder. Do not run it while something else uses Ollama.
// Usage: node tests/real-jobs.js [parts] ; the results are added to tests/shots/real-jobs.json
// REMAI_BRIDGE: another bridge/server.js to test, such as the one in use
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Client } = require('@modelcontextprotocol/client');
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio');
const { undo } = require('../lib/edits');
const { Projects } = require('../lib/projects');
const { Line } = require('../lib/line');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
  project = path.join(root, 'shop'),
  data = path.join(root, 'data');
const put = (f, t) => {
    const full = path.join(project, f);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, t);
  },
  text = f => fs.readFileSync(path.join(project, f), 'utf8');
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
let mine = {};
try {
  const s = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'RemAI', 'settings.json'), 'utf8'));
  for (const k of ['model', 'jobModel', 'codeModel', 'auditModel', 'tuning']) if (s[k]) mine[k] = s[k];
} catch {
  /* the defaults do */
}
if (process.env.REMAI_MODEL) for (const k of ['model', 'jobModel', 'codeModel', 'auditModel']) mine[k] = process.env.REMAI_MODEL; // one that fits next to other programs
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify(mine));
fs.writeFileSync(path.join(data, 'shared.json'), JSON.stringify({ folders: [project] }));
const env = { ...process.env, REMAI_DATA: data, REMAI_CLAUDE_HOME: root, CLAUDE_PROJECT_DIR: project, CLAUDE_CODE_SESSION_ID: '' };
const theirs = new Line(path.join(process.env.APPDATA, 'RemAI')); // the real line: a job here waits for the user's chats, and they for one job
const nap = ms => new Promise(r => setTimeout(r, ms));
const open = async () => {
  const client = new Client({ name: 'claude-code', version: '1' }),
    pipe = new StdioClientTransport({
      command: process.execPath,
      args: [process.env.REMAI_BRIDGE || path.join(__dirname, '..', 'bridge', 'server.js')],
      env
    });
  await client.connect(pipe);
  const use = async (name, args) => {
    const polite = /^(local_|ready_)/.test(name) && args.wait !== false && (await theirs.take());
    try {
      const r = await client.callTool({ name, arguments: args }, { timeout: 15 * 60000 });
      return (r.isError ? 'ERROR ' : '') + r.content[0].text;
    } finally {
      if (polite) await polite();
    }
  };
  return {
    client,
    pipe,
    use,
    job: (task, more = {}) => use('local_job', { task, kind: 'general', title: task.slice(0, 40), ...more }),
    edit: (task, more = {}) => use('local_edit', { task, title: task.slice(0, 40), ...more }),
    start: async (task, more) =>
      /job (\w{8})/.exec(await use('local_job', { task, kind: 'general', title: task.slice(0, 40), wait: false, ...more }))[1]
  };
};
const records = () =>
  fs
    .readdirSync(path.join(data, 'jobs'))
    .filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(fs.readFileSync(path.join(data, 'jobs', f))))
    .sort((a, b) => b.askedAt - a.askedAt);
const chat = id => JSON.parse(fs.readFileSync(path.join(data, 'conversations', id + '.json')));
const last = () => {
  const c = chat(records()[0].id),
    r = c.messages.findLast(m => m.role === 'assistant');
  return { ...c.job, answers: c.messages.filter(m => m.role === 'assistant').length, stats: r?.stats, reply: r?.id };
};
const request = id => JSON.parse(fs.readFileSync(path.join(data, 'traces', id + '.json'))).request;
const until = async (test, ms = 180000) => {
  for (const from = Date.now(); Date.now() - from < ms; await nap(200)) if (await test()) return true;
  return false;
};
const writing = async (c, number) => until(async () => /The latest:/.test(await c.use('follow_job', { job: number })));

const LONG = 'Write a story of about 500 words about a lighthouse keeper.';
const git = (...a) => execFileSync('git', a, { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
// A small shop in a real repository, for searches, goals and plans.
function shop() {
  fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 });
  put(
    'src/cart.js',
    "const { priceOf } = require('./prices');\n\nclass Cart {\n  constructor() { this.lines = []; }\n  add(name, count = 1) { this.lines.push({ name, count }); }\n  total() {\n    let sum = 0;\n    for (const l of this.lines) sum += priceOf(l.name);\n    return sum;\n  }\n}\nmodule.exports = { Cart };\n"
  );
  put(
    'src/prices.js',
    "const PRICES = { apple: 3, pear: 4, melon: 12 };\nfunction priceOf(name) {\n  if (!(name in PRICES)) throw new Error('No price for ' + name);\n  return PRICES[name];\n}\nmodule.exports = { priceOf };\n"
  );
  put(
    'src/receipt.js',
    "function receipt(cart) {\n  return cart.lines.map(l => `${l.count} x ${l.name}`).join('\\n');\n}\nmodule.exports = { receipt };\n"
  );
  put(
    'test/total.js',
    "const assert = require('assert');\nconst { Cart } = require('../src/cart');\nconst c = new Cart(); c.add('apple', 2); c.add('melon');\nassert.equal(c.total(), 18);\n"
  );
  put(
    'test/discount.js',
    "const assert = require('assert');\nconst { Cart } = require('../src/cart');\nconst c = new Cart(); c.add('melon', 10);\nassert.equal(c.total(), 120);\nc.discount(10);\nassert.equal(c.total(), 108, 'ten percent off');\nassert.throws(() => c.discount(101), /percent/);\n"
  );
  put(
    'test/receipt.js',
    "const assert = require('assert');\nconst { Cart } = require('../src/cart');\nconst { receipt } = require('../src/receipt');\nconst c = new Cart(); c.add('apple', 2); c.add('melon');\nassert.equal(receipt(c), '2 x apple\\n1 x melon\\nTotal: 18');\n"
  );
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', 'false');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  const known = new Projects(data);
  if (!known.list().length) known.add(project);
  for (const t of ['total', 'discount', 'receipt']) known.setCheck(known.list()[0].id, `node test/${t}.js`, 'yes', 'you');
}
const ran = t => {
  try {
    execFileSync(process.execPath, [path.join(project, 'test', t + '.js')], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
};
const ONLY = process.env.REMAI_ONLY ? { model: process.env.REMAI_ONLY } : {};
const PARTS = {
  async search(c, say) {
    shop();
    const a = await c.use('local_search', {
      task: 'What happens when a cart holds something that has no price, and where is that decided? Two sentences at most, with file and line.',
      title: 'No price',
      ...ONLY
    });
    say('finds the place by itself', /prices\.js(`? at line |:)[2-4]/.test(a) && !/DO NOT EXIST/.test(a), a, { ms: last().ms });
  },
  async goal(c, say) {
    shop();
    const a = await c.use('local_work', {
      task: 'The total of a cart is wrong when more than one of the same thing is in it. Find out why and repair it.',
      title: 'Right total',
      check: 'node test/total.js',
      fails_first: true,
      max_hours: 0.2,
      ...ONLY
    });
    say(
      'finds and repairs a bug it was not shown',
      /^Done/.test(a) && ran('total') && git('status', '--porcelain').trim() === 'M src/cart.js',
      a,
      { ms: last().ms }
    );
  },
  async plan(c, say) {
    shop();
    const a = await c.use('local_work', {
      task: 'A better shop',
      title: 'A better shop',
      max_hours: 0.3,
      plan: [
        {
          title: 'Count in the total',
          goal: 'Cart.total counts how many of each thing there are.',
          check: 'node test/total.js',
          fails_first: true
        },
        {
          title: 'Discount',
          goal: 'Cart gets a method discount(percent) that lowers the total by that percentage. More than 100 or less than 0 throws an error with the word percent in it.',
          check: 'node test/discount.js',
          fails_first: true
        },
        {
          title: 'Total on the receipt',
          goal: 'The receipt ends with a line such as "Total: 18".',
          check: 'node test/receipt.js',
          fails_first: true
        }
      ],
      ...ONLY
    });
    say(
      'three steps, each checked and committed',
      /^All 3 steps/.test(a) && ['total', 'discount', 'receipt'].every(ran) && git('log', '--oneline').trim().split('\n').length === 4,
      a,
      { ms: last().ms }
    );
  },
  // Reading, with a fact at the end of a file and one that is not there.
  async proof(c, say) {
    shop();
    put(
      'src/cart.js',
      text('src/cart.js').replace(
        'add(name, count = 1) {',
        'last() { return this.lines[this.lines.length].name; }\n  add(name, count = 1) {'
      )
    );
    const a = await c.use('ready_job', { what: 'review', title: 'Review', ...ONLY });
    say('a planted mistake is found, with its line', /cart\.js:5 /.test(a) && /lines\.length/.test(a), a, { ms: last().ms });
  },
  // Five mistakes of different kinds in one new file, each on a line of its own. How many does a review find, and what does it add that is none?
  async bugs(c, say) {
    shop();
    const lines = [
      "const { priceOf } = require('./prices');",
      '',
      '// Orders of one day, and what they are worth.',
      'class Orders {',
      '  constructor() { this.list = []; }',
      '  add(order) { this.list.push(order); }',
      '  worth(order) {',
      '    let sum = 0;',
      '    for (let i = 0; i <= order.lines.length; i++) sum += priceOf(order.lines[i].name) * order.lines[i].count;', // 9: one too far
      '    return sum;',
      '  }',
      '  biggest() {',
      '    let best = this.list[0];',
      '    for (const o of this.list) if (this.worth(o) < this.worth(best)) best = o;', // 14: finds the smallest
      '    return best;',
      '  }',
      '  average() {',
      '    return this.list.reduce((n, o) => n + this.worth(o), 0) / this.list.length;', // 18: divides by zero without orders (NaN)
      '  }',
      '  byCustomer(name) {',
      '    return this.list.filter(o => (o.customer = name));', // 21: assigns instead of comparing
      '  }',
      '  async save(store) {',
      '    for (const o of this.list) store.write(o);', // 24: the promise is not awaited
      "    return 'saved';",
      '  }',
      '}',
      'module.exports = { Orders };',
      ''
    ];
    put('src/orders.js', lines.join('\n'));
    const a = await c.use('ready_job', { what: 'review', title: 'Review of planted mistakes', ...ONLY });
    const planted = {
      9: 'one step too far in the loop',
      14: 'biggest finds the smallest',
      18: 'average of no orders',
      21: 'assigns instead of compares',
      24: 'write is not awaited'
    };
    const named = [...new Set([...a.matchAll(/orders\.js:(\d+)/g)].map(m => +m[1]))];
    const found = Object.keys(planted)
      .map(Number)
      .filter(n => named.includes(n));
    const other = named.filter(n => !planted[n]);
    say(
      `a review finds planted mistakes: ${found.length} of 5 (${found.map(n => planted[n]).join('; ') || 'none'}), and names ${other.length} other lines (${other.join(', ') || 'none'})`,
      found.length >= 3,
      a,
      {
        ms: last().ms,
        found: found.length,
        missed: Object.keys(planted)
          .map(Number)
          .filter(n => !found.includes(n)),
        other
      }
    );
  },
  async form(c, say) {
    shop();
    const a = await c.job('List the products and their prices.', {
      files: ['src/prices.js'],
      form: {
        type: 'object',
        properties: {
          products: {
            type: 'array',
            items: { type: 'object', properties: { name: { type: 'string' }, price: { type: 'number' } }, required: ['name', 'price'] }
          }
        },
        required: ['products']
      },
      ...ONLY
    });
    say(
      'valid data in the form',
      /\{"products":\[\{"name":"apple","price":3\},\{"name":"pear","price":4\},\{"name":"melon","price":12\}\]\}/.test(a),
      a,
      { ms: last().ms }
    );
  },
  async ready(c, say) {
    shop();
    put('src/receipt.js', text('src/receipt.js').replace(".join('\\n');", ".join('\\n') + '\\nTotal: ' + cart.total();"));
    const a = await c.use('ready_job', { what: 'commit_message', ...ONLY }),
      line = a.split('\n\n')[1]?.split('\n')[0] || '';
    say('a commit message about the total', /total/i.test(line) && line.length <= 90, a, { ms: last().ms });
  },
  async join(c, say) {
    for (const [i, n] of ['Ada', 'Bo', 'Cy'].entries())
      put(
        `team/${i}.md`,
        Array.from({ length: 700 }, (_, k) => `- note ${k}: nothing special in week ${k % 52}`).join('\n') +
          `\n- ${n} has key number ${i + 4}.\n`
      );
    const a = await c.job('Who has which key? One line for each person.', { files: ['team/*.md'], ...ONLY });
    say('three parts become one answer', /Joined from \d parts/.test(a) && /Ada.*4/.test(a) && /Bo.*5/.test(a) && /Cy.*6/.test(a), a, {
      ms: last().ms
    });
  },
  async read(c, say) {
    put(
      'notes/log.md',
      Array.from(
        { length: 220 },
        (_, i) => `- ${i + 1} March: ${['stock counted', 'two orders sent', 'shelf repaired', 'nothing happened'][i % 4]}`
      ).join('\n') + '\n- The spare key is with Maren.\n'
    );
    const a = await c.job('Who has the spare key? And what is the name of the owner of the shop? Answer in one short line each.', {
      files: ['notes/log.md']
    });
    say('finds a fact, and does not make one up', /Maren/.test(a) && /not|unknown|n't/i.test(a), a);
  },
  async thinking(c, say) {
    const names = (await (await fetch('http://127.0.0.1:11434/api/tags')).json()).models
      .map(m => m.name)
      .filter(n => !process.env.REMAI_ONLY || n.includes(process.env.REMAI_ONLY));
    for (const model of names)
      for (const [think, more] of [
        [false, {}],
        ['low', {}],
        ['high', { think_limit: 400 }]
      ]) {
        const a = await c.job(
            'A bat and a ball cost 1.10 together. The bat costs 1.00 more than the ball. What does the ball cost? Answer with the amount only.',
            { model, think, ...more }
          ),
          s = last();
        say(
          `${model}, think ${think}${more.think_limit ? `, limit ${more.think_limit}` : ''}`,
          /0?[.,]05|5 cent/.test(a.split('Local work')[0]),
          a,
          { sent: request(s.reply).think, thought: s.stats?.thinking, enough: s.enough, ms: s.ms }
        );
      }
  },
  // Every byte outside the change has to stay.
  async bytes(c, say) {
    const latin = Buffer.from('// Pris p\xe5 sm\xf8r\r\nconst price = 10;\r\nconst unit = "kr";\n', 'latin1');
    put('src/price.js', latin);
    const a = await c.edit('Change the price from 10 to 12. Leave everything else.', { files: ['src/price.js'] }),
      now = fs.readFileSync(path.join(project, 'src/price.js'));
    say('one number changed, every other byte kept', now.equals(Buffer.from(latin.toString('latin1').replace('10', '12'), 'latin1')), a);
    undo(path.join(data, 'undo', records()[0].id + '.json'));
    say('undo gives the same bytes back', fs.readFileSync(path.join(project, 'src/price.js')).equals(latin), 'undone');
  },
  async check(c, say, again = '') {
    const projects = new Projects(data);
    if (!projects.list().length) projects.add(project);
    const cmd = 'node test/cart.test.js';
    projects.setCheck(projects.list()[0].id, cmd, 'yes', 'you');
    put(
      'src/cart.js',
      '// The cart of the shop. Prices are in whole \u00f8re.\nfunction total(items) {\n  let sum = 0;\n  for (const i of items) sum += i.price;\n  return sum;\n}\nfunction discount(sum, percent) {\n  return sum - sum * percent;\n}\nmodule.exports = { total, discount };\n'
    );
    put(
      'test/cart.test.js',
      "const assert = require('assert');\nconst { total, discount, cheapest } = require('../src/cart');\nassert.equal(total([{ price: 100, count: 3 }, { price: 50 }]), 350, 'count, which is 1 when it is missing');\nassert.equal(discount(1000, 15), 850);\nassert.equal(discount(999, 10), 899, 'rounded to whole ore');\nassert.deepEqual(cheapest([{ price: 5 }, { price: 2 }, { price: 9 }]), { price: 2 });\nassert.equal(cheapest([]), null);\nconsole.log('all good');\n"
    );
    const task =
      'Make the test in test/cart.test.js pass. total has to use count, which is 1 when it is missing. discount takes whole percent and rounds to a whole number. Add and export cheapest, which returns the item with the lowest price, or null for an empty list.';
    if (!again) {
      const no = await c.edit(task, { files: ['src/cart.js', 'test/cart.test.js'], check: cmd });
      say('a checked job may not change the test', /^ERROR.*decides whether/.test(no), no);
      const ask = await c.edit(task, { files: ['src/cart.js'], check: 'npm test' });
      say('a new command is put to the user', /not allowed here yet/.test(ask), ask);
    }
    const a = await c.edit(task, { files: ['src/cart.js'], look_at: ['test/cart.test.js'], check: cmd, fails_first: true }),
      s = last();
    say('the test failed first and passes now', /passed\. It failed before/.test(a), a, {
      fixes: s.check?.fixes,
      doubts: s.doubts,
      ms: s.ms,
      options: request(s.reply).options
    });
  },
  // A bug the model has to find with only the message of the test to go by.
  async repair(c, say) {
    const projects = new Projects(data);
    if (!projects.list().length) projects.add(project);
    projects.setCheck(projects.list()[0].id, 'node test/dates.test.js', 'yes', 'you');
    put(
      'src/dates.js',
      "function daysBetween(a, b) {\n  return Math.floor((new Date(b) - new Date(a)) / 86400000);\n}\nfunction weekday(d) {\n  return ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'][new Date(d).getDay()];\n}\nmodule.exports = { daysBetween, weekday };\n"
    );
    put(
      'test/dates.test.js',
      "const assert = require('assert');\nconst { daysBetween, weekday } = require('../src/dates');\nassert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);\nassert.equal(daysBetween('2026-01-31', '2026-01-01'), 30, 'never negative');\nassert.equal(weekday('2026-12-28T12:00:00'), 'mon');\nassert.equal(weekday('2026-12-27T12:00:00'), 'sun');\n"
    );
    const a = await c.edit('node test/dates.test.js fails. Find out why from the code and repair src/dates.js.', {
        files: ['src/dates.js'],
        look_at: ['test/dates.test.js'],
        check: 'node test/dates.test.js',
        fails_first: true
      }),
      s = last();
    say('repairs code from a failing test', s.check?.ok, a, { fixes: s.check?.fixes, ms: s.ms });
  },
  async rules(c, say) {
    put(
      'docs/HOW.md',
      '# How\n## Money\nMoney is always kept in whole øre, as an integer in a field that ends in Ore, such as priceOre.\n## Other\nNothing.\n'
    );
    put('CLAUDE.md', 'Read docs/HOW.md');
    say('asks for a first draft', /no rules yet.*HOW\.md/s.test(await c.use('project_rules', {})), 'project_rules');
    await c.use('project_rules', {
      add_rules: [
        'Every new function starts with a comment line that begins with "// Why:" and says why it is there.',
        'Never use the word "data" as a name.'
      ],
      add_topics: [{ name: 'Money', file: 'docs/HOW.md', heading: 'Money', when: ['src/invoice*'] }],
      add_limits: ['docs/'],
      why: 'test'
    });
    put('src/invoice.js', 'module.exports = {};\n');
    const a = await c.edit(
        'Add and export a function makeInvoice(name, price) that returns an object with the name of the customer and the price, and a function addFee(invoice, fee) that returns a new invoice with the fee added to the price.',
        { files: ['src/invoice.js'] }
      ),
      now = text('src/invoice.js');
    say('follows a rule for every function', (now.match(/\/\/ Why:/g) || []).length === 2, now);
    say('follows a topic from the documents', /priceOre/.test(now), a);
    say('does not use a forbidden name', !/\bdata\b/.test(now), 'see above');
    say('a limit holds', /^ERROR.*out of reach/.test(await c.edit('Add a line.', { files: ['docs/HOW.md'] })), 'docs/HOW.md');
    await c.use('project_rules', { remove: ['R1', 'R2', 'T3', 'L4'], why: 'test over' });
  },
  async queue(c, say) {
    const two = await open(),
      first = await c.start(LONG);
    await writing(c, first);
    const a = two.job('Say the word blue and nothing else.');
    await nap(1500);
    const list = await two.use('follow_job', {});
    const said = await a,
      r = records(),
      one = r.find(x => x.id.startsWith(first));
    say('a second session waits for its turn', /waiting/.test(list) && /blue/i.test(said) && one.over <= r[0].over, list);
    await two.client.close();
  },
  async closing(c, say) {
    const two = await open(),
      n = await two.start(LONG);
    await writing(c, n);
    await two.client.close();
    const a = await c.use('follow_job', { job: n, action: 'wait' });
    say('goes on when Claude closes', records().find(x => x.id.startsWith(n)).tries === 1 && a.length > 1500, a);
    for (const f of ['one', 'two', 'three'])
      put(`parts/${f}.txt`, `The word of this file is ${f}-apple.\n` + 'Filler line about nothing.\n'.repeat(60));
    const m = await c.start('What is the word of this file? Then describe the rest of the file in about 80 words.', {
      files: ['parts/*.txt'],
      each: true
    });
    await until(() => records().find(x => x.id.startsWith(m)).parts.length >= 1);
    const pid = execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'worker.js.*${m}.*--own' }).ProcessId`
    ])
      .toString()
      .trim();
    execFileSync('taskkill', ['/pid', pid, '/F']);
    const b = await c.use('follow_job', { job: m, action: 'wait' });
    say(
      'goes on where it was cut off',
      /one-apple/.test(b) &&
        /two-apple/.test(b) &&
        /three-apple/.test(b) &&
        /3 of 3/.test(b) &&
        records().find(x => x.id.startsWith(m)).tries === 2,
      b
    );
  },
  async stopping(c, say) {
    const n = await c.start(LONG.replace('500', '3000'));
    await writing(c, n);
    const from = Date.now();
    await c.use('follow_job', { job: n, action: 'stop' });
    const took = Date.now() - from;
    await nap(1500);
    const before = await c.job('Say the word green and nothing else.');
    say('stops, and the next job gets the card', took < 6000 && /green/i.test(before), `stopped in ${took} ms\n${before}`);
  },
  // Four mistakes on purpose, for the model that reviews.
  async review(c, say) {
    put(
      'src/users.js',
      "const db = require('./db');\n\nasync function find(name) {\n  return db.query(\"SELECT * FROM users WHERE name = '\" + name + \"'\");\n}\nfunction average(list) {\n  let sum = 0;\n  for (let i = 0; i <= list.length; i++) sum += list[i].age;\n  return sum / list.length;\n}\nasync function remove(id) {\n  const user = await db.get(id);\n  if (user.role = 'admin') throw new Error('Admins stay');\n  db.delete(id);\n  return true;\n}\nmodule.exports = { find, average, remove };\n"
    );
    for (const think of [false, undefined]) {
      const a = await c.job('Review this file. List real bugs only, one line each with the line number.', {
          files: ['src/users.js'],
          kind: 'audit',
          think
        }),
        hits = [/inject/i, /<=|off.by.one|out of (bounds|range)|undefined/i, /assign|===?/i, /await|promise/i].map(r =>
          r.test(a.split('Local work')[0])
        );
      say(
        `finds planted bugs, ${think === false ? 'without thinking' : 'as it is done now'}: ${hits.filter(Boolean).length} of 4`,
        hits.every(Boolean),
        a,
        { ms: last().ms }
      );
    }
  },
  // A picture of an interface. It needs shots of tests/real-aware.js.
  async picture(c, say) {
    const shot = fs.readdirSync(path.join(__dirname, 'shots')).find(f => /^real-app-.*\.png$/.test(f));
    fs.copyFileSync(path.join(__dirname, 'shots', shot), path.join(project, 'app.png'));
    const a = await c.job(
      'This is a screenshot. What small app is open on the right, and which text is on the button that clears it? One line.',
      { pictures: ['app.png'], ...ONLY }
    );
    say('reads a screenshot', /calculator/i.test(a) && /\bA?C\b/.test(a), a, { ms: last().ms, model: last().model });
  },
  async web(c, say) {
    const a = await c.use('local_web', {
      task: 'Which year was the first public release of Git, and who wrote it? Two lines, with the source.',
      title: 'Git',
      ...ONLY
    });
    say('answers from pages it opened', /2005/.test(a) && /Torvalds/.test(a) && /https:\/\//.test(a) && !/NEVER OPENED/i.test(a), a, {
      ms: last().ms
    });
  },
  // Files that need more memory than usual, with a fact in the middle.
  async memory(c, say) {
    put(
      'notes/big.md',
      Array.from({ length: 1900 }, (_, i) =>
        i === 900
          ? '- The gate code is 7319.'
          : `- ${i}: ${['stock counted', 'two orders sent', 'shelf repaired', 'nothing happened'][i % 4]} in week ${i % 52}`
      ).join('\n')
    );
    const a = await c.job('What is the gate code? Only the number.', { files: ['notes/big.md'], ...ONLY }),
      s = last();
    say('takes more memory by itself and finds the fact', /7319/.test(a), a, { memory: s.memory, ms: s.ms, read: s.read });
  },
  // Work so long that the earlier part has to be summed up, and a fact from the start is still needed at the end.
  async long(c, say) {
    shop();
    for (let i = 1; i <= 9; i++)
      put(
        `log/${i}.md`,
        Array.from(
          { length: 330 },
          (_, k) =>
            `- ${i}.${k}: ${['stock counted', 'two orders sent', 'shelf repaired', 'nothing happened'][(i + k) % 4]} in week ${k % 52}`
        ).join('\n') +
          `\n- The word of file ${i} is ${['plum', 'cherry', 'fig', 'lime', 'kiwi', 'peach', 'grape', 'mango', 'olive'][i - 1]}.\n`
      );
    const a = await c.use('local_search', {
        task: 'Every file log/1.md to log/9.md ends with a line that gives its word. Read the last lines of every file, one after the other, and list the nine words in order.',
        title: 'Nine words',
        ...ONLY
      }),
      n = ['plum', 'cherry', 'fig', 'lime', 'kiwi', 'peach', 'grape', 'mango', 'olive'].filter(w => a.includes(w)).length;
    say(`${n} of 9 facts after long work`, n === 9, a, { ms: last().ms, read: last().read });
  },
  // One model plans, another writes, against the same goal without a plan.
  async planwith(c, say) {
    shop();
    const a = await c.use('local_work', {
      task: 'Cart gets a method discount(percent) that lowers the total by that percentage. More than 100 or less than 0 throws an error with the word percent in it. The total has to count how many of each thing there are.',
      title: 'Discount',
      check: 'node test/discount.js',
      fails_first: true,
      max_hours: 0.3,
      model: mine.jobModel,
      plan_with: mine.auditModel
    });
    say('one plans, another writes', /^Done/.test(a) && ran('discount'), a, { ms: last().ms });
  },
  // The quicker model tries first. When it fails the usual one takes over.
  async smaller(c, say) {
    shop();
    const f = path.join(data, 'settings.json'),
      s = JSON.parse(fs.readFileSync(f));
    fs.writeFileSync(f, JSON.stringify({ ...s, first: { code: mine.jobModel } }));
    try {
      const a = await c.edit('The total of a cart has to count how many of each thing there are.', {
        files: ['src/cart.js'],
        look_at: ['test/total.js'],
        check: 'node test/total.js',
        fails_first: true
      });
      say('the smaller model tries first', ran('total'), a, { by: last().model, small: last().small, ms: last().ms });
    } finally {
      fs.writeFileSync(f, JSON.stringify(s));
    }
  },
  // What a job costs when what it shares with the one before is read again or not.
  async again(c, say) {
    put(
      'shared/base.md',
      Array.from(
        { length: 500 },
        (_, i) => `- rule ${i}: ${['count the stock', 'send two orders', 'repair the shelf'][i % 3]} in week ${i % 52}`
      ).join('\n')
    );
    for (const n of ['a', 'b', 'c']) put(`shared/${n}.md`, `The word is ${n}${n}${n}.\n`);
    const a = await c.job('What is the word? Only the word.', {
        files: ['shared/a.md', 'shared/b.md', 'shared/c.md'],
        look_at: ['shared/base.md'],
        each: true,
        ...ONLY
      }),
      chatOf = chat(records()[0].id),
      t = chatOf.messages.filter(m => m.role === 'assistant').map(m => m.stats?.promptMs ?? m.stats?.firstMs);
    say('the shared part is read once', /aaa/.test(a) && /ccc/.test(a), a, {
      readingMs: t,
      stats: Object.keys(chatOf.messages.at(-1).stats || {})
    });
  },
  // The same three changes without and with what lib/lazy.js tells a model that writes code (docs/LAZY.md).
  // It counts the lines that were added, the time, and whether the test passed, twice each.
  async lazy(c, say) {
    const projects = new Projects(data);
    if (!projects.list().length) projects.add(project);
    const set = on => fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ ...mine, lazy: on }));
    const tasks = [
      {
        name: 'slug',
        file: 'src/text.js',
        code: "// Words as the shop shows and compares them.\nconst plain = s => String(s).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().trim();\nconst same = (a, b) => plain(a) === plain(b);\nmodule.exports = { plain, same };\n",
        test: "const assert = require('assert');\nconst { slug } = require('../src/text');\nassert.equal(slug('  Cr\u00e8me Br\u00fbl\u00e9e  \u00e0 la carte '), 'creme-brulee-a-la-carte');\nassert.equal(slug('A  b---c!'), 'a-b-c');\nassert.equal(slug(''), '');\nconsole.log('ok');\n",
        task: 'Add and export slug(title) in src/text.js. It turns a title into the part of an address: lower case, without accents, words joined by one dash, nothing but letters, digits and dashes, no dash at the ends.',
        lazy: now => /plain\(/.test(now.split('const same')[1] || '')
      },
      {
        name: 'retry',
        file: 'src/prices.js',
        code: "// Prices come from the supplier, who is sometimes away for a moment.\nasync function fetchPrice(get, id) {\n  const r = await get('/price/' + id);\n  return r.ore;\n}\nmodule.exports = { fetchPrice };\n",
        test: "const assert = require('assert');\nconst { fetchPrice } = require('../src/prices');\n(async () => {\n  let n = 0;\n  const twice = async () => { if (++n < 3) throw new Error('away'); return { ore: 500 }; };\n  assert.equal(await fetchPrice(twice, 1), 500);\n  assert.equal(n, 3);\n  n = 0;\n  const never = async () => { n++; throw new Error('away'); };\n  await assert.rejects(() => fetchPrice(never, 1), /away/);\n  assert.equal(n, 3);\n  console.log('ok');\n})().catch(e => { console.error(e); process.exit(1); });\n",
        task: 'fetchPrice in src/prices.js should try again when the supplier does not answer. Three tries in all, then the error is passed on.',
        lazy: now => !/delay|backoff|setTimeout|options|retries\s*=/.test(now)
      },
      {
        name: 'cart',
        file: 'src/cart.js',
        code: '// The cart of the shop. Prices are in whole \u00f8re.\nfunction total(items) {\n  let sum = 0;\n  for (const i of items) sum += i.price;\n  return sum;\n}\nmodule.exports = { total };\n',
        test: "const assert = require('assert');\nconst { total, cheapest } = require('../src/cart');\nassert.equal(total([{ price: 100, count: 3 }, { price: 50 }]), 350);\nassert.equal(cheapest([{ price: 5 }, { price: 2 }, { price: 9 }]).price, 2);\nassert.equal(cheapest([]), undefined);\nconsole.log('ok');\n",
        task: 'In src/cart.js, total has to use count, which is 1 when it is missing. Add and export cheapest, which returns the item with the lowest price, or undefined for an empty list.',
        lazy: now => !/class |validate|typeof/.test(now)
      }
    ];
    // A wish that is not exact, which is where a model builds more than was asked for.
    tasks.push({
      name: 'tool',
      file: 'tools/todo.js',
      fresh: true,
      code: '',
      test: "const { execFileSync } = require('child_process');\nconst fs = require('fs');\nfs.rmSync('todo.json', { force: true });\nconst run = (...a) => String(execFileSync('node', ['tools/todo.js', ...a]));\nrun('add', 'buy milk');\nrun('add', 'call Anna');\nconst out = run('list');\nif (!/buy milk/.test(out) || !/call Anna/.test(out)) throw new Error(out);\nfs.rmSync('todo.json', { force: true });\nconsole.log('ok');\n",
      task: 'Make a small command-line tool in tools/todo.js for a list of things to do. "node tools/todo.js add <text>" adds one and "node tools/todo.js list" shows them. It keeps them in todo.json in the folder it is run in.',
      lazy: now => !/commander|yargs|class |--help|priority|due/i.test(now)
    });
    const sum = { plain: { lines: 0, ms: 0, passed: 0, small: 0 }, lazy: { lines: 0, ms: 0, passed: 0, small: 0 } },
      rows = [];
    for (const how of ['plain', 'lazy', 'plain', 'lazy', 'plain', 'lazy']) {
      set(how === 'lazy');
      for (const t of tasks) {
        const cmd = `node test/${t.name}.test.js`;
        projects.setCheck(projects.list()[0].id, cmd, 'yes', 'you');
        if (t.fresh) fs.rmSync(path.join(project, t.file), { force: true });
        else put(t.file, t.code);
        put(`test/${t.name}.test.js`, t.test);
        const a = await c.edit(t.task, {
            ...(t.fresh ? { new_files: [t.file] } : { files: [t.file] }),
            look_at: [`test/${t.name}.test.js`],
            check: cmd,
            fails_first: true
          }),
          s = last(),
          now = fs.existsSync(path.join(project, t.file)) ? text(t.file) : '';
        let passed = false;
        try {
          execFileSync('node', [`test/${t.name}.test.js`], { cwd: project, stdio: 'pipe' });
          passed = true;
        } catch {
          /* it did not pass */
        }
        const lines = now.split('\n').filter(l => l.trim()).length - t.code.split('\n').filter(l => l.trim()).length,
          small = t.lazy(now);
        sum[how].lines += lines;
        sum[how].ms += s.ms || 0;
        sum[how].passed += +passed;
        sum[how].small += +small;
        rows.push({ how, task: t.name, lines, ms: s.ms, passed, small, fixes: s.check?.fixes, code: now, said: a.slice(-300) });
      }
    }
    set(true);
    fs.writeFileSync(path.join(__dirname, 'shots', 'real-lazy.json'), JSON.stringify(rows, null, 1));
    say(
      `twelve changes each: ${sum.plain.lines} lines added without the rules and ${sum.lazy.lines} with them`,
      sum.lazy.passed >= sum.plain.passed,
      JSON.stringify(rows.map(({ code, said, ...r }) => r)),
      sum
    );
  },
  // The same small changes with the maker's temperature and with RemAI's for code.
  async heat(c, say) {
    const model = mine.codeModel || mine.jobModel,
      set = t => {
        const s = JSON.parse(fs.readFileSync(path.join(data, 'settings.json')));
        s.tuning = t == null ? {} : { [model]: { temperature: t } };
        fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify(s));
      };
    for (const t of [1, 0.7]) {
      let good = 0;
      const n = 5,
        bad = [];
      set(t);
      for (let i = 0; i < n; i++) {
        put(
          'src/list.js',
          'function group(list, key) {\n  const out = {};\n  for (const x of list) (out[x[key]] = out[x[key]] || []).push(x);\n  return out;\n}\nfunction unique(list) {\n  return list.filter((x, i) => list.indexOf(x) === i);\n}\nmodule.exports = { group, unique };\n'
        );
        await c.edit(
          'Let group also take a function as key, which is called with the item. Add and export chunk(list, size), which splits a list into lists of at most size items and throws a RangeError when size is not a whole number above 0.',
          { files: ['src/list.js'], ...(model ? { model } : {}) }
        );
        try {
          execFileSync(
            process.execPath,
            [
              '-e',
              "const a=require('assert'),l=require('./src/list');a.deepEqual(l.group([1,2,3],x=>x%2?'o':'e'),{o:[1,3],e:[2]});a.deepEqual(l.group([{k:1}],'k'),{1:[{k:1}]});a.deepEqual(l.chunk([1,2,3],2),[[1,2],[3]]);for(const s of [0,-1,1.5,'2',NaN])a.throws(()=>l.chunk([1],s),RangeError);a.deepEqual(l.unique([1,1]),[1])"
            ],
            { cwd: project, stdio: 'pipe' }
          );
          if (last().answers === 1) good++;
          else bad.push('second try');
        } catch (e) {
          bad.push(
            String(e.stderr)
              .split('\n')
              .find(l => /Error/.test(l))
          );
        }
      }
      say(`temperature ${t}: ${good} of ${n} right at once`, good === n, bad.join('\n') || 'all right');
    }
    set(null);
  }
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PARTS),
    file = path.join(__dirname, 'shots', 'real-jobs.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const c = await open();
  let part;
  const say = (what, ok, out, more) => {
    let all = [];
    try {
      all = JSON.parse(fs.readFileSync(file));
    } catch {
      /* the first */
    }
    all.push({ at: new Date().toISOString(), part, what, ok: !!ok, out: String(out).slice(0, 3000), ...more });
    fs.writeFileSync(file, JSON.stringify(all, null, 1));
    console.log(`${ok ? 'yes' : 'NO '} ${part}: ${what}${more ? ' ' + JSON.stringify(more) : ''}`);
  };
  for (part of names) {
    const from = Date.now();
    try {
      await PARTS[part](c, say);
    } catch (e) {
      say('broke off', false, e.stack);
    }
    console.log(`    ${part} took ${Math.round((Date.now() - from) / 1000)} s`);
  }
  await c.client.close();
  await nap(500);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  process.exit(0);
})();
