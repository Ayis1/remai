# Nook

A small chat app for models that run on this PC, through [Ollama](https://ollama.com).

- `npm start` runs it from source. `npm run build` makes `dist/Nook-win32-x64/Nook.exe`, which the shortcuts open. Close Nook before building.
- `npm test` drives the real app with a real model in a throwaway data folder. To test the built app: `node tests/smoke.js dist/Nook-win32-x64/Nook.exe`.
- Chats are JSON files in `%APPDATA%\Nook\conversations`.
- Keys: Enter sends, Shift+Enter adds a line, Esc stops, Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar.

## Layout

- `main.js`: window, IPC, app lifetime
- `lib/ollama.js`: the only file that talks to Ollama, at `http://127.0.0.1:11434`. Other programs can use the same address.
- `lib/chats.js`: runs replies. `lib/store.js`: saves chats and settings.
- `app/`: the interface. It only draws state and sends requests.

A model stays in graphics memory for 5 minutes after the last message, and is unloaded when Nook closes.
The context is 16,384 tokens (`CONTEXT` in `lib/ollama.js`). Older messages in a longer chat are dropped by Ollama.
