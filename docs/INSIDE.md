# How RemAI is built

## Running, building and testing

- `npm start` builds the interface and runs it from source. `npm run build` makes `dist/RemAI-win32-x64/RemAI.exe`, which the shortcuts open. Close RemAI before building.
- `npm run update` does all of it in one step: it waits until no job or chat uses the model, fetches the newest version, builds it, closes RemAI, swaps the two and opens it again. The version before stays in `dist/old`. Add `-- --here` to build what is in this folder. A Claude session that is already open keeps the old connector until it is restarted.
- `npm test` runs all tests, eight at a time, in about a minute and a half, and `npm test ui bridge` only those. GitHub runs them too after every push (`.github/workflows/test.yml`). They check the whole interface against a stand-in for Ollama. `npm run test:real` is a short run with real models, and `node tests/real-jobs.js` gives them jobs the way Claude does and writes down every answer. Run those only while nothing else uses Ollama. Both use a throwaway data folder and accept the path of a built `RemAI.exe`.
- Data is in `%APPDATA%\RemAI`: `conversations`, `traces` (one recording per reply), `totals.json`.
- Keys: Enter sends, Shift+Enter adds a line, Esc stops, Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+I panel, Ctrl+J split screen.

`tests/look.js` keeps the rules of the look: no token in a token, no value written outside of the tokens, no part made by hand that is a component, and a story for each. `tests/both.js` goes both ways between RemAI and Claude, and `tests/real-claude.js` does it with the real Claude Code, on your plan. `tests/claude.js` covers Claude first, and `tests/begin.js` the first steps. `tests/aware.js` covers what a model knows, chats about a project, the split screen and the way to Claude and back. `tests/advise.js` covers the suggested rules. `tests/library.js` covers the library. `tests/web.js` covers the hidden browser and the search. `tests/tools.js` plays a model that obeys every attack. `tests/real-web.js` uses real models and the real search.

## Layout

- `main.js`: window, IPC, app lifetime
- `lib/network.js`: records every request a reply causes. `lib/catalog.js`, `lib/hugging.js`: the lists of models on ollama.com and Hugging Face. `lib/probe.js`: the test of a new model.
- `lib/toolbox.js`: the gatekeeper. Offers tools to the model and decides about every call: go ahead, refuse or ask. `lib/connectors.js`: MCP servers. `lib/skills.js`: skill folders, read only.
- `lib/web.js`: RemAI's own search: pace, memory of what was found, whether it fits. `lib/browser.js`, `reader.js`: the hidden browser, a second RemAI without a window. `lib/filter.js`: the only way out for it, public addresses only. `lib/scout.js`: the tools of a job for the web.
- `lib/ollama.js`: the only file that talks to Ollama, at `http://127.0.0.1:11434`. Other programs can use the same address.
- `lib/about.js`: what every model is told about RemAI. `skills/`: the skills that come with it. `lib/extras.js`: finding and adding skills and connectors from a chat, with `lib/pasted.js` for setups you paste.
- `lib/feed.js`: the way between Claude and RemAI: handovers, what Claude has not seen yet, and what Claude did last. `bridge/hear.js`: what Claude Code runs by itself to hear the user, set up in `.claude/settings.local.json` of the project by `lib/projects.js`. `lib/desktop.js`: the connection in the settings of Claude Desktop. Claude's answers are left in `%APPDATA%\RemAI\answers`, and the app puts them into the chat.
- `lib/apps.js`, `lib/servers.js`: small apps and the programs of projects, which the split screen shows.
- `lib/pictures.js`: pictures for the models, made smaller in the hidden browser and kept in `pictures`.
- `lib/claude.js`: a round of work done by the user's own Claude Code, and how much of their limit is used, kept in `claude.json`.
- `lib/fit.js`: how much of a model goes on the card next to what other programs hold, kept in `fit.json`.
- `lib/talks.js`: which conversations of Claude are open in a project, and which project in Claude Desktop they belong to. `lib/advise.js`: rules and settings that a model suggests, and what is thrown out.
- `lib/tuning.js`: settings per model, and the defaults for code.
- `lib/chats.js`: runs replies, records their traces, loads and unloads models. `lib/store.js`: saves everything.
- `lib/line.js`: whose turn it is on the graphics card.
- The order of the queue and the pause are in `queue.json`, which every program reads. `bridge/ask.js`: gives a job for the app.
- `lib/times.js`, `timed.js`: work at set times, kept in `times.json`, with an entry in Windows' task scheduler under `RemAI`. `lib/tell.js`: when Windows shows a message. `lib/tidy.js`: the formatter.
- `bridge/boss.js`: Claude hands out work and judges it, inside a job of `bridge/work.js`.
- `lib/partly.js`: undoing one file or one block of a change.
- `lib/export.js`: a chat as Markdown or JSON.
- `lib/idle.js`: gives the graphics card back when a game needs it.
- `lib/machine.js`: graphics card (`nvidia-smi`), processor and memory, only while the panel is open.
- `tools/pictures.js`: takes the pictures of the README again, with a made-up shop.
- `app/`: the interface, in React and TypeScript. Vite builds it into `out/`, which the window opens. The rest of RemAI is plain JavaScript that runs as it is.
  - `app/tokens.css`: every colour, letter size, gap, corner and speed, each a plain value with a name. A token never uses another token.
  - `app/components/`, `app/components.css`: every part of the interface that is used more than once, such as buttons, fields, switches, cards and windows, put together from the tokens. `npm run storybook` shows all of them in every state, light and dark, in Storybook. The stories are in `stories/`. Look there before you make something new.
  - `app/state/`: what the interface knows, in one store (`store.ts`), and what can be done with it. A screen takes what it shows from the store, and never talks to another screen.
  - `app/screens/`: `frame` the side bar, the bar at the top, menus, tooltips and the split screen, `chat` the messages and the message box, `work` projects, jobs, the queue and Claude, `windows` models, connectors, skills, shortcuts and the first steps, `panel` what goes on behind the scenes.
  - `app/style.css`: what only one page needs. `app/public/theme.js`: light or dark, before anything is drawn. The look is taken from the portfolio.
  - `npm run types` checks the types. The tests do it too.
- `lib/projects.js`: projects, threads and jobs. A job files itself by the folder and thread Claude was working in. Jobs are chats with a `job` block; `projects.json` holds the list.
- `lib/rules.js`: the rules of each project, in `rules/<project>.json`, with who changed what and why. `lib/globs.js`: patterns for files.
- `lib/library.js`, `lib/draft.js`, `lib/made.js`, `bridge/made.js`: finding connectors (official MCP registry) and skills (GitHub), and making your own. A home-made connector is a list of web requests kept as data, not a program.
- `lib/commands.js`: commands a model runs by itself: what may run, what asks, and what they changed.
- `lib/checks.js`: the commands that check a change, and the signs of false success. `lib/run.js`: runs a command to its end.
- `bridge/work.js`: searches, goals and plans: rounds, attempts, steps, and bringing the result home. `lib/desk.js`: the tools such a job has. `lib/copy.js`: the separate copy.
- `lib/circles.js`: notices circles. `lib/repair.js`: broken tool calls. `lib/memory.js`: long work. `lib/map.js`: the map. `lib/diff.js`: differences.
- `lib/change.js`: git changes as text. `lib/form.js`: fixed forms. `lib/proof.js`: reviews with proof. `lib/ready.js`: ready-made jobs. `lib/lessons.js`: corrections that keep coming back. `lib/savings.js`: what was saved.
- `lib/unreal.js`, `bridge/unreal.js`: the Unreal connector, see below.
- `lib/measure.js`: turns a trace into numbers, for both the panel and the saved stats.

A model stays in graphics memory for 5 minutes after the last message of a chat, and a minute after a job, and is unloaded when RemAI closes.
Earlier thinking is not sent back to the model, only the answers.
The context is 16,384 tokens (`CONTEXT` in `lib/ollama.js`) unless a model or a job has its own. Before it is full, `lib/memory.js` shortens old results and then lets the model sum up the earlier part.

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
- `local_search`: a question about the project. The model has only tools that read. `local_web`: a question for the web, with only a search and pages that the search, a page or the question named. `local_work`: a goal or a plan. What it did so far is kept in `work`, so it goes on after a cut-off, and separate copies are in `copies` until the job ends. Files named in `may_change` are the only ones it can touch. Tests and build settings are protected when there is a check. A plan commits its own files only, never what else is unsaved, and never pushes.
- `project_rules`: reads and writes the rules of the project Claude works in. The project's own documents stay in charge: a topic links to a heading there, and Claude is told when the heading is gone or `CLAUDE.md` changed. Local models have no way to write rules.
- `follow_job`: looks at a job, waits for it, stops it, answers or corrects it (`say`), or puts work that waits into the project (`apply`), by its number. Without a number it lists the latest.
- `shared_chats`: chats about this project, others you chose to share, and earlier jobs. What Claude reads here leaves this PC.
- `link_project`: links the project Claude works in with RemAI, and with `here` makes this conversation the one that gets the messages.
- `share_note`: writes a new file in `%APPDATA%\RemAI\shared`, which chats about a project can read. With `handover` it becomes where Claude left off in the project.

`lib/shared.js` guards the shared folders: nothing outside them, no files that can hold secrets. `bridge/jobs.js` splits long files and keeps what a job was asked, its finished parts and its result in `%APPDATA%\RemAI\jobs`. `bridge/worker.js` runs one job as a program of its own, and writes what ended one early to `errors.txt` in the same place. `tests/bridge.js` covers it with the app open, `tests/jobs.js` without. `tests/work.js` covers searches, goals and plans, `tests/plan.js` how they look in the app, and `tests/handover.js` everything that makes handing over cheap. `tools/bench.js` compares models.
