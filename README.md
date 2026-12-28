# RemAI

A small chat app for models that run on this PC, through [Ollama](https://ollama.com).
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
- `app/app.js`: the chat. `app/inspect.js`: the panel. `app/measure.js`: turns a trace into numbers, for both the panel and the saved stats.

A model stays in graphics memory for 5 minutes after the last message, and is unloaded when RemAI closes.
Earlier thinking is not sent back to the model, only the answers.
The context is 16,384 tokens (`CONTEXT` in `lib/ollama.js`). Older messages in a longer chat are dropped by Ollama.

## What keeps tools safe

The rules are in `lib/toolbox.js`, not in the prompt, because a web page can talk a model into things.

- Web, connectors and skills are off or empty until you turn them on.
- Pages are read through Exa and arrive as text. RemAI never loads a page itself, so it has no logins to misuse.
- A page opens without asking only if you or a search result gave the exact address. Addresses on this PC or the home network are refused.
- A connector asks before each use, unless you chose "Always allow". A tool that changes later asks again.
- Once a chat has used a connector, web calls ask, because an address or a search can carry private details out.
- Once a chat has read the web, tools that can change things ask again, even if always allowed.
- Skill scripts are never run. Connector settings and sign-ins are encrypted for this Windows account.
- A connector that is a program runs with your rights. RemAI cannot limit what that program itself does.

Tests: `tests/tools.js` plays a model that obeys every attack. `tests/real-web.js` uses real models and the real search.
