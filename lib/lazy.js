// @ts-check
// What every local model is told when it writes code: the least code that does the whole task.
// A short form of Ponytail by DietrichGebert (MIT licence), see docs/LAZY.md, which also says how it was tried.
const LAZY = [
  'How to write code here:',
  '- Write the least new code that does the whole task. Before you write, find every place the change must reach: callers, tests and exports.',
  '- Do not build what nobody asked for: no options, wrappers, helpers or code for later. Use what this project already has, then the standard library, then a dependency that is installed. Never add a dependency for a few lines.',
  '- Keep the structure and the style of the code around your change. A short change wins, but not a line that has to be decoded.',
  '- Comment only a why that the code cannot show, in one line.',
  '- Fix a bug at its cause, once, in the code that is shared.',
  '- Never cut checks of input from outside, error handling that prevents loss of data, security, or anything that was asked for.'
].join('\n');
/** `lazy: false` in the settings leaves it out, which the real test uses to compare. @param {{ lazy?: boolean }} [settings] */
const lazy = settings => (settings?.lazy === false ? '' : LAZY);
module.exports = { LAZY, lazy };
