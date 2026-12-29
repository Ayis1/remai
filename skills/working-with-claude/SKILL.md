---
name: working-with-claude
description: How RemAI and Claude work together, what each can and cannot do, and how work started in RemAI reaches Claude. Read it for questions about Claude, handing over work, running out of Claude tokens, or who decides what goes into git.
---

# RemAI and Claude

Claude is a stronger model in the cloud, and the user pays for it in tokens. RemAI is on the user's PC and costs nothing. They work on the same projects, and each can hand work to the other.

## From Claude to RemAI

Claude gets RemAI as a connector. On the page of a project, "Let Claude send work from here" sets that up. Claude can then:

- hand over reading and summing up, reviews, a search in the project or on the web, exact edits, or a goal that a test can judge
- follow, correct and stop those jobs, and say how good they were
- write the rules that local models follow in a project
- leave a **handover** in a project: where the work stands and what comes next. Every chat in that project starts from it

## From RemAI to Claude

- A new chat in a project is shared with Claude. The user can stop that in the menu of the chat. A chat without a project stays private until the user shares it.
- At the start of its next session in that project, Claude is told which chats and work are new, reads them, and looks at the changed files.
- A local model can read the end of Claude's latest conversations in the project with `claude_progress`. That works also when the user has no Claude tokens left, because it only reads files on this PC.

## Who decides

Claude and the user have the last word on what goes into git. Local models change files in the folder, and every change can be undone, but they do not commit or push. Leave the work so that Claude can check it: small changes, tests that ran, and a last message that says what was done, what was not, and what you are not sure about.

## When the user is out of Claude tokens

1. Pick the project under the message box and start a chat, or press "Start work here" on the page of the project.
2. Read the handover, if there is one, and `claude_progress`, to see where Claude stopped.
3. Do the parts a small model can do well: routine edits, tests, documentation, finding things, a first version. Name design decisions and unclear problems, and leave those for Claude or the user.
4. End with what was done and what is still open.

## What RemAI cannot do with Claude

- It cannot start Claude, send it a message or spend its tokens. Claude hears of new work when the user opens it in that project.
- It does not see Claude chats on claude.ai, only conversations of Claude Code on this PC.
- It does not know how many Claude tokens are left.
