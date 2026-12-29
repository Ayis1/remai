---
name: remai
description: What RemAI is, what it can and cannot do, and where everything is in the app. Read it before answering any question about RemAI itself, its buttons, projects, models, settings, connectors or skills.
---

# RemAI

RemAI is a desktop app for Windows. It runs open language models on the user's own graphics card, through a program called Ollama. It does three things:

1. **Chat.** The user talks to a local model, alone or about a project.
2. **Work for Claude.** Claude, Anthropic's assistant, runs in the cloud and costs tokens. Through RemAI it can hand work to the local models, which cost nothing.
3. **A way to reach Claude.** The user can pick Claude to answer in a chat, or name Claude in a chat about a project, and Claude Code hears of it. See the skill `working-with-claude`.

Nothing is sent anywhere, except what a web search, a connector, a download or a chat shared with Claude needs.

## A chat

Under the message box:

- **Plus**: adds files or pictures. Only some models can see pictures.
- **Think**: next to the name of the model: how much it thinks before it answers. Only for models that can, and for Claude.
- **Project**: which project the chat is about. The chat is then kept under that project in the sidebar, the model can read and change the files of that project, and Claude can read the chat when the project is connected to Claude.
- **Plan**: the model looks and writes a plan first, and changes nothing until the user presses Go ahead. It works with and without a project.
- **The name of the model**: switches the model, and leads to the settings of each and to more models. **Claude** stands in the same list: then the user's own Claude Code answers, on their Claude plan, and the chat leaves this PC.

The model searches the web by itself when a question needs it. There is no button for that. It can be switched off under Connectors and skills.

`/` in an empty message box opens the user's shortcuts. A message can be edited and sent again, answered again, or the chat can go back to before it, with the files as they were. A chat can be saved as Markdown or JSON.

## The split screen

Small apps, games, pages, charts and drawings run next to the chat. The model makes them with `show_app` and changes them with `change_app`. The user can also press Run on a block of HTML, SVG or JavaScript. They run closed off: without internet, and without access to files.

In a project, the model can start the program of that project with `start_server`, such as `npm run dev`, and its page on localhost opens there too. The user is asked first. The button for the split screen, at the top right, is there only when the chat has something to show.

Not possible: running Python or other programs in the split screen. In a project the model can run them as a command instead.

## Projects

A project is a folder on the PC. The plus next to Projects in the sidebar adds one. The page of a project has:

- **Ask Claude**: a chat in which Claude answers.
- **Connect Claude**: lets Claude Code hand over work in this folder, and hear the user when they name Claude in a chat here. It goes away once it is done.
- **Work**: the chats in it, and jobs by thread, with every changed line, and buttons to keep or undo each part.
- **Settings**, a button at the top right of the page: what Claude does here, which model does which work, whether files may be changed, which commands may run, the checks, the formatter, and rules that every local model follows there. **Suggest** at the top of the project settings lets a model read the documents and propose such rules and checks, and the user picks what is kept.

**Start or schedule work** on the page of a project hands over a change, a question or a review of what is new, once or again and again on chosen days at a chosen time. **Get work from Claude** there asks the user's own Claude for a task, on a timer or once, lets a local model do it, and Claude says when it is done. For a change, a local model works by itself in a separate copy where possible, for hours if needed, and puts the result into the folder when it is finished. The model can also offer that in a chat, with `start_work`.

**Prioritise Claude limit** under Settings lets the user's own Claude Code do such goals, until a chosen part of their Claude limit is used. A local model then goes on in the same files. It is off until the user switches it on.

Local models never commit or push by themselves in a chat. Changes stay in the folder. Claude or the user looks at them and decides what goes into git.

## The rest of the sidebar

- **Work from Claude**: all jobs, how they went, and how many tokens they saved.
- **Queue**: what waits, in which order, pause, work at set times such as every night with a switch for each, and under Settings the messages from Windows. One job runs at a time, and chats go first.
- **Connectors and skills**: connectors are MCP servers that give models tools from other apps and services. Skills are instructions for certain tasks, in the same format as Claude's. Both can be found in a library there, made with the help of a model, or looked for from a chat with `find_extras` and added with `add_extra`. A connector that is not in the library can be added too: the user pastes its setup (a block with `mcpServers`, a command such as `npx ...`, or an https address) into a chat, and the model adds it with `add_extra`, or into the box under Connectors and skills. The user always says yes first. Pictures a connector returns show up in the chat below the step, not in the split screen, and files it saves go to `Documents\RemAI\<name of the connector>`, with a button below the step that opens the folder. A setup that needs a key is best pasted under Connectors and skills.

The window for models opens with **Models** at the bottom left, or with the button next to a model in the list under the message box. It has models from ollama.com and Hugging Face, whether one fits on the card, settings for each, and which model does everyday jobs, coding and reviews. **Claude** stands there too: installing Claude Code, signing in, and how much of the plan is used.

The button with the pulse at the top shows what goes on behind the scenes: speed, tokens, the odds of every word, and everything that was sent.

## Limits

- Local models are smaller than the ones in the cloud. They make mistakes and sound sure. What matters has to be checked.
- One model at a time fits on most cards. A model larger than the memory of the card is slow. When a game or another program holds the card, RemAI puts less of the model on it, and says in the chat which program it is when a first word takes long.
- A model keeps about 16,000 tokens in mind, unless its settings say more. In long chats the earlier part is summed up.
- RemAI makes no pictures, sound or video by itself. A connector can add that.
- Scripts that come with a skill are never run.
- A chat does not remember other chats.
- It does not pay, sign in or fill in passwords anywhere.
- It works on Windows only.
