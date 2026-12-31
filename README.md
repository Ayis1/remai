# RemAI

**Give your local models real work, and let them share it with Claude.**

RemAI is a Windows app for the models that run on your own PC through [Ollama](https://ollama.com). Claude Code hands them jobs, you chat with them, and you see everything they do. What a local model reads costs nothing of your Claude plan.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/pictures/chat-light.png">
  <img alt="A chat about a project. The model read a file, changed one line and explains why. The panel beside it shows its speed and where the time went." src="docs/pictures/chat-dark.png">
</picture>

## What you get

- **Claude as the lead, your PC as the crew.** Claude names the files and says what it needs. A local model reads, searches, reviews or changes them, and Claude gets a short answer back.
- **Work that is checked.** A goal runs in rounds until your tests pass, also overnight. Every change can be undone file by file, and work that only looks done is pointed out.
- **One conversation, both ways.** Write to an open conversation of Claude from RemAI, and its answer comes back into the chat. When your Claude limit is used up, a local model goes on.
- **Nothing hidden.** You see the thinking, every tool, live speed, the odds of each token and the exact request.
- **More out of your graphics card.** RemAI measures how much of a big model fits on it, and uses it as well as it can. One scale from slow to fast says how much of your PC models may take, from all of the card to hardly any memory.
- **Safe by default.** Commands need your yes, web pages open in a closed browser without your logins, and once a chat has read the web, connectors that can change something ask you first.

It also makes small apps next to the chat, searches the web without a key, takes files and pictures, and works with MCP connectors and skills. The full list is in [What RemAI can and cannot do](docs/FEATURES.md).

## Get started

You need Windows, [Node.js](https://nodejs.org) 24, [git](https://git-scm.com) and [Ollama](https://ollama.com/download). A graphics card with 8 GB or more helps a lot. RemAI measures any card that has memory of its own. It was tried with a card of NVIDIA only.

```powershell
git clone https://github.com/Ayis1/remai.git
cd remai
npm install
npm start
```

The start page then shows which models fit your PC and downloads the one you pick. To get a real app instead of a window from source, run `npm run build` and open `dist/RemAI-win32-x64/RemAI.exe`.

### Connect Claude

You can leave this out, RemAI also works without Claude. Add the folder of a project in RemAI, open its page and press **Connect Claude**. From then on Claude Code can hand work to your models in that folder, and it hears you when you name it in a chat.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/pictures/project-light.png">
  <img alt="The page of a project, with its project in Claude Desktop and the jobs that local models did." src="docs/pictures/project-dark.png">
</picture>

## How it works

```mermaid
flowchart LR
  You -->|chats, goals| RemAI
  Claude[Claude Code] <-->|jobs and answers, over MCP| RemAI
  RemAI -->|one line for the graphics card| Ollama
  RemAI -->|reads, changes, checks| Project[Your project]
```

Claude and RemAI talk through a small connector on your PC, without an open port. Files that a job needs are read on your PC, and Claude only gets the answer.

## Good to know

- Local models are small next to Claude. They make mistakes and miss bugs, so somebody has to check what matters.
- One model answers at a time. Your own chats go before waiting jobs.
- It is a personal project for Windows, with Ollama as the only engine.

## Read more

- [What RemAI can and cannot do](docs/FEATURES.md)
- [What was tried for real](docs/PROVEN.md), and what was not
- [How it is built](docs/INSIDE.md): running the tests, the layout of the code, what keeps tools safe, and every tool Claude gets
- `npm run storybook` shows every part of the interface, which is made with React and TypeScript
