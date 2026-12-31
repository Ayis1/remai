# The least code that does the task

Every local model that writes code is told these rules, with a job that edits files and with a goal that changes them. They are in `lib/lazy.js`. They are a short form of Ponytail by DietrichGebert (https://github.com/DietrichGebert/ponytail, MIT licence, see the end of this page), put in the words RemAI uses.

- Write the least new code that does the whole task. Before you write, find every place the change must reach: callers, tests and exports.
- Do not build what nobody asked for: no options, wrappers, helpers or code for later. Use what this project already has, then the standard library, then a dependency that is installed. Never add a dependency for a few lines.
- Keep the structure and the style of the code around your change. A short change wins, but not a line that has to be decoded.
- Comment only a why that the code cannot show, in one line.
- Fix a bug at its cause, once, in the code that is shared.
- Never cut checks of input from outside, error handling that prevents loss of data, security, or anything that was asked for.

Ponytail's own text is longer. Its levels, its closing line about what was skipped and its part about reviews are left out.

## In a chat

Ponytail's own skills come along with RemAI, unchanged, in `extras/ponytail`: `/ponytail`, `/ponytail-review`, `/ponytail-audit` and `/ponytail-debt`. `/ponytail-help` was written for RemAI. `/ponytail-task-to-pr` is left out, because it commits, pushes and writes on GitHub, which a local model may never do here. The switch for jobs is in the Settings of the Queue.

## How it was tried

`REMAI_MODEL=gemma4:12b node tests/real-jobs.js lazy` gives four small changes without and with the rules, three times each, and counts the lines that were added. `"lazy": false` in `settings.json` leaves the rules out.

On 31 Dec 2026 with gemma4:12b: all 24 changes passed their test. Three changes that were described exactly came out the same size both ways. The one that was described loosely, a small tool for a list of things to do, took 73 lines in all without the rules and 49 with them. The rules add about 180 tokens to what a job reads. Not tried with the bigger models, and not with work on a real project.

## Licence of Ponytail

MIT License. Copyright (c) 2026 DietrichGebert.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
