# RemAI

The place where work that Claude hands to this PC is done and followed, by models that run here through [Ollama](https://ollama.com). It is also a chat app for those models.
It shows what the model is doing: live speed, all of its thinking, every token with its odds, and the exact request.

- `npm start` runs it from source. `npm run build` makes `dist/RemAI-win32-x64/RemAI.exe`, which the shortcuts open. Close RemAI before building.
- `npm test` checks the whole interface against a stand-in for Ollama. `npm run test:real` is a short run with real models. Both use a throwaway data folder and accept the path of a built `RemAI.exe`.
- Data is in `%APPDATA%\RemAI`: `conversations`, `traces` (one recording per reply), `totals.json`.
- Keys: Enter sends, Shift+Enter adds a line, Esc stops, Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+I panel, Ctrl+M models, Ctrl+1 to 9 switches model.

## Layout

- `main.js`: window, IPC, app lifetime
- `lib/network.js`, `app/network.js`: records every request a reply causes. `lib/catalog.js`, `app/models.js`: the list of models on ollama.com.
- `lib/toolbox.js`: the gatekeeper. Offers tools to the model and decides about every call: go ahead, refuse or ask. `lib/connectors.js`: MCP servers. `lib/skills.js`: skill folders, read only.
- `lib/ollama.js`: the only file that talks to Ollama, at `http://127.0.0.1:11434`. Other programs can use the same address.
- `lib/chats.js`: runs replies, records their traces, loads and unloads models. `lib/store.js`: saves everything.
- `lib/machine.js`: graphics card (`nvidia-smi`), processor and memory, only while the panel is open.
- `app/style.css`, `app/look.js`: the look, taken from the portfolio (Lexend, colour tokens, buttons, icons, light and dark).
- `lib/projects.js`, `app/work.js`: projects, threads and jobs. A job files itself by the folder and thread Claude was working in. Jobs are chats with a `job` block; `projects.json` holds the list.
- `lib/library.js`, `lib/draft.js`, `lib/made.js`, `bridge/made.js`, `app/library.js`: finding connectors (official MCP registry) and skills (GitHub), and making your own. A home-made connector is a list of web requests kept as data, not a program.
- `lib/unreal.js`, `bridge/unreal.js`: the Unreal connector, see below.
- `app/app.js`: the chat. `app/inspect.js`: the panel. `app/measure.js`: turns a trace into numbers, for both the panel and the saved stats.

A model stays in graphics memory for 5 minutes after the last message, and is unloaded when RemAI closes.
Earlier thinking is not sent back to the model, only the answers.
The context is 16,384 tokens (`CONTEXT` in `lib/ollama.js`). Older messages in a longer chat are dropped by Ollama.

## What keeps tools safe

The rules are in `lib/toolbox.js`, not in the prompt, because a web page can talk a model into things.

- Web, connectors and skills are off or empty until you turn them on.
- `lib/search.js`: Exa first, Tavily as backup. A service that is out rests for a while (longer each time it fails again), nothing is sent to it meanwhile, and the model is told to answer from what it knows.
- Pages are read through Exa or Tavily and arrive as text. RemAI never loads a page itself, so it has no logins to misuse.
- A page opens without asking only if you or a search result gave the exact address. Addresses on this PC or the home network are refused.
- Reading and changing files in a project you added never asks, and neither does the Unreal connector that comes with RemAI. After a chat has read the web, that connector does ask, because building runs code.
- Any other connector asks before each use, unless you chose "Always allow". A tool that changes later asks again.
- Once a chat has used a connector, web calls ask, because an address or a search can carry private details out.
- Once a chat has read the web, tools that can change things ask again, even if always allowed.
- Skill scripts are never run. Connector settings and sign-ins are encrypted for this Windows account.
- A connector that is a program runs with your rights. RemAI cannot limit what that program itself does.

- `edit_file` changes files in a chat that has Project on. It does not ask, follows the rules of `lib/edits.js`, and can be undone. The switch on the project's page takes it away.

Tests: `tests/library.js` covers the library. `tests/tools.js` plays a model that obeys every attack. `tests/real-web.js` uses real models and the real search.

## Working in Unreal

Connectors and skills > Browse > For this PC adds the Unreal connector, and the connectors Claude has on this PC.

- `build`, `run_tests`, `playtest`, `play` and `read_log` use the project's own `Tools/*.bat` when it has them, else the engine's. Only those fixed commands run, never one the model wrote.
- `open_editor` starts the editor with Epic's own connector (the Unreal MCP plugin, part of 5.9) on port 8791. `editor_toolsets`, `editor_describe` and `editor_call` pass through to it. Its answers are shortened, because the full list of tools alone would fill a local model.
- An editor the user opened: type `ModelContextProtocol.StartServer 8791` in its console.

`tests/unreal.js` uses stand-ins. `tests/real-unreal.js` talks to a real editor.

## Working with Claude

Claude Code on this PC starts `bridge/server.js` as a connector. There is no open port, and the app does not have to be open.

    claude mcp add remai -- node C:\Users\johan\Documents\Projects\remai\bridge\server.js

- `local_job`: a task and file paths go in, the answer comes out. The PC reads the files, so Claude spends no tokens on them. `kind` (general, code, audit) picks the model set for that work at the top of the project's page, or the default when nothing is set there (`modelFor` in `lib/projects.js`; the defaults are `jobModel`, `codeModel` and `auditModel` in `settings.json`), and `thread` groups related jobs. Each job is a chat in RemAI that can be watched and stopped. It is continued from Claude, not in the app. Projects hold only this work. A thread where nothing happened for 3 days is shown under Earlier work; its chats are not changed, so it comes back when Claude goes on with it. Jobs have no tools and no web.
- `local_edit`: the same, but the model changes the files itself. `lib/edits.js` has the rules: only named files inside the project Claude works in, never `.claude`, `.git` and the like, all changes fit or none are written, every other byte stays as it was (the encoding and the end of each line are kept, `lib/files.js`), and a file someone else changed meanwhile is left alone. The earlier bytes are kept in `undo`, so the job page can put it back. A project can switch it off. With `check` (`build` or `test`) it builds or tests afterwards and lets the model repair its own work, twice at most.
- `shared_chats`: chats you chose to share, and earlier jobs. What Claude reads here leaves this PC.
- `share_note`: writes a new file in `%APPDATA%\RemAI\shared`, which the Project button lets the local model read.

`lib/shared.js` guards the shared folders: nothing outside them, no files that can hold secrets. `bridge/jobs.js` splits long files and runs one job at a time. `tests/bridge.js` covers it all. `tools/bench.js` compares models.
