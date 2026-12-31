---
name: ponytail-help
description: Says which of Ponytail's commands work in RemAI and what each one does. Use for /ponytail-help.
license: MIT
---

# Ponytail in RemAI

Show the user this list as it is, and add nothing.

| Write | What it does |
| --- | --- |
| `/ponytail` | From now on in this chat: the smallest change that fully solves the task. |
| `/ponytail lite` | Builds what was asked, and names the smaller way in one line. |
| `/ponytail ultra` | Also questions the request before building. |
| `/ponytail off` | Back to normal in this chat. |
| `/ponytail-review` | Looks for faults and for code that is not needed in the latest changes. Changes nothing. |
| `/ponytail-audit` | The same for the whole project, the most important first. Changes nothing. |
| `/ponytail-debt` | Lists the shortcuts in the code that were marked for later. |

Pick a project for the chat first, so that the model can read its files.

Jobs that write code follow a short form of these rules without being asked. The Settings of the Queue show them and can switch them off.

Not in RemAI: `/ponytail-task-to-pr` commits, pushes and writes on GitHub, which RemAI never lets a local model do. The `band` commands and `/ponytail-gain` belong to Claude Code. All of them work there, with Ponytail installed in Claude Code.

Ponytail is by DietrichGebert, MIT licence: https://github.com/DietrichGebert/ponytail
