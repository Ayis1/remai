# RemAI

The place where work that Claude hands to this PC is done and followed, by models that run here through [Ollama](https://ollama.com). It is also a chat app for those models, and a place to go on with a project yourself.
It shows what the model is doing: live speed, all of its thinking, every token with its odds, and the exact request.

- `npm start` runs it from source. `npm run build` makes `dist/RemAI-win32-x64/RemAI.exe`, which the shortcuts open. Close RemAI before building.
- `npm run update` does all of it in one step: it waits until no job or chat uses the model, fetches the newest version, builds it, closes RemAI, swaps the two and opens it again. The version before stays in `dist/old`. Add `-- --here` to build what is in this folder. A Claude session that is already open keeps the old connector until it is restarted.
- `npm test` runs all tests, eight at a time, in about a minute and a half, and `npm test ui bridge` only those. GitHub runs them too after every push (`.github/workflows/test.yml`). They check the whole interface against a stand-in for Ollama. `npm run test:real` is a short run with real models, and `node tests/real-jobs.js` gives them jobs the way Claude does and writes down every answer. Run those only while nothing else uses Ollama. Both use a throwaway data folder and accept the path of a built `RemAI.exe`.
- Data is in `%APPDATA%\RemAI`: `conversations`, `traces` (one recording per reply), `totals.json`.
- Keys: Enter sends, Shift+Enter adds a line, Esc stops, Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+I panel, Ctrl+J split screen.

## What it can do

For Claude, which uses RemAI as a harness for the models on this PC:

- **Jobs** (`local_job`): read, summarise, review or draft from files Claude only names, so their text costs Claude nothing.
- **Changes** (`local_edit`): the model edits named files in the project. Claude gets the exact changes back, and you can undo them. What fits is kept, and Claude is told which files were left as they were.
- **Search** (`local_search`): Claude asks where something is or how it works. The model searches and reads by itself, changes nothing, and answers with files and lines. An answer without an opened file, or with places that do not exist, is sent back once, and what is still wrong is pointed out.
- **Web research** (`local_web`): the model searches, reads the pages and gives short notes with the address of every source. An answer without an opened page, or with an address it never opened, is sent back once, and what is still wrong is pointed out. The project, its files and its rules stay out of it.
- **Goals** (`local_work`): the model searches, reads, changes files, runs the check and goes on in fresh rounds, with notes of what it tried, until the check passes. It stops when nothing gets better, or at a limit on rounds or hours. It can get several fresh attempts.
- **Plans, also overnight** (`local_work` with `plan`): one step at a time, each checked, put into the project and committed before the next. It stops at the first step that does not work. A step that an earlier one did already is passed over, and Claude is told.
- **A separate copy**: goals and plans are worked on in a temporary copy of the same git repository. The result goes into the same branch when it is finished and fits, also next to changes somebody else made meanwhile. Otherwise it waits and nothing is overwritten.
- **Questions and corrections**: a job may ask one question, which you or Claude answer. Both can send a note to a job that is running.
- **Claude chooses how much comes back**: only how it ended, a summary, or every line, and the rest on request. A change that passed its check comes back as a summary by itself.
- **The cost first**: with `only_cost` Claude hears how much a job would read, about how long it takes and what is waiting before it. The time is learned from earlier jobs.
- **Going on from an earlier job** (`continues`): the model gets what was asked, what came of it, and the files as they are now.
- **Git changes** (`git`): Claude names a commit, a branch, two points, or what is not committed yet, and RemAI collects the lines and the code around them.
- **Reviews with proof**: every finding quotes its line, RemAI checks that the line is there, and the model then tries to disprove each finding. Only what holds comes back, with a note of what was dropped.
- **One answer from a long job**: files that do not fit together are read in parts, and a last step joins the answers.
- **Answers in a fixed form** (`form`): Claude gives a JSON schema and gets valid data.
- **Pictures** (`pictures`): a job, a change, a search or a goal can be given screenshots of a game, an interface or an error. A model that cannot see is not used for it.
- **Many jobs in one call** (`local_jobs`), sorted by model, so models are loaded less often.
- **Ready-made jobs** (`ready_job`): commit messages, reviews, changelogs, log summaries, tests and comments. In Claude Code they are also commands, such as `/mcp__remai__review`.
- **How good it was, and what it saved**: Claude says whether a result was used, corrected or thrown away. The page of a project shows an honest estimate: what Claude would have read and written, less what it sent, read and did again.
- **Corrections become rules**: when Claude corrects the same kind of mistake three times, RemAI suggests a project rule, to Claude and on the project's page.
- **Work in the background** (`follow_job`): Claude can start a job, do something else, look how far it is, wait for it or stop it, also from another session.
- **Jobs go on when Claude closes** and are taken up again where they were cut off.
- **One line for the graphics card**, for all Claude sessions and the app. Your own chats go before waiting jobs.
- **Check and repair, in any project**: after a change a command such as `npm test` runs, or the build and tests of an Unreal project, and the model may repair its work twice. Claude can only ask for a command. You allow it once, on the project's page.
- **It waits for Unreal**: a goal or plan that builds waits while the project is open in the editor or the game, for eight hours at most, and gives the graphics card back meanwhile.
- **Catches work that only looks done**: a checked job may not change the tests or build settings next to the code, Claude is told whether the check failed before the change, and skipped tests, empty functions, missing assertions, switched-off warnings and large deletions are pointed out.
- **Thinking with a limit**: off, on, low or high, and a most number of tokens. It always stops in time to leave a quarter of the memory for the answer, which then builds on the thoughts so far.
- **Commands with your rules**: under Settings on a project's page you choose how much a model may run by itself, in goals and in chats about a project: only what you allowed (the default), ask you first, or nearly everything. In the last case RemAI still asks before a command that reaches out of the project, goes to the internet, deletes files, or changes git or Windows. It judges by the text of the command, so this is no wall. What a command changed is found with git, shown, and can be undone. In a goal it keeps to the same limits as every other change. Only you can say yes, never Claude.
- **Project rules** (`project_rules`): short rules that every job and project chat is given, links to parts of the project's own documents for the jobs they fit, and files the models may not change. Claude drafts them from the project's documents. You see every change on the project's page, and can edit or undo it.
- **A model that goes in circles is stopped**: the same call with the same result, or one error after another, gets one hint and then an end. Work that makes progress is never cut short by this.
- **Broken tool calls are repaired**: calls written as text, wrong names and wrong arguments.
- **Long work fits in memory**: old results are shortened first, then the earlier part is summed up. The task itself always stays. This holds for chats too.
- **A map of the project**, about 1,000 tokens with the most used files and what they define, for searches, goals and project chats.
- **A model per kind of work** (everyday, coding, auditing), per project or as a default.
- **A model that is stuck is noticed**, in jobs after 90 seconds without a word and in chats after two minutes. A job goes on with the smaller model; a chat says so and frees the memory.
- **Skills stay where they belong**: a skill can belong to one project, and then only chats about that project see it. Connectors and skills shows and changes where each one is used.
- **Memory that fits the job**: a model keeps 16,384 tokens in mind. When the files of a job do not fit in that, but would in 32,768, the job gets that much by itself. Claude can ask for another size (`memory`). The job's page shows how much it had, and which part of the model was on the graphics card.
- **Files are read once**: what every part of a job needs (`look_at`) stands first, so Ollama can reuse it for the next part.
- **The graphics card is given back**: a job's model stays loaded for a minute, for the next job. It goes at once when nothing waits and a game or Unreal needs the card. The app does the same with the models it loaded.
- **Which model for what**: the window with models says which one does everyday jobs, coding and reviews. A project can have its own under Settings.
- **One plans, another writes** (`plan_with`): another model reads the project and writes a plan before the work begins. Claude can ask for it.
- **More of a model on the graphics card**: Ollama is careful with a model that does not fit whole. In the card of a model RemAI tries how many more of its layers can go on the card before it gets slower, and uses that from then on. A bar shows about how far it is. When something else holds more of the card, it gives layers back.
- **Settings per model**: temperature, how much it thinks, how much it keeps in mind, and extra instructions, in the list of models. For code without thinking RemAI uses a calmer temperature by itself.
- **Claude knows when to use it**: at the start of a session Claude is told what suits the local models, which model does what here, and whether the project has rules and checks.
- **Everything is on screen**: each job is filed under its project and thread, with its progress, tokens, time and code changes. You can stop a job there.
- **The queue**: a page with what runs, what waits and what did not work. You can change the order, pause all jobs and let them go on, stop a job, or try one again in the same words. Paused, a running job stops after its next step, and your own chats go on.
- **Work at set times**: a review of what is new, a question or a goal, on the days and at the time you choose, for example at night. Set it up with "Start or schedule work" on the project's page, under "Repeat"; it is listed there and in the queue. Windows starts it, so the app can be closed, and it can wake the PC. The next Claude session in that project is told that it is there.
- **Tidy up after a change**: when you name the project's own formatter (Prettier, clang-format and so on), it runs on what a model changed, before the check. Only what it does around the changed lines is kept.
- **Each change by itself**: on a job and in a chat you keep or undo a change file by file and block by block, and put it back again. In a file somebody changed since, only that place is touched, and only when it is still as the job left it. Claude is told what you undid.
- **Claude hears you**: name Claude in a chat about a project, and Claude Code gets the message there: an open session wakes up, one that works gets it at the end of its turn, and otherwise the next one that starts gets it first. It answers in the same chat (`answer_chat`). The top of the chat says what really happened: waiting, got it, read it, answered, or not connected. "Connect Claude" on the project's page sets this up, with a small program that Claude Code runs by itself (`bridge/hear.js`), and it can be switched off under Settings there.
- **Both ways**: a chat about a project is shared with Claude, and so is work you start in RemAI. Claude is told once what was done and which files changed, and decides what goes into git. Claude can leave a handover, which every chat in the project starts from.
- **Claude Desktop, the Chat tab**: "Connect" under Connectors and skills adds RemAI there. Its chats have no folder, so they name the project they are about.

For you, as a chat app:

- **How much it thinks**: next to the message, with the levels the model has, remembered for each model. A model that only knows on and off gets a limit on its thinking instead, after which it answers from its thoughts so far.
- **Who searched**: fold out a web search or a page in a reply to see who did it, such as RemAI with DuckDuckGo, or Exa as the backup and why.
- Chat with any chat model Ollama has, with its thinking, the odds of every token, the speed and the exact request.
- **Files and pictures in a message**: pick, drop or paste them. A file is sent whole, and RemAI says so when it is more than the model can keep in mind.
- **It knows what it is**: every model is told what RemAI is, what it can do in this chat and what it cannot, made from the tools it really has. Two skills that are part of RemAI are its manual, about the app and about working with Claude. A model reads them when a question needs it, and they cannot be switched off.
- **A chat about a project**: pick one with the Project button, or press + next to its name. The model reads and changes that project only, and the chat is kept under it.
- **Claude in a chat**: pick Claude next to the send button, or press "Ask Claude" on a project's page, and your own Claude Code answers there, with the tools of the project and up to the part of your limit you allow. How much it thinks is picked right there too. The next message can go to a local model again, which knows what Claude said.
- **The same chat in Claude Desktop**: a chat with Claude is a real conversation of Claude Code in the folder of its project. "Open in Claude" at the top of the chat goes on with it in the Code tab of Claude Desktop.
- **Setting up Claude**: the first steps, and the window with models, install Claude Code and sign you in with a press, when it is not there yet. RemAI never sees the sign-in. The same place shows how much of your plan is used. It asks Claude again when the numbers are ten minutes old and you look at them, or when you press the arrow, which costs one very small question to Haiku.
- **Claude first, then local**: "Prioritise Claude limit" under Settings on a project's page lets your own Claude Code do the goals you start in RemAI, until a part of your limit that you choose there is used. A local model then goes on in the same files, and Claude comes back when the limit starts anew.
- **Waits for the card**: when another program fills the graphics card, a goal or a plan waits for up to an hour and goes on where it was. The page of the job says so. A quick job for Claude does not wait: Claude is told, and does that part itself.
- **Reviews think first**: a model that can think does so before a review, because it found more mistakes that way in every real test. Pass `think: false` to skip it.
- **Watch it write**: while a model writes code for a tool, such as an app, you see the lines as they come and can fold all of it out. Not in jobs, which leave the tokens out to be faster.
- **First steps**: when Ollama or a model is missing, the start page shows what to do, with models that fit your graphics card.
- **Going on without Claude**: a model can read Claude's last conversations about the project and the state of git, on this PC. "Start or schedule work" on the project's page gives a goal, a question or a review to a local model, now or again and again at set times. A chat can start a goal too, with your yes.
- **Split screen**: the model makes a small app that runs next to the chat, sees its errors and repairs it. JavaScript and HTML in an answer have a Run button. The program of a project can be started, with your yes, and its page on localhost is shown there. Its button is there only when there is something to show.
- **Skills and connectors when they are needed**: the model can look for one, add it or write a skill, each only with your yes. You can also paste the setup of any connector (MCP server) into the chat and ask for it to be added. One from the library that needs a key is left to you.
- **The web when it is needed**: the model decides itself when to search. A switch under Connectors and skills takes the web away.
- **A plan first**: with Plan on, also without a project, the model looks around and proposes, and has no tool that could change something until you say go ahead.
- **Back to an earlier point**: from any message of yours, with the files as they were then or without. It can be taken back until you send the next message, and is an earlier version of that message after that.
- **Your own shortcuts**: write `/` for saved prompts such as `/explain`, with a place for the details of the moment.
- **Save a chat or a job** as Markdown to read, or as JSON with everything in it.
- Find, download and remove models from ollama.com and from Hugging Face, uncensored ones included, with the size and whether it fits this PC. Of Hugging Face only versions that Ollama really accepts are shown. Such a model is tested for chat and tools after the download, and jobs use it only when it passed.
- **Messages from Windows** while RemAI is open but not in front: when a job or chat waits for you, when something did not work, and when something long is done. Each kind can be switched off.
- Search in projects by text or pattern, with the lines around each hit and a true count. What git ignores is left out.
- A long result, such as a log, keeps its beginning and end, and the model can search the rest.
- RemAI's own web search: it searches and reads pages in a hidden browser, without your logins and without a key. Wikipedia, GitHub and Stack Overflow are asked directly when the question is one for them. When that finds nothing useful, or a site says no, Exa and then Tavily step in, and the answer says so. The backup can be switched off.
- Folders of yours, changing files in a project, connectors (MCP) and skills, each switched on by you. You can also make your own.
- An Unreal connector that builds, tests, playtests and reads the log.

## What it cannot do yet

- Claude can be woken up only where a session of Claude Code is open in the project, is not older than the connection, and is not a one-off `claude -p`. After six hours without a word it is not woken any more, and gets the message with your next one. The Chat tab of Claude Desktop cannot be woken at all: it gets your message when it next uses RemAI.
- Whether Claude answers is up to Claude. In tests with the real one it always did, but the top of the chat says when it has not.
- When you pick Claude in a chat it does not see pictures. It remembers the chat, but after you change an earlier message, or when its conversation was removed, it begins anew with what was said before, up to about 40,000 characters.
- What you write in Claude Desktop after "Open in Claude" is not shown in RemAI, though Claude remembers it when you ask it here again. It needs Claude Code 2.1.285 or newer.
- "Prioritise Claude limit" is only for goals started in RemAI, never for questions or for work Claude itself gave. How much of the limit is used comes from a line Claude Code prints that is not documented, so it can stop working with an update. RemAI then uses local models and says so.
- The models are small. They make mistakes and miss real bugs, so somebody has to check anything that matters.
- One model answers at a time on this PC, so jobs wait for each other, and a chat waits for the answer a job is writing.
- A job that was cut off, by a restart of Windows for example, is taken up again only when a Claude session starts or asks for it, within a day and three tries at most.
- Models are given the project rules, but small ones still break them. Only the files under "Not to be changed" are enforced.
- Work at set times needs the PC on or asleep, and you signed in to Windows. What was missed starts when the PC is back. Setting it up can fail where Windows does not let you make tasks, and then RemAI says so.
- Messages from Windows come only while RemAI is open.
- The formatter runs with your rights. When it fails, takes more than a minute, or only makes sense for the whole file, the code stays as the model wrote it, and the job says when it failed.
- After a cut-off during a build or test, the change stays but nobody has checked it.
- `local_job` and `local_edit` see only the files they were given. Searches and goals can look around in the project. Only `local_web` has the web, and it does not see the project.
- RemAI's own search never gets around a site that asks for a human, a login or a pause. It does not read PDF files; the backup can. Whether results fit a question is judged by the words in them.
- Jobs cannot use your own keys for Exa and Tavily, because those are locked to the app. They use Exa without a key.
- A goal cannot delete or rename files. A deletion by a command is taken back in a separate copy, and pointed out elsewhere.
- Which commands need your yes is judged by their text. A program they start has your rights and can do more than its name says. Files that git ignores are not watched, and a command that does not end is stopped after 5 minutes.
- A separate copy needs a git repository with a commit. Unreal projects that are built, very large repositories and those with submodules are worked on in their own folder.
- Without a check nothing proves that a goal is reached: it ends when the model says so.
- The signs of false success are patterns in the text. They can miss a trick, and can point at something harmless.
- A check runs with your rights, together with the code the model just wrote. Nothing fences it in.
- A review with proof drops false alarms, but it cannot find what the first look missed.
- Savings are an estimate, with 3.5 characters to a token. Jobs from before this was counted are left out of it.
- A job that was given before this version, or more than two weeks ago, cannot be tried again from the app.
- Which corrections are alike is judged by the words Claude used for them.
- What is summed up in longer work loses details. In `local_job`, files that do not fit are read in parts that do not see each other.
- Jobs do not record the odds of each token, to save time and space. The Tokens tab of a job has a button that turns it on.
- Earlier jobs can only be done again in a git repository. An Unreal build is left out, because in a new copy it would take hours, so that work is judged by a model. A judge can be wrong, and may favour answers like the accepted one.
- Models on Hugging Face that are cut into several files cannot be loaded, because Ollama does not take them. The test of a new model is short: passing it does not make the model good.
- The best split of a model holds for the sizes of memory it was tried with, and for this card. When a program takes much of the card after the model was loaded, the model gets slower until it is loaded again.
- Whether a game needs the card is a guess: the card is at least 40% busy and 85% full while no model works.
- PDF files cannot be given to a model. Pictures can, up to six at a time and at most 2,048 pixels wide or high, so very small text on a large screenshot gets lost. In a chat, text files and pictures are all that can be attached.
- Going back in a chat does not undo what connectors did, what commands did outside the project, or files somebody changed since. Switching between versions of a message leaves files alone.
- Local models change files but are told not to commit or push. A git command that would always asks you, and Claude or you decide what is kept.
- What Claude did is read from its saved conversations on this PC. If Claude Code changes how it saves them, that stops working, and only the last part is read.
- Small apps next to the chat are one page without the internet. JavaScript and HTML run there, other languages do not.
- The split screen shows apps, code from an answer and programs that RemAI started, not a page whose address you type. A program started there is stopped when RemAI closes.
- A model can know what RemAI is and still get it wrong, or search when it did not need to.
- Windows only, with Ollama as the only engine.

Keep both lists true: every change that adds a feature or lifts a limit updates them in the same commit.

## Layout

- `main.js`: window, IPC, app lifetime
- `lib/network.js`, `app/network.js`: records every request a reply causes. `lib/catalog.js`, `lib/hugging.js`, `app/models.js`: the lists of models on ollama.com and Hugging Face. `lib/probe.js`: the test of a new model.
- `lib/toolbox.js`: the gatekeeper. Offers tools to the model and decides about every call: go ahead, refuse or ask. `lib/connectors.js`: MCP servers. `lib/skills.js`: skill folders, read only.
- `lib/web.js`: RemAI's own search: pace, memory of what was found, whether it fits. `lib/browser.js`, `reader.js`: the hidden browser, a second RemAI without a window. `lib/filter.js`: the only way out for it, public addresses only. `lib/scout.js`: the tools of a job for the web.
- `lib/ollama.js`: the only file that talks to Ollama, at `http://127.0.0.1:11434`. Other programs can use the same address.
- `lib/about.js`: what every model is told about RemAI. `skills/`: the skills that come with it. `lib/extras.js`: finding and adding skills and connectors from a chat, with `lib/pasted.js` for setups you paste.
- `lib/feed.js`: the way between Claude and RemAI: handovers, what Claude has not seen yet, and what Claude did last. `bridge/hear.js`: what Claude Code runs by itself to hear the user, set up in `.claude/settings.local.json` of the project by `lib/projects.js`. `lib/desktop.js`: the connection in the settings of Claude Desktop. Claude's answers are left in `%APPDATA%\RemAI\answers`, and the app puts them into the chat.
- `lib/apps.js`, `lib/servers.js`, `app/stage.js`: small apps, the programs of projects, and the split screen. `app/tips.js`: tooltips.
- `lib/pictures.js`: pictures for the models, made smaller in the hidden browser and kept in `pictures`.
- `lib/claude.js`: a round of work done by the user's own Claude Code, and how much of their limit is used, kept in `claude.json`. `app/claude.js`: setting it up, and how much of the plan is used. `app/begin.js`: the first steps. `app/writing.js`: a request for a tool while the model writes it.
- `lib/fit.js`: how much of a model goes on the card, kept in `fit.json`.
- `lib/tuning.js`: settings per model, and the defaults for code.
- `lib/chats.js`: runs replies, records their traces, loads and unloads models. `lib/store.js`: saves everything.
- `lib/line.js`: whose turn it is on the graphics card.
- `app/queue.js`: the queue page. The order and the pause are in `queue.json`, which every program reads. `bridge/ask.js`: gives a job for the app.
- `lib/times.js`, `timed.js`: work at set times, kept in `times.json`, with an entry in Windows' task scheduler under `RemAI`. `lib/tell.js`: when Windows shows a message. `lib/tidy.js`: the formatter.
- `lib/partly.js`: undoing one file or one block of a change.
- `app/compose.js`: attachments, shortcuts, plans and going back. `lib/export.js`: a chat as Markdown or JSON.
- `lib/idle.js`: gives the graphics card back when a game needs it.
- `lib/machine.js`: graphics card (`nvidia-smi`), processor and memory, only while the panel is open.
- `app/tokens.css`: every colour, letter size, gap, corner and speed, each a plain value with a name. A token never uses another token.
- `app/components.js`, `app/components.css`: every part of the interface that is used more than once, such as buttons, fields, switches, cards and windows, put together from the tokens. `npm run storybook` (`stories/`) shows all of them in every state, light and dark. Look there before you make something new.
- `app/style.css`: what only one page needs. `app/look.js`: light or dark. The look is taken from the portfolio.
- `lib/projects.js`, `app/work.js`: projects, threads and jobs. A job files itself by the folder and thread Claude was working in. Jobs are chats with a `job` block; `projects.json` holds the list.
- `lib/rules.js`: the rules of each project, in `rules/<project>.json`, with who changed what and why. `lib/globs.js`: patterns for files.
- `lib/library.js`, `lib/draft.js`, `lib/made.js`, `bridge/made.js`, `app/library.js`: finding connectors (official MCP registry) and skills (GitHub), and making your own. A home-made connector is a list of web requests kept as data, not a program.
- `lib/commands.js`: commands a model runs by itself: what may run, what asks, and what they changed.
- `lib/checks.js`: the commands that check a change, and the signs of false success. `lib/run.js`: runs a command to its end.
- `bridge/work.js`: searches, goals and plans: rounds, attempts, steps, and bringing the result home. `lib/desk.js`: the tools such a job has. `lib/copy.js`: the separate copy.
- `lib/circles.js`: notices circles. `lib/repair.js`: broken tool calls. `lib/memory.js`: long work. `lib/map.js`: the map. `lib/diff.js`: differences.
- `lib/change.js`: git changes as text. `lib/form.js`: fixed forms. `lib/proof.js`: reviews with proof. `lib/ready.js`: ready-made jobs. `lib/lessons.js`: corrections that keep coming back. `app/savings.js`: what was saved.
- `lib/unreal.js`, `bridge/unreal.js`: the Unreal connector, see below.
- `app/app.js`: the chat. `app/inspect.js`: the panel. `app/measure.js`: turns a trace into numbers, for both the panel and the saved stats.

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

Tests: `tests/look.js` keeps the rules of the look: no token in a token, no value written outside of the tokens, no part made by hand that is a component, and a story for each. `tests/both.js` goes both ways between RemAI and Claude, and `tests/real-claude.js` does it with the real Claude Code, on your plan. `tests/claude.js` covers Claude first, and `tests/begin.js` the first steps. `tests/aware.js` covers what a model knows, chats about a project, the split screen and the way to Claude and back. `tests/library.js` covers the library. `tests/web.js` covers the hidden browser and the search. `tests/tools.js` plays a model that obeys every attack. `tests/real-web.js` uses real models and the real search.

## Working in Unreal

Connectors and skills > Browse > For this PC adds the Unreal connector, and the connectors Claude has on this PC.

- `build`, `run_tests`, `playtest`, `play` and `read_log` use the project's own `Tools/*.bat` when it has them, else the engine's. Only those fixed commands run, never one the model wrote.
- `open_editor` starts the editor with Epic's own connector (the Unreal MCP plugin, part of 5.9) on port 8791. `editor_toolsets`, `editor_describe` and `editor_call` pass through to it. Its answers are shortened, because the full list of tools alone would fill a local model.
- An editor the user opened: type `ModelContextProtocol.StartServer 8791` in its console.

`tests/unreal.js` uses stand-ins. `tests/real-unreal.js` talks to a real editor.

## Working with Claude

Claude Code on this PC starts `bridge/server.js` as a connector. There is no open port, and the app does not have to be open.

    claude mcp add remai -- node C:\Users\johan\Documents\Projects\remai\bridge\server.js

- `local_job`: a task and file paths go in, the answer comes out. The PC reads the files, so Claude spends no tokens on them. `kind` (general, code, audit) picks the model set for that work under Settings on the project's page, or the default when nothing is set there (`modelFor` in `lib/projects.js`; the defaults are `jobModel`, `codeModel` and `auditModel` in `settings.json`), and `thread` groups related jobs. `wait: false` gives the number of the job at once. Cancelling the call in Claude stops the job, closing Claude does not. Another program, such as a build loop, stops its job by closing the connection. Each job is a chat in RemAI that can be watched and stopped. It is continued from Claude, not in the app. Projects hold only this work. A thread where nothing happened for 3 days is shown under Earlier work; its chats are not changed, so it comes back when Claude goes on with it. These jobs have no tools.
- `local_edit`: the same, but the model changes the files itself. `lib/edits.js` has the rules: only named files inside the project Claude works in, never `.claude`, `.git` and the like, all changes to a file fit or that file is left alone, every other byte stays as it was (the encoding and the end of each line are kept, `lib/files.js`), and a file someone else changed meanwhile is left alone. The earlier bytes are kept in `undo`, so the job page can put it back. A project can switch it off. With `check` it runs a command the user allowed for this project (or `build` and `test` in an Unreal project) and lets the model repair its own work, twice at most. An ordinary command also runs before the change; `fails_first` insists that it fails there. `change_tests` lets the job change tests. All a failed check said is kept in `outputs`.
- `local_search`: a question about the project. The model has only tools that read. `local_web`: a question for the web, with only a search and pages that the search, a page or the question named. `local_work`: a goal or a plan. What it did so far is kept in `work`, so it goes on after a cut-off, and separate copies are in `copies` until the job ends. Files named in `may_change` are the only ones it can touch. Tests and build settings are protected when there is a check. A plan commits its own files only, never what else is unsaved, and never pushes.
- `project_rules`: reads and writes the rules of the project Claude works in. The project's own documents stay in charge: a topic links to a heading there, and Claude is told when the heading is gone or `CLAUDE.md` changed. Local models have no way to write rules.
- `follow_job`: looks at a job, waits for it, stops it, answers or corrects it (`say`), or puts work that waits into the project (`apply`), by its number. Without a number it lists the latest.
- `shared_chats`: chats about this project, others you chose to share, and earlier jobs. What Claude reads here leaves this PC.
- `share_note`: writes a new file in `%APPDATA%\RemAI\shared`, which chats about a project can read. With `handover` it becomes where Claude left off in the project.

`lib/shared.js` guards the shared folders: nothing outside them, no files that can hold secrets. `bridge/jobs.js` splits long files and keeps what a job was asked, its finished parts and its result in `%APPDATA%\RemAI\jobs`. `bridge/worker.js` runs one job as a program of its own, and writes what ended one early to `errors.txt` in the same place. `tests/bridge.js` covers it with the app open, `tests/jobs.js` without. `tests/work.js` covers searches, goals and plans, `tests/plan.js` how they look in the app, and `tests/handover.js` everything that makes handing over cheap. `tools/bench.js` compares models.
