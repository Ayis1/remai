# What RemAI can and cannot do

Every change that adds a feature or lifts a limit updates this page in the same commit.

- [Work for a local model](#work-for-a-local-model)
- [How work is checked](#how-work-is-checked)
- [Projects](#projects)
- [Together with Claude](#together-with-claude)
- [Chats](#chats)
- [The web, connectors and skills](#the-web-connectors-and-skills)
- [Models and the graphics card](#models-and-the-graphics-card)
- [What it cannot do yet](#what-it-cannot-do-yet)

## Work for a local model

Claude gives these through the connector. Goals, questions and reviews you can also start yourself, on the page of a project.

- **Jobs** (`local_job`): read, sum up, review or draft from files Claude only names, so their text costs Claude nothing.
- **Changes** (`local_edit`): the model edits named files in the project. Claude gets the exact changes back. What fits is kept, and Claude is told which files were left as they were.
- **Search** (`local_search`): where something is or how it works, answered with files and lines. The model looks around by itself and changes nothing.
- **Web research** (`local_web`): short notes with the address of every source. The project, its files and its rules stay out of it.
- **Goals** (`local_work`): the model searches, reads, changes files, runs the check and goes on in fresh rounds, with notes of what it tried, until the check passes. It stops when nothing gets better, or at a limit on rounds or hours. It can get several fresh attempts.
- **Plans, also overnight** (`local_work` with `plan`): one step at a time, each checked, put into the project and committed before the next. It stops at the first step that does not work, and passes over a step that an earlier one did already.
- **One plans, another writes** (`plan_with`): another model reads the project and writes a plan before the work begins.
- **A separate copy**: goals and plans are worked on in a temporary copy of the same git repository. The result goes into the same branch when it is finished and fits, also next to changes somebody else made meanwhile. Otherwise it waits, and nothing is overwritten.
- **Many jobs in one call** (`local_jobs`), sorted by model, so models are loaded less often.
- **Ready-made jobs** (`ready_job`): commit messages, reviews, changelogs, log summaries, tests and comments. In Claude Code they are also commands, such as `/mcp__remai__review`.
- **Git changes** (`git`): name a commit, a branch, two points, or what is not committed yet, and RemAI collects the lines and the code around them.
- **Pictures** (`pictures`): screenshots of a game, an interface or an error. A model that cannot see is not used for it.
- **Answers in a fixed form** (`form`): Claude gives a JSON schema and gets valid data.
- **One answer from a long job**: files that do not fit together are read in parts, and a last step joins the answers. What every part needs (`look_at`) is read once.
- **Going on from an earlier job** (`continues`): the model gets what was asked, what came of it, and the files as they are now.
- **The cost first** (`only_cost`): how much a job would read, about how long it takes and what is waiting before it, learned from earlier jobs.
- **Claude chooses how much comes back**: only how it ended, a summary, or every line, and the rest on request.
- **In the background** (`follow_job`): Claude can look how far a job is, wait for it, correct it or stop it, also from another session. Without a number it waits for the job of its project that is next to finish.
- **Questions and corrections**: a job may ask one question, which you or Claude answer. Both can send a note to a job that is running.
- **It goes on when Claude closes**, and is taken up again where it was cut off.
- **The queue**: what runs, what waits and what did not work. You can change the order, pause everything, stop a job, or try one again in the same words. Your own chats go before waiting jobs.
- **At set times**: a review of what is new, a question, a goal or work from Claude, on the days and at the time you choose, once a day or as often as every 30 minutes until midnight. A switch turns each one off and on. Windows starts it, so the app can be closed, and it can wake the PC.

## How work is checked

- **The least code that does the task**: a model that writes code is told to use what the project and the language already have, to build nothing that was not asked for, and never to cut checks, error handling or security. A short form of Ponytail's rules, see `docs/LAZY.md`.
- **Check and repair**: after a change a command such as `npm test` runs, or the build and tests of an Unreal project, and the model may repair its work. Claude can only ask for a command. You allow it once, on the project's page.
- **Work that only looks done is caught**: a checked job may not change the tests or build settings next to the code. Claude is told whether the check failed before the change, and skipped tests, empty functions, missing assertions, switched-off warnings and large deletions are pointed out.
- **Answers are held to what was read**: an answer without an opened file or page, or with places and addresses that do not exist, is sent back once. What is still wrong is pointed out.
- **Reviews with proof**: a long file is judged a few functions at a time. Every finding quotes its line, RemAI checks that the line is there, and the model then tries to disprove each finding. Only what holds comes back, with a note of what was dropped.
- **Reviews think first**, for a model that can, because that found more mistakes in every real test. `think: false` skips it.
- **Thinking with a limit**: it always stops in time to leave a quarter of the memory for the answer, which then builds on the thoughts so far.
- **A model that only reads is told to write**: after a while without a change it hears that nothing is written yet. A new round gets what the rounds before it read, so it does not start all over.
- **A model that goes in circles is stopped**: the same call with the same result, or one error after another, gets one hint and then an end.
- **A model that is stuck is noticed**, in jobs after 90 seconds without a word and in chats after two minutes. A job goes on with the smaller model. A chat says so and frees the memory.
- **Broken tool calls are repaired**: calls written as text, wrong names and wrong arguments.
- **Long work fits in memory**: old results are shortened first, then the earlier part is summed up. The task itself always stays. This holds for chats too.
- **Keep or undo**: file by file and block by block, on a job and in a chat, and back again. In a file somebody changed since, only that place is touched. Claude is told what you undid.
- **Tidy up**: name the project's own formatter (Prettier, clang-format and so on), and it runs on what a model changed, before the check. Only what it does around the changed lines is kept.
- **It waits for Unreal**: a goal that builds waits while the project is open in the editor or the game, for eight hours at most, and gives the graphics card back meanwhile.

## Projects

- **Rules** (`project_rules`): short rules that every job and project chat is given, links to parts of the project's own documents, and files the models may not change. Claude drafts them. You see every change, and can edit or undo it.
- **Suggest**: a local model reads the documents and proposes rules, topics, files not to be changed and checks. What it cannot show in a document is thrown out before you see it. You pick what is kept.
- **Corrections become rules**: when Claude corrects the same kind of mistake three times, RemAI suggests a rule.
- **Commands with your rules**: how much a model may run by itself: only what you allowed (the default), ask you first, or nearly everything. In the last case RemAI still asks before a command that reaches out of the project, goes to the internet, deletes files, or changes git or Windows. Only you can say yes, never Claude. When Claude tells a job that waits for your yes what to do instead, it goes on without the command. What a command changed is shown and can be undone.
- **A model per kind of work**: everyday, coding and reviews, per project or as a default.
- **A map of the project**, about 1,000 tokens with the most used files and what they define, for searches, goals and project chats.
- **Everything is on screen**: each job stands under its project and thread, with its progress, tokens, time and code changes.
- **What it saved**: Claude says whether a result was used, corrected or thrown away. The page of a project shows an estimate: what Claude would have read and written, less what it sent, read and did again.
- **Unreal**: a connector that builds, tests, playtests and reads the log.

## Together with Claude

- **Claude knows when to use it**: at the start of a session it is told what suits the local models, which model does what here, and whether the project has rules and checks.
- **Claude in a chat**: pick Claude next to the send button, or press "Ask Claude" on a project's page, and your own Claude Code answers there, with the tools of the project and up to the part of your limit you allow. The next message can go to a local model again, which knows what Claude said.
- **Open in Claude**: such a chat is a real conversation of Claude Code. The button at the top goes on with it in Claude Desktop.
- **Claude answers when you name it** in a chat about a project: an open session wakes up, one that works gets the message at the end of its turn, and otherwise the next one that starts gets it first. The answer comes back in the same chat. The top of the chat says what really happened: waiting, got it, read it, answered, or not connected.
- **A message to one conversation**: the open conversations of Claude stand on the page of the project, above its work. Press one to write to it. Its name then stands in the message box, and it answers in the same chat. A conversation you link (`link_project`) gets all messages that name Claude. When one does not answer within half an hour, another one gets the message too.
- **A project in Claude Desktop**: RemAI finds the one that works in the same folder, shows it on the project's page and opens it. A message that names Claude goes to an open thread, which passes it on to the main chat.
- **Both ways**: a chat about a project is shared with Claude, and so is work you start in RemAI. Claude is told once what was done and which files changed, and decides what goes into git. It can leave a handover, which every chat in the project starts from.
- **To your Claude project**: when a project of Claude Desktop works in the same folder, it stands below Claude in the list of models, and on the page of the project with **Write to it**. The message goes to a thread of it that is open on this PC, which passes it on to the main chat, and the answer comes back in RemAI. Without an open thread it waits. The line below the message box always says where a message lands.
- **Get work from Claude**, the first choice under "Start or schedule work": on a timer or once, RemAI asks your own Claude Code whether there is something to do. Claude reads the project, the latest conversations and git, and hands out one task or says that there is none. A local model does it, and Claude says that it is done or what is missing, three times at most.
- **Claude first, then local**: "Prioritise Claude limit" lets your own Claude Code do the goals you start, until a part of your limit is used. A local model then goes on in the same files, and Claude comes back when the limit starts anew.
- **Without Claude**: a model can read Claude's last conversations about the project and the state of git, on this PC, and go on from there.
- **Setting up Claude**: the window with models installs Claude Code and signs you in with a press. RemAI never sees the sign-in. The same place shows how much of your plan is used. Numbers older than ten minutes are asked for again when you look, which costs one very small question to Haiku.
- **Test the link**: a button in the settings of a project looks whether Claude can start RemAI in that folder, whether it hears you, whether RemAI can still read what Claude Code keeps, and whether the app and the connector are the same version. It asks Claude nothing, so it costs no tokens.
- **Claude says how it went**: with its next job Claude passes what it did with the last result: used, corrected or thrown away. That counts what was really saved, and corrections that keep coming back become a rule you can accept.
- **The Chat tab of Claude Desktop**: "Connect" under Connectors and skills adds RemAI there. Its chats have no folder, so they name the project they are about.

## Chats

- **Everything visible**: the thinking, the odds of every token, the speed and the exact request. While a model writes code for a tool, you see the lines as they come.
- **About a project**: pick one in the message box, or press + next to its name. The model reads and changes that project only. It can start a goal too, with your yes.
- **Files and pictures**: pick, drop or paste them. A file is sent whole, and RemAI says so when it is more than the model can keep in mind.
- **A model loads with the first message to it**, not when it is picked, so that you can look around.
- **How much it thinks**: at the top of the menu of the model, with the levels it has, remembered for each.
- **A plan first**, from the plus in the message box: the model looks around and proposes, and has no tool that could change something until you say go ahead.
- **Back to an earlier point**: from any message of yours, with the files as they were then or without. It can be taken back until you send the next message.
- **Split screen**: the model makes a small app that runs next to the chat, sees its errors and repairs it. JavaScript and HTML in an answer have a Run button. The program of a project can be started, with your yes, and its page on localhost is shown there.
- **A version number**: next to the name RemAI, like 1.0.3. The last part goes up by itself with every change, the middle part with a new feature, the first with a big change. The update says from which version to which. Hover over it for the exact code of the version, for a report of a fault.
- **Updates with one press**: RemAI looks on GitHub every half hour. When a newer version passed its tests there, the side bar shows Update. The window lists what changed, and one press installs it: it waits until no job or answer runs, closes RemAI and opens it again. When it fails, your version stays and the window says why.
- **Shortcuts**: write `/` for saved prompts such as `/explain`, with a place for the details of the moment. Every skill that is switched on is a shortcut too: `/name` gives the model its instructions with your message, so also a small model follows it.
- **Ponytail**: `/ponytail` (with `lite`, `ultra` or `off`), `/ponytail-review`, `/ponytail-audit`, `/ponytail-debt` and `/ponytail-help` come along as skills, which you can switch off or remove. The Settings of the Queue show the rules that jobs follow, with a switch.
- **It knows what it is**: every model is told what RemAI is and what it can do in this chat, made from the tools it really has. Two skills are its manual.
- **Search in a project** by text or pattern, with the lines around each hit and a true count. A long result keeps its beginning and end, and the model can search the rest.
- **Save** a chat or a job as Markdown to read, or as JSON with everything in it.
- **Messages from Windows** when a job or chat waits for you, did not work, or is done after a long time. Each kind can be switched off.

## The web, connectors and skills

- **The web when it is needed**: the model decides itself when to search. A switch takes the web away.
- **RemAI's own search** works in a hidden browser, without your logins and without a key. Wikipedia, GitHub and Stack Overflow are asked directly. When it finds nothing useful, or a site says no, Exa and then Tavily step in, unless you switched that off. Fold out a step to see who searched.
- **Skills and connectors (MCP)**: from a library, from the setup you paste, made with the help of a model, or looked for in a chat. Each only with your yes. One that needs a key is left to you.
- **Skills stay where they belong**: a skill can belong to one project, and then only chats about that project see it.

## Models and the graphics card

- **Find, download and remove** models from ollama.com and from Hugging Face, uncensored ones included, with the size and whether it fits this PC. One from Hugging Face is tested for chat and tools, and jobs use it only when it passed.
- **First steps**: when Ollama or a model is missing, the start page shows what to do, with models that fit your card.
- **Speed**, at the bottom of the side bar for the whole app: four rising bars from slow to fast. More speed for the models leaves less of the PC for everything else.
  - Max uses the graphics card as well as it can. Best when you are away.
  - Balanced uses up to half of the graphics card.
  - Low keeps off the card: models run on a few threads of the processor behind everything else, use the memory that is free, and read the rest from the SSD.
  - Minimal holds at most 6 GB of memory, and reads nearly all from the SSD.
  - Any model runs at any speed, whatever its size. Under each bar stand the tokens a second of the model's last answer at that speed, and below, how much of it sits on the card, in memory and on the SSD.
  - A change during an answer: the step that runs is finished as it is. The new speed counts from its next step, or from your next message.
  - Off the card, reading comes first and can take many minutes with a big model. The chat shows how far it is.
  - **Fitting** a model covers every speed at once: it finds how many layers fit at Max and at Balanced, and measures Low and Minimal.
- **More of a model on the card**: RemAI tries how many layers of a big model go on the card before it gets slower, and uses that from then on. When something else needs the card, such as a game or the Unreal editor, it gives layers back.
- **Reads faster**: a model that does not fit whole reads in larger pieces and guesses fewer words ahead, which made Qwen 4 write about a third faster on an RTX 4080 SUPER.
- **Memory that fits the work**: a model keeps 16,384 tokens in mind. Goals, jobs that think, and jobs whose files need it get 32,768. Claude can ask for another size (`memory`).
- **Settings per model**: temperature, how much it thinks and keeps in mind, and extra instructions. For code without thinking RemAI uses a calmer temperature by itself.
- **The card is given back**: a job's model stays loaded for a minute, for the next job. It goes at once when nothing waits and a game or Unreal needs the card.
- **It waits for the card**: when another program fills it, a goal or a plan waits for up to an hour. For a quick job Claude is told, and does that part itself. When a first word takes long in a chat, it says which program holds the card.

## What it cannot do yet

**The models**

- They are small. They make mistakes and miss real bugs, so somebody has to check anything that matters.
- One model answers at a time, so jobs wait for each other, and a chat waits for the answer a job is writing.
- What is summed up in longer work loses details. In `local_job`, files that do not fit are read in parts that do not see each other.
- They are given the project rules, but small ones still break them. Only the files under "Not to be changed" are enforced. Rules a model suggests can be misread too.
- A model can know what RemAI is and still get it wrong, or search when it did not need to.
- PDF files cannot be given to a model. Pictures can, up to six at a time and at most 2,048 pixels wide or high, so very small text gets lost.
- Models on Hugging Face that are cut into several files cannot be loaded. The test of a new model is short: passing it does not make the model good.

**The graphics card**

- **Any card**: the memory and load of a card of NVIDIA are read with its own tool, those of a card of AMD or Intel through Windows. No model is refused for its size: one that is bigger than the memory can be downloaded, and the list says that it will be very slow.
- When another program holds most of the card, a big model works mostly on the processor, two to four times slower.
- The best split of a model holds for the sizes of memory it was tried with. When a program takes much of the card after the model was loaded, the model gets slower until it is loaded again.
- At Balanced the card is still at work, so other heavy graphics work feels it. At Low and Minimal models are slow, also when nothing else runs. Measured on a Ryzen 7 7800X3D with 64 GB: a 37 GB model with experts wrote 5 tokens a second with 10 GB of memory to use and one in two seconds with 3 GB, and a 19 GB model without them wrote about one a second. A long text can take many minutes to read, and RemAI waits up to an hour for a word. An answer that is being written when the switch is turned is finished first.
- The speed in the lists is that of the last ten answers, and starts anew after a fitting. The speed the fitting shows is for writing code; plain text can be a third slower.

**Checks and changes**

- Without a check nothing proves that a goal is reached: it ends when the model says so.
- A check, a formatter and a command run with your rights, together with the code the model just wrote. Nothing fences them in.
- Which commands need your yes is judged by their text. A program they start can do more than its name says. Files that git ignores are not watched, and a command that does not end is stopped after 5 minutes.
- The signs of false success are patterns in the text. They can miss a trick, and can point at something harmless.
- A review with proof drops false alarms, but it cannot find what the first look missed.
- A separate copy needs a git repository with a commit. Unreal projects that are built, very large repositories and those with submodules are worked on in their own folder.
- A goal cannot delete or rename files. A deletion by a command is taken back in a separate copy, and pointed out elsewhere.
- When the formatter fails, takes more than a minute, or only makes sense for the whole file, the code stays as the model wrote it.
- Local models do not commit or push by themselves. A git command that would always asks you.
- Going back in a chat does not undo what connectors did, what commands did outside the project, or files somebody changed since.

**Jobs**

- `local_job` and `local_edit` see only the files they were given. Only `local_web` has the web.
- A job that was cut off is taken up again only when a Claude session starts or asks for it, within a day and three tries at most. After a cut-off during a build or test, the change stays but nobody has checked it.
- A job more than two weeks old cannot be tried again from the app.
- Work at set times needs the PC on or asleep, and you signed in to Windows. What was missed starts when the PC is back.
- Messages from Windows come only while RemAI is open.
- Jobs do not record the odds of each token, to save time. The Tokens tab of a job has a button that turns it on.
- Savings are an estimate, with 3.5 characters to a token. Which corrections are alike is judged by the words Claude used.

**Claude**

- It can be woken up only where a session of Claude Code is open in the project, is not older than the connection, and is not a one-off `claude -p`. After six hours without a word it gets the message with your next one instead. The Chat tab of Claude Desktop cannot be woken at all.
- Whether Claude answers is up to Claude. The top of the chat says when it has not.
- Picked in a chat, Claude does not see pictures. After you change an earlier message it begins anew with what was said before, up to about 40,000 characters.
- What you write in Claude Desktop after "Open in Claude" is not shown in RemAI. It needs Claude Code 2.1.285 or newer.
- "Prioritise Claude limit" is only for goals started in RemAI. How much of the limit is used comes from a line of Claude Code that is not documented, so it can stop working with an update. RemAI then uses local models and says so.
- Getting work from Claude uses your plan each time, also when there is nothing to do. When Claude cannot look at finished work, or sent it back too often, the work waits until you put it in. Nothing is committed.
- What Claude did is read from its saved conversations on this PC. If Claude Code changes how it saves them, that stops working. "Test the link" in the settings of a project says so.
- The main chat of a project in Claude Desktop is reached only through one of its threads that is open on this PC. A project whose threads all work in the cloud is not found.

**The web and small apps**

- RemAI's own search never gets around a site that asks for a human, a login or a pause, and does not read PDF files. The backup can.
- Jobs cannot use your own keys for Exa and Tavily. They use Exa without a key.
- Small apps are one page without the internet. JavaScript and HTML run there, other languages do not.
- The split screen shows apps, code from an answer and programs that RemAI started, not a page whose address you type.

**The system**

- Windows only, with Ollama as the only engine.
