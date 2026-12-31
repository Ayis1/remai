# Working on RemAI

RemAI runs models on this PC, takes work from Claude or starts it itself, and works together with Claude Code and Claude Desktop. Work that Claude hands over comes first, chats second. Keep it simple: the core before extras.

## Where to work

The folder `Documents/Projects/remai` is live. Claude's connector (`bridge/server.js`), the worker of Claude's jobs and the hook (`bridge/hear.js`) run straight from it, in every project that uses RemAI. The app runs the build in `dist/next`.

- Never edit files in the live folder. Work in `work-copy/`, a git worktree on the branch `work`, and push with `git push origin work:main`.
- The live folder changes only by `npm run update`, which pulls, builds and swaps in one step. So the folder and the app are always the same commit.
- `work-copy/` has its own `node_modules`. After a change to `package-lock.json`, run `npm ci` there.
- Scripts that use `lib/projects.js` outside the app set `REMAI_CLAUDE_HOME` first, or they write into the real `~/.claude.json`.

## Before a push

- `npm run check`: the linter, the types and the tests that open no window, about three minutes.
- The suites that touch what you changed: `npm test jobs bridge`. All of them (`npm test`) run on GitHub after the push. Do not run all of them here while the user games.
- Tests whose name starts with `real` use real models. Run them only when nothing else uses Ollama, and write the result into `docs/PROVEN.md`.
- The version is `1.2.3`. The last part counts by itself. A new feature raises the middle part in `package.json`, a big change the first, and the last part starts again at 0.
- A change that adds a feature or lifts a limit updates `docs/FEATURES.md`. A change to the layout, the tests or the tools of Claude updates `docs/INSIDE.md`. The two skills in `skills/` say what the app really does.

## Installing

- `npm run update` in the live folder, when the work is tested and pushed. It installs only a commit whose tests passed on GitHub. The Update row in the app does the same.
- Look first whether a chat, a job or a fitting is running, and wait for it. Do not restart Ollama.
- Sessions of Claude that are open keep the old connector until they are started again. The page of a project says so.

## The code

- Plain JavaScript in `main.js`, `lib/` and `bridge/`, checked by `tsc` where a file starts with `// @ts-check`. The shapes that cross programs or stay on disk are in `lib/types.d.ts`. React and strict TypeScript in `app/`.
- One statement a line, lines up to 140 characters. Prettier formats, ESLint finds what is unused.
- A file that several programs change is changed with `change()` from `lib/files.js`, which locks it. Faults that matter go to `lib/log.js`, not into an empty `catch`.
- Everything that reads Claude Code's own files is in `lib/claudefiles.js`.
- Rules for tools are code in `lib/toolbox.js`, never only a prompt.

## The look

- What is used more than once is a token or a component. A token never contains a token. `tests/look.js` checks it, and every component has a story.
- For a change to looks or wording, show two or three choices in Storybook first (`npm run storybook`), and build the one that is picked.
- Check a new CSS class name against `app/style.css` and `app/components.css`.

## Words

Text in the app, in the documents and in commit messages uses plain, short sentences. A commit message says what changed for the user. No attribution lines.
