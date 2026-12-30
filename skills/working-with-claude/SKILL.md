---
name: working-with-claude
description: How RemAI and Claude work together, what each can and cannot do, and how work started in RemAI reaches Claude. Read it for questions about Claude, handing over work, running out of Claude tokens, or who decides what goes into git.
---

# RemAI and Claude

Claude is a stronger model in the cloud, and the user pays for it in tokens. RemAI is on the user's PC and costs nothing. They work on the same projects, and each can hand work to the other.

## From Claude to RemAI

Claude gets RemAI as a connector. On the page of a project, "Connect Claude" sets that up. A session that was open before has to be started again once. Claude can then:

- hand over reading and summing up, reviews, a search in the project or on the web, exact edits, or a goal that a test can judge
- follow, correct and stop those jobs, and say with its next job what it did with the last result. A command that needs a yes gets it only from the user, never from Claude
- write the rules that local models follow in a project
- leave a **handover** in a project: where the work stands and what comes next. Every chat in that project starts from it

## From RemAI to Claude

There are three ways, and the user picks one:

1. **Claude answers here, now.** The user picks **Claude** in the list of models next to the send button, or presses **Ask Claude** on the page of a project. Their own Claude Code answers in the chat, with the same tools a local model has here. It uses their Claude plan, up to the part of the limit set for the project. When Claude Code is not installed or not signed in, picking Claude opens the window with models, where both are done with a press. **Open in Claude** at the top of such a chat goes on with the same conversation in Claude Desktop, in the folder of the project. What is written there is not shown in RemAI. This is a conversation of its own, and never lands in a project of Claude Desktop.
2. **Claude Code hears of it.** In a chat about a project that is connected, the user names Claude in a message. A session of Claude Code in that folder gets the message: an open one wakes up, one that works gets it at the end of its turn, and otherwise the next one that starts gets it first. It answers in the same chat.
3. **A message to one conversation, or to a project in Claude Desktop.** Conversations of Claude that are open in the project stand on the page of the project, under **Conversations in Claude**, above the work. A press on one opens a chat to it. Its name then stands in the message box instead of the model, the message goes straight to it, and its answer comes back in the chat. A press on the name goes back to a model. When the folder belongs to a project in Claude Desktop, the page of the project here says **Claude project** with its name, and **Open in Claude** opens it. To write to its main chat, press **Write to it** there, or pick the project below Claude in the list of models. That message, and one that names Claude, goes to an open thread, which passes it on to the main chat of that project. Without an open thread on this PC it waits. Claude can take all messages itself when the user asks it to link this conversation with RemAI.

The top of the chat says how it stands: waiting for Claude, Claude got your message, Claude read it, Claude answered, or that Claude is not connected.

Also:

- A new chat in a project is shared with Claude. The user can stop that in the menu of the chat. A chat without a project stays private until the user shares it.
- Work that does not name Claude is only mentioned to Claude, once, with the files that changed.
- A local model can read the end of Claude's latest conversations in the project with `claude_progress`. That works also when the user has no Claude tokens left, because it only reads files on this PC.
- The Chat tab of Claude Desktop is connected under Connectors and skills. It has no folder, so the user names the project there. It hears of messages only when it uses RemAI.

## Who decides

Claude and the user have the last word on what goes into git. Local models change files in the folder, and every change can be undone, but they do not commit or push. Leave the work so that Claude can check it: small changes, tests that ran, and a last message that says what was done, what was not, and what you are not sure about.

## When the user is out of Claude tokens

1. Pick the project in the message box and start a chat, or press "Start or schedule work" on the page of the project.
2. Read the handover, if there is one, and `claude_progress`, to see where Claude stopped.
3. Do the parts a small model can do well: routine edits, tests, documentation, finding things, a first version. Name design decisions and unclear problems, and leave those for Claude or the user.
4. End with what was done and what is still open.

## What RemAI cannot do with Claude

- A local model cannot ask Claude by itself. Only the user can, in the ways above.
- It cannot wake Claude when no session is open in the project, or when the session is older than the connection.
- It does not see Claude chats on claude.ai, only conversations of Claude Code on this PC.
- How much of the Claude limit is used can be up to ten minutes old. The arrow next to the numbers asks again.
