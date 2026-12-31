# How RemAI is built

## Running, building and testing

- `npm start` builds the interface and runs it from source. `npm run build` makes `dist/RemAI-win32-x64/RemAI.exe`, which the shortcuts open. Close RemAI before building.
- `npm run update` does all of it in one step: it waits until no job or chat uses the model, fetches the newest version, builds it, closes RemAI, swaps the two and opens it again. The version before stays in `dist/old`. Add `-- --here` to build what is in this folder. A Claude session that is already open keeps the old connector until it is restarted.
- `npm run update` installs only a version whose tests passed on GitHub. `-- --untested` installs it anyway.
- The folder of the code is live: Claude's connector, the workers of its jobs and the hook run straight from it. So changes are made in `work-copy/`, a second checkout inside it, and reach the folder only through `npm run update`. `CLAUDE.md` has the rules.
- `npm run check` runs the linter, the types and the tests that open no window, in about three minutes. `npm run format` formats the plain JavaScript.
- `npm test` runs all tests, eight at a time, in two to three minutes, and `npm test ui bridge` only those. GitHub runs the check and then all of them after every push (`.github/workflows/test.yml`). A test whose wait ran out gets one more try, and the line says so. They check the whole interface against a stand-in for Ollama. `npm run test:real` is a short run with real models, and `node tests/real-jobs.js` gives them jobs the way Claude does and writes down every answer. Run those only while nothing else uses Ollama. Both use a throwaway data folder and accept the path of a built `RemAI.exe`.
- Data is in `%APPDATA%\RemAI`: `conversations`, `traces` (one recording per reply, removed after 14 days for a job and 60 for a chat), `totals.json`, and `log.txt`, where the app, the connector, the workers and the hook write what went wrong, each line with its program and commit.
- The name RemAI at the top left shows on hover which commit the app is. A connector that is older than the folder tells Claude once.
- Keys: Enter sends, Shift+Enter adds a line, Esc stops, Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+I panel, Ctrl+J split screen.

What the tests cover, where the name does not say it:

- `look.js`: the rules of the look: no token in a token, no value written outside of the tokens, no part made by hand that is a component, and a story for each.
- `jobs.js`: jobs without the app, `bridge.js` with it open. `work.js`: searches, goals and plans, and `plan.js` how they look in the app. `handover.js`: everything that makes handing over cheap.
- `link.js`: "Test the link", the check of Claude Code's files and the version.
- `both.js`: both ways between RemAI and Claude. `claude.js`: Claude first. `aware.js`: what a model knows, chats about a project, the split screen and the way to Claude and back.
- `begin.js`: the first steps. `advise.js`: the suggested rules. `web.js`: the hidden browser and the search.
- `tools.js` plays a model that obeys every attack. `judge.js`: what may happen without a question.
- Those that start with `real` use real models, the real search, a real Unreal editor or the real Claude Code, on your plan. `npm test` leaves them out.

## Layout

`main.js` is the window, the calls between it and the interface, and the life of the app. The calls about models, projects and connectors are in `ipc/`.

`lib/types.d.ts` has the shapes that the programs share or keep on disk, once, for the interface and for the plain JavaScript. `lib/files.js` has `change()`, which reads, changes and writes a shared file under a lock. `lib/log.js` is the one log, `lib/version.js` the commit.

**The interface**, in `app/`, is React and TypeScript. Vite builds it into `out/`, which the window opens. The rest of RemAI is plain JavaScript that runs as it is.

- `app/Safe.tsx`: what cannot be drawn is left out, one reply or the whole window, and written to `log.txt` in the data folder.
- `app/tokens.css`: every colour, letter size, gap, corner and speed, each a plain value with a name. A token never uses another token.
- `app/components/`, `app/components.css`: every part that is used more than once, such as buttons, fields, switches, cards and windows, put together from the tokens. `npm run storybook` shows all of them in every state, light and dark. The stories are in `stories/`. Look there before you make something new.
- `app/state/`: what the interface knows, in one store (`store.ts`), and what can be done with it. A screen takes what it shows from the store, and never talks to another screen.
- `app/screens/`: `frame` the side bar, the bar at the top, menus, tooltips and the split screen, `chat` the messages and the message box, `work` projects, jobs, the queue and Claude, `windows` models, connectors, skills, shortcuts and the first steps, `panel` what goes on behind the scenes.
- `app/style.css`: what only one page needs. `app/public/theme.js`: light or dark, before anything is drawn.
- `npm run types` checks the types. The tests do it too.

**Chats and models**

- `lib/ollama.js`: the only file that talks to Ollama, at `http://127.0.0.1:11434`. Other programs can use the same address.
- `lib/chats.js`: runs replies, records their traces, loads and unloads models. `lib/store.js`: saves everything, and sees what jobs save.
- `lib/memory.js`: long work. `lib/circles.js`: notices circles. `lib/repair.js`: broken tool calls. `lib/about.js`: what every model is told about RemAI.
- `lib/tuning.js`: settings per model, and the defaults for code. `lib/fit.js`: how much of a model goes on the card next to what other programs hold, kept in `fit.json`. `lib/idle.js`: gives the card back when a game needs it. `lib/room.js`: the four speeds. At Balanced (`shared`) `lib/fit.js` counts layers for half of the card. At Low (`quiet`) and Minimal (`whisper`) a second Ollama of RemAI's own on port 11435 runs the models without the card, with the file mapped instead of loaded, at the lowest priority for processor, memory and disk. It ends with the app. An answer keeps the speed it began with until its step is over. `lib/start.js`: starts a program that nobody sees, and that opens no windows for what it starts itself. `lib/line.js`: whose turn it is on the card.
- `lib/catalog.js`, `lib/hugging.js`: the lists of models on ollama.com and Hugging Face. `lib/probe.js`: the test of a new model.
- `lib/measure.js`: turns a trace into numbers. `lib/network.js`: records every request a reply causes. `lib/card.js`: the memory and load of the graphics card, from `nvidia-smi` or, for any other card, from Windows itself. `lib/machine.js`: graphics card, processor and memory, only while the panel is open.
- `lib/pictures.js`: pictures for the models, made smaller in the hidden browser. `lib/export.js`: a chat as Markdown or JSON.

**Tools of a model**

- `lib/toolbox.js`: the gatekeeper. Offers tools to the model and decides about every call: go ahead, refuse or ask.
- `lib/connectors.js`: MCP servers. `lib/skills.js`: skill folders, read only. `skills/`: the two that come with RemAI.
- `lib/library.js`, `lib/draft.js`, `lib/made.js`, `bridge/made.js`: finding connectors (official MCP registry) and skills (GitHub), and making your own. A home-made connector is a list of web requests kept as data, not a program. `lib/extras.js`: the same from a chat, with `lib/pasted.js` for setups you paste.
- `lib/search.js`: which search is asked. `lib/web.js`: RemAI's own: pace, memory of what was found, whether it fits. `lib/browser.js`, `reader.js`: the hidden browser, a second RemAI without a window. `lib/filter.js`: its only way out, public addresses only.
- `lib/apps.js`, `lib/servers.js`: small apps and the programs of projects, which the split screen shows.

**Projects and changes**

- `lib/projects.js`: projects, threads and jobs, listed in `projects.json`. A job files itself by the folder and thread Claude was working in.
- `lib/rules.js`: the rules of each project, in `rules/<project>.json`, with who changed what and why. `lib/advise.js`: rules and settings that a model suggests, and what is thrown out. `lib/lessons.js`: corrections that keep coming back.
- `lib/edits.js`: how a model changes files. `lib/lazy.js`: what it is told about writing little code. `lib/update.js`: whether GitHub has a newer version whose tests passed, asked without signing in. `ipc/update.js` offers it and starts `tools/update.mjs`, which reports into `update.txt`. `lib/gifts.js`: copies the skills in `extras/` into the user's own skills once. `lib/partly.js`: undoing one file or one block. `lib/diff.js`: differences. `lib/tidy.js`: the formatter. `lib/files.js`: reading and writing without changing the encoding.
- `lib/checks.js`: the commands that check a change, and the signs of false success. `lib/commands.js`: commands a model runs by itself. `lib/run.js`: runs a command to its end.
- `lib/shared.js`: guards the shared folders. `lib/map.js`: the map. `lib/globs.js`: patterns for files. `lib/change.js`: git changes as text.
- `lib/unreal.js`, `bridge/unreal.js`: the Unreal connector, see below.

**Jobs**, which are chats with a `job` block

- `bridge/server.js`: what Claude gets. `bridge/worker.js`: runs one job as a program of its own. `bridge/ask.js`: gives a job for the app.
- `bridge/jobs.js`: jobs over files, and what is common to all. `bridge/work.js`: searches, goals and plans: rounds, attempts, steps, and bringing the result home. `lib/desk.js`: the tools such a job has. `lib/scout.js`: those of a job for the web. `lib/copy.js`: the separate copy.
- `lib/form.js`: fixed forms. `lib/proof.js`: reviews with proof. `lib/ready.js`: ready-made jobs. `lib/savings.js`: what was saved.
- `lib/times.js`, `timed.js`: work at set times, kept in `times.json`, with an entry in Windows' task scheduler under `RemAI`. The order of the queue and the pause are in `queue.json`, which every program reads. `lib/tell.js`: when Windows shows a message.

**Claude**

- `lib/feed.js`: the way between Claude and RemAI: handovers, what Claude has not seen yet, and what it did last. Its answers are left in `answers` in the data folder, and the app puts them into the chat.
- `bridge/hear.js`: what Claude Code runs by itself to hear the user, set up in `.claude/settings.local.json` of the project by `lib/projects.js`.
- `lib/claudefiles.js`: where Claude Code keeps its own files, and a check whether they still look the way RemAI reads them. Nothing else knows those places. `lib/linktest.js`: "Test the link", which also starts the connector the way Claude does.
- `lib/talks.js`: which conversations of Claude are open in a project, and which project in Claude Desktop they belong to. `lib/desktop.js`: the connection in the settings of Claude Desktop.
- `lib/claude.js`: a round of work done by the user's own Claude Code, and how much of their limit is used, kept in `claude.json`. `bridge/boss.js`: Claude hands out work and judges it.

**Tools for us**: `tools/build.mjs` and `tools/update.mjs` build and install, `tools/pictures.js` takes the pictures of the README again with a made-up shop, `tools/make-icon.js` draws the icon.

## Memory

A model stays in graphics memory for 5 minutes after the last message of a chat, and a minute after a job, and is unloaded when RemAI closes.
Earlier thinking is not sent back to the model, only the answers.
The context is 16,384 tokens (`CONTEXT` in `lib/ollama.js`) unless a model or a job has its own. Goals, jobs that think and jobs whose files need it get twice that. Before it is full, `lib/memory.js` shortens old results and then lets the model sum up the earlier part.

## What keeps tools safe

The rules are in `lib/toolbox.js`, not in the prompt, because a web page can talk a model into things.

- The web is on, for searches and pages that only read, until you switch it off under Connectors and skills. Connectors and added skills are empty until you add them or say yes to one.
- A skill or connector that a chat wants to add always asks, says where it comes from, and is taken only from a search made just before, or from a setup you pasted into that chat yourself. The model picks which one, and never writes a command. RemAI never asks for a key in a chat.
- Small apps run in a closed frame with an address of their own, without the internet and without a way to RemAI, your files or other apps. Errors they report are treated as text from outside.
- Starting a program of a project always asks. Only addresses on this PC open in the split screen.
- `lib/search.js`: RemAI's own search first, then Exa, then Tavily. A service that is out rests for a while (longer each time it fails again), nothing is sent to it meanwhile, and the model is told to answer from what it knows.
- RemAI reads pages in a separate program without a window: a sandboxed browser with an empty profile in memory for every page, so there are no logins to misuse. Pictures, downloads, new windows and permissions are blocked. All its traffic goes through a filter that looks up each name itself and connects only to public addresses, so a page cannot reach this PC or the home network. Only text comes back.
- A page opens without asking only if you or a search result gave the exact address. Addresses on this PC or the home network are refused.
- Reading and changing files in a project you added never asks, and neither does the Unreal connector that comes with RemAI. After a chat has read the web, that connector does ask, because building runs code.
- Pictures a connector returns are shown in the chat and given to models that can see. A connector that is a program saves its files in `Documents\RemAI\<its name>`, unless it is told another place.
- Any other connector asks before each use, unless you chose "Always allow". A tool that changes later asks again.
- Once a chat has used a connector, web calls ask, because an address or a search can carry private details out.
- Once a chat has read the web, tools that can change things ask again, even if always allowed.
- With "Prioritise Claude limit", RemAI starts the Claude Code you installed and never sees its sign-in. Keys in the environment are left out, so only your plan is used, and it stops before paid extra usage. Claude gets the tools of the job and no others, over a port on this PC that is open for that one round and needs a key made for it. What it reads of the project goes to Claude.
- Skill scripts are never run. Connector settings and sign-ins are encrypted for this Windows account.
- A connector that is a program runs with your rights. RemAI cannot limit what that program itself does.
- `edit_file` changes files in a chat about a project. It does not ask, follows the rules of `lib/edits.js`, and can be undone. The switch on the project's page takes it away.

## Working in Unreal

Connectors and skills > Browse > For this PC adds the Unreal connector, and the connectors Claude has on this PC.

- `build`, `run_tests`, `playtest`, `play` and `read_log` use the project's own `Tools/*.bat` when it has them, else the engine's. Only those fixed commands run, never one the model wrote.
- `open_editor` starts the editor with Epic's own connector (the Unreal MCP plugin, part of 5.9) on port 8791. `editor_toolsets`, `editor_describe` and `editor_call` pass through to it. Its answers are shortened, because the full list of tools alone would fill a local model.
- An editor the user opened: type `ModelContextProtocol.StartServer 8791` in its console.

`tests/unreal.js` uses stand-ins. `tests/real-unreal.js` talks to a real editor.

## Working with Claude

Claude Code on this PC starts `bridge/server.js` as a connector. There is no open port, and the app does not have to be open.

    claude mcp add remai -- node C:\path\to\remai\bridge\server.js

- `local_job`: a task and file paths go in, the answer comes out. The PC reads the files, so Claude spends no tokens on them. `kind` (general, code, audit) picks the model set for that work under Settings on the project's page, or the default when nothing is set there (`modelFor` in `lib/projects.js`; the defaults are `jobModel`, `codeModel` and `auditModel` in `settings.json`), and `thread` groups related jobs. `wait: false` gives the number of the job at once. Cancelling the call in Claude stops the job, closing Claude does not. Another program, such as a build loop, stops its job by closing the connection. Each job is a chat in RemAI that can be watched and stopped. It is continued from Claude, not in the app. Projects hold only this work. A thread where nothing happened for 3 days is shown under Earlier work; its chats are not changed, so it comes back when Claude goes on with it. These jobs have no tools.
- `local_edit`: the same, but the model changes the files itself. `lib/edits.js` has the rules: only named files inside the project Claude works in, never `.claude`, `.git` and the like, all changes to a file fit or that file is left alone, every other byte stays as it was (the encoding and the end of each line are kept, `lib/files.js`), and a file someone else changed meanwhile is left alone. The earlier bytes are kept in `undo`, so the job page can put it back. A project can switch it off. With `check` it runs a command the user allowed for this project (or `build` and `test` in an Unreal project) and lets the model repair its own work, twice at most. An ordinary command also runs before the change; `fails_first` insists that it fails there. `change_tests` lets the job change tests. All a failed check said is kept in `outputs`.
- `local_search`: a question about the project. The model has only tools that read. `local_web`: a question for the web, with only a search and pages that the search, a page or the question named.
- `local_work`: a goal or a plan. What it did so far, and which lines it read, is kept in `work`, so it goes on after a cut-off, and separate copies are in `copies` until the job ends. Files named in `may_change` are the only ones it can touch. Tests and build settings are protected when there is a check. A plan commits its own files only, never what else is unsaved, and never pushes.
- `local_jobs`: several of these in one call. `ready_job`: one with instructions that are written already, in `lib/ready.js`.
- `project_rules`: reads and writes the rules of the project Claude works in. The project's own documents stay in charge: a topic links to a heading there, and Claude is told when the heading is gone or `CLAUDE.md` changed. Local models have no way to write rules.
- Each of the six tools above takes `before` and `before_why`: what Claude did with the result it read last. It is noted before the new job starts, so saying it costs no call.
- `follow_job`: looks at a job, waits for it, stops it, answers or corrects it (`say`), or puts work that waits into the project (`apply`), by its number. Without a number it lists the latest, and `wait` takes the job of the project that is next to finish. Nothing Claude writes counts as the yes to a command: anything else it writes makes the job go on without it.
- `shared_chats`: chats about this project, others you chose to share, and earlier jobs. What Claude reads here leaves this PC.
- `link_project`: links the project Claude works in with RemAI, and with `here` makes this conversation the one that gets the messages.
- `share_note`: writes a new file in `%APPDATA%\RemAI\shared`, which chats about a project can read. With `handover` it becomes where Claude left off in the project.

`lib/shared.js` guards the shared folders: nothing outside them, no files that can hold secrets. `bridge/jobs.js` splits long files and keeps what a job was asked, its finished parts and its result in `%APPDATA%\RemAI\jobs`. `bridge/worker.js` runs one job as a program of its own, and writes what ended one early to `log.txt` in the same place.
