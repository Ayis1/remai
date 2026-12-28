# Nook

A small chat app for models that run on this PC, through [Ollama](https://ollama.com).
It shows what the model is doing: live speed, all of its thinking, every token with its odds, and the exact request.

- `npm start` runs it from source. `npm run build` makes `dist/Nook-win32-x64/Nook.exe`, which the shortcuts open. Close Nook before building.
- `npm test` checks the whole interface against a stand-in for Ollama. `npm run test:real` is a short run with real models. Both use a throwaway data folder and accept the path of a built `Nook.exe`.
- Data is in `%APPDATA%\Nook`: `conversations`, `traces` (one recording per reply), `totals.json`.
- Keys: Enter sends, Shift+Enter adds a line, Esc stops, Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+I panel, Ctrl+M models, Ctrl+1 to 9 switches model.

## Layout

- `main.js`: window, IPC, app lifetime
- `lib/ollama.js`: the only file that talks to Ollama, at `http://127.0.0.1:11434`. Other programs can use the same address.
- `lib/chats.js`: runs replies, records their traces, loads and unloads models. `lib/store.js`: saves everything.
- `lib/machine.js`: graphics card (`nvidia-smi`), processor and memory, only while the panel is open.
- `app/app.js`: the chat. `app/inspect.js`: the panel. `app/measure.js`: turns a trace into numbers, for both the panel and the saved stats.

A model stays in graphics memory for 5 minutes after the last message, and is unloaded when Nook closes.
Earlier thinking is not sent back to the model, only the answers.
The context is 16,384 tokens (`CONTEXT` in `lib/ollama.js`). Older messages in a longer chat are dropped by Ollama.
