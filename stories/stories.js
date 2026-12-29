// The stories: each component in every state it has, made with the same functions the app uses.
// A new component gets a story here. tests/look.js opens this page and says which one is missing.
const no = () => {}, show = (...nodes) => { const d = el('div', 'show'); d.append(...nodes); return d; };
const rulesOf = file => [...document.styleSheets].find(s => s.href.endsWith(file)).cssRules;
const tokens = [...rulesOf('tokens.css')].flatMap(r => [...r.style || []].filter(n => n.startsWith('--'))), kinds = like => [...new Set(tokens)].filter(n => like.test(n));
const sample = (name, node) => { const s = el('div', 'sample'); s.append(el('small', '', name), node); return s; };
const styled = (tag, cls, text, set) => { const n = el(tag, cls, text); Object.assign(n.style, set); return n; };

const STORIES = {
  Tokens: [
    ['Colours', '', 'One value each for light and for dark. A token never uses another token.', () => show(...kinds(/^--(canvas|surface|sunken|raised|line|text|soft|accent|on-accent|good|bad|warn|glow|veil|edge|code-|chart|shade|paper)/).filter(n => n !== '--accent').concat('--accent').map(n => { const s = el('span', 'swatch'); s.append(styled('i', '', '', { background: `var(${n})` }), n); return s; }))],
    ['Letters', '', 'Nine sizes and three weights.', () => show(...kinds(/^--size/).map(n => sample(n, styled('span', '', 'Models on this PC', { fontSize: `var(${n})`, lineHeight: 1.2 }))), ...kinds(/^--weight/).map(n => sample(n, styled('span', '', 'Models on this PC', { fontWeight: `var(${n})` }))))],
    ['Room', '', 'Every gap, padding and margin is one of these.', () => show(...kinds(/^--space/).map(n => sample(n, styled('i', '', '', { width: `var(${n})` }))))],
    ['Corners', '', 'Small things have small corners.', () => show(...kinds(/^--(corner|round)/).map(n => { const s = el('span', 'swatch'); s.append(styled('i', '', '', { borderRadius: `var(${n})` }), n); return s; }))]
  ],
  'What can be pressed': [
    ['Buttons', 'primary, edged, button', 'One primary button in a place, for what one most likely wants. Chips for everything beside it.', () => show(primary('Start', no, { pic: 'play' }), edged('Cancel', no), button('Change key', no, { cls: 'btn plain' }), button('Try again', no, { pic: 'retry' }), primary('Not yet', no, { disabled: true }))],
    ['A link in the text', 'link', 'For going somewhere, or for something small.', () => show(link('Choose another model', no))],
    ['Icon buttons', 'iconButton', 'Always with words for the tooltip and for who cannot see it.', () => show(...['edit', 'copy', 'trash', 'close', 'sliders'].map(k => iconButton(k, k, no)))],
    ['Press twice', 'twice, removeButton', 'What takes something away asks once more, in the same spot.', () => show(removeButton('Remove it', no), twice(button('Remove from the list', null, { pic: 'trash' }), no, 'Remove? Jobs are kept'))],
    ['On or off', 'toggle', '', () => show(toggle(true, 'On', no), toggle(false, 'Off', no))],
    ['Pick several', 'pressed', '', () => show(pressed('Monday', true, no), pressed('Tuesday', false, no))],
    ['One of a few', 'segment', '', () => show(segment('When', [['now', 'Once, now'], ['often', 'Repeat']], 'now', no))],
    ['At work', 'working', 'A pressed button says what it is doing.', () => { const a = primary('Connect Claude'), b = button('Stop'); working(a, 'Connecting'); working(b, 'Stopping'); return show(a, b); }],
    ['Where one is', 'crumbs, here', '', () => show(crumbs([['Work', no], ['MMO', no]], 'Combat'))],
    ['Menu', 'menuItem', 'With a picture, with a line below, or as a choice with a tick.', () => { const m = el('div', 'menu'); m.append(menuItem('Rename', no, { pic: 'rename' }), menuItem('Every project', no, { on: true }), menuItem('MMO', no, { on: false, under: 'C:/Projects/MMO' }), el('hr'), menuItem('Delete', no, { pic: 'trash', cls: 'bad' })); return show(m); }],
    ['A row of buttons', 'answers', '', () => show(answers(primary('Allow', no), edged('No', no)))]
  ],
  'What is filled in': [
    ['Text', 'textField', 'On a card, on the background, and low in a row of settings.', () => show(textField('A', { place: 'Name', value: 'explain' }), textField('B', { place: 'On the background', raised: true }), textField('C', { place: 'Low', small: true }), textField('D', { place: 'More lines', rows: 3 }))],
    ['Dropdown', 'dropdown', '', () => show(dropdown('Model', [['', 'Default'], ['a', 'gemma4:12b'], ['b', 'Not tested yet', true]], '', no))],
    ['With a name', 'labelled', '', () => show(labelled('Heading', 'The part under this heading is given to the model', textField('', { place: 'How damage works' })))],
    ['Search', 'searchField', '', () => show(searchField('Search', 'Search all models', '', false, no), searchField('Search', '', 'coder', true, no))],
    ['Add a line', 'addLine', '', () => show(addLine('Add a rule', no))]
  ],
  'What is shown': [
    ['Entry', 'entry, cut', 'A thing in a list, and what can be done with it.', () => show(entry('blender', ['http://localhost:9876', cut('A long line is cut, and stands in full in the tooltip. '.repeat(4))], removeButton('Remove', no), toggle(true, 'blender', no)))],
    ['Settings', 'settingRow, fold', 'Rows in one card. What needs more room folds out.', () => { const s = el('div', 'settings'); s.append(settingRow('RemAI may change files here', 'You see every change and can undo it.', toggle(true, 'x', no)), settingRow('Name', 'Optional.', textField('Name', { small: true })), fold('Checks', 'npm test may run after a change', true, no, addLine('Add a command', no)), fold('Project rules', 'None yet', false, no)); return show(s); }],
    ['It asks for something', 'askNote', '', () => show(askNote('Claude asks to run a check here', [el('code', '', 'npm test'), 'It runs after a model changed files.'], edged('No', no), primary('Allow', no)))],
    ['Tags', 'tag', '', () => show(tag('Backup'), tag('Waiting', 'soon'), tag('Fitted', 'good', 'check'), tag('Customised', 'own', 'sliders'), tag('Being fitted', 'fits-now', 'cpu'))],
    ['How it went', 'mark', 'Not begun, at work, done, did not work.', () => show(mark(), mark('running'), mark('done'), mark('failed'))],
    ['How far', 'bar', '', () => show(bar('How far', 2, 5))],
    ['How much is used', 'usage', 'With a line at the most it may be, and red beyond it.', () => show(usage([{ name: '5 hours', used: 42 }, { name: 'This week', used: 93 }], 90))],
    ['At work', 'alive, waitLine', '', () => show(alive(), waitLine('Reading src/cart.js'))],
    ['Code', 'codeBox', '', () => { const t = 'const total = lines.reduce((sum, l) => sum + l.price * l.count, 0); // 18'; return show(codeBox('js', t, hljs.highlight(t, { language: 'js' }).value), el('pre', '', 'ok - 28 test groups')); }],
    ['Still coming', 'loadingCards', '', () => show(loadingCards('Looking for connectors', 1))],
    ['Nothing here', 'emptyState', 'Says why, and what one can do.', () => show(emptyState('folder', 'No work here yet', 'Start a chat, or ask Claude to hand something over.', [['New chat', 'chat', no]]))],
    ['Keys', 'keys', '', () => show(keys('Ctrl K'))],
    ['Pictures', 'icon', '', () => show(...Object.keys(ICONS).map(k => { const s = el('span', 'swatch'); s.append(icon(k), k); return s; }))]
  ],
  Windows: [
    ['Window', 'openWindow, windowHead, closesOutside', 'A press outside or Esc closes it.', () => show(button('Open one', () => { const body = el('div', 'scroll'), foot = el('footer'); body.append(entry('In the window', 'This part scrolls')); foot.append(el('p', 'quiet', 'A foot that stays in sight.'), primary('Fine', () => $w.close())); openWindow($w, 'A window', 'With a line below its name', body, foot); }))]
  ]
};
const $w = closesOutside(document.getElementById('window')), index = document.getElementById('index'), page = document.getElementById('stories');
const theme = segment('Theme', [['light', 'Light'], ['dark', 'Dark']], 'light', t => { document.documentElement.dataset.theme = t; [...theme.children].forEach((b, i) => b.setAttribute('aria-selected', t === ['light', 'dark'][i])); });
index.append(el('h1', '', 'RemAI'), theme);
for (const [part, list] of Object.entries(STORIES)) {
  index.append(el('h2', '', part));
  for (const [name, made, about, draw] of list) {
    const s = el('section', 'story'), a = el('a', '', name); s.id = name.replace(/\W+/g, '-').toLowerCase(); a.href = '#' + s.id; index.append(a);
    s.append(el('h3', '', name)); if (made) s.append(el('code', '', made)); s.append(el('p', '', about), draw()); page.append(s);
  }
}
