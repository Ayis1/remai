# What was tried for real

The tests in `tests/` play the model with a stand-in. They show that RemAI does what it should when the model does. They do not show what a real model does. This page lists what was tried with real models, the real Claude Code and the real PC, and what was not.

A line is added when something is tried, with the date, the commit and what came of it. A change to that part of RemAI makes its line old, so the line says which commit it was.

The PC: Ryzen 7 7800X3D, 64 GB, one graphics card with 16 GB. The models: gemma4:12b for everyday work, qwen3.8:27b for code, qwen4:35b-a3b for reviews.

## Tried, and it worked

| What | When | Commit | What came of it |
| --- | --- | --- | --- |
| Jobs from Claude: an answer over files, a fixed form, a ready-made job, parts joined into one, a search in the project, a goal with a check, a plan | 28 Dec 2026 | 98b0558 | All seven ran with `node tests/real-jobs.js proof form ready join search goal plan`. One fault was found and repaired. |
| A change to C++ in the MMO project, in a separate copy | 29 Dec 2026 | ccf04d6 | Three files that were described exactly, the test written first: one round, 3 minutes. |
| The best split of a big model between card and processor | 29 Dec 2026 | 3d3750a | qwen3.8:27b: 57 of 66 layers on the card at 16,384 tokens of memory. Ollama's own split was more careful and slower. |
| RemAI's own web search, in a hidden window | 28 Dec 2026 | a14a065 | Results 3 of 3 times. A plain request got a question for a human 2 of 3 times, which is never worked around. |
| A connector that the user pastes into a chat is added by the model | 29 Dec 2026 | bb6c5b7 | With forma-3d and qwen4:35b-a3b. |
| Pictures that a connector returns show in the chat and go to a model that sees | 29 Dec 2026 | bb6c5b7 | With forma-3d and qwen3.5:9b. |
| "Test the link" on real projects | 30 Dec 2026 | 8981738 | MMO and remai: every check passed, the connector started and offered 13 tools. portfolio: named as not connected, which is right. |
| The speeds Minimal and Low on the processor alone, a question of about 1,900 tokens | 30 Dec 2026 | 5278b00 | Minimal, gemma4:12b: first word after 135 s, read at 16 tokens a second, written at 1 a second. Minimal, muse-glimmer-1.5:30b: first word after 486 s, read at 5 a second, written at 0.2 a second. Low, the same model: first word after 227 s, written at 1.6 a second. The chat was told how far the reading was, in two steps. The big model used its 40 tokens for thinking, so no text came. Not looked at: whether a CMD window shows. |
| A review by a local model of a file with five planted mistakes | 30 Dec 2026 | 3f0d2b8 | `node tests/real-jobs.js bugs`: it found 5 of 5 and named one line that was fine. It took 5 and a half minutes. |
| Balanced with muse-glimmer-1.5:30b, the same question | 30 Dec 2026 | 9b9ef6d | 17 layers on the card: first word after 23 s, read at 570 tokens a second, written at 0.7 a second. |
| A fitting that covers every speed, muse-glimmer-1.5:30b | 30 Dec 2026 | 9b9ef6d | 7 minutes 43 seconds in all. At 16,384 tokens of memory 45 of 53 layers and 18.6 tokens a second, where Ollama's own split of 41 gave 10.6. At 32,768 tokens 43 layers and 14.9 a second, before 9.3. Four tries for the first size and two for the second. Balanced measured 4.7 a second, Low 2.3. |
| The rules for the least code (`docs/LAZY.md`), with gemma4:12b only | 31 Dec 2026 | b912f98 | 24 small changes, all passed. Exact tasks came out the same size. A loosely worded one took a third fewer lines with the rules: 49 instead of 73 over three runs. |
| Ponytail's commands as shortcuts, with gemma4:12b, sent the way the message box sends them | 31 Dec 2026 | 2eccf83 | `/ponytail-help` showed its list as it is. `/ponytail-review` found both planted faults and the class nobody needs, in Ponytail's form. `/ponytail-debt` listed the one marker. `/ponytail` wrote one line with a small check and said what it skipped. 9 to 31 seconds each. Not tried: `/ponytail-audit` on a whole project. |
| An update whose tests GitHub is asked about without the gh program | 31 Dec 2026 | b3284f5 | `npm run update` asked GitHub without signing in, got that the tests passed, and installed it. |

## Tried, and it did not work

| What | When | What came of it |
| --- | --- | --- |
| Bigger C++ work in the MMO project, such as new classes | 28 Dec 2026 | Failed. It stays with Claude. |
| A Windows sandbox around commands | 28 Dec 2026 | Unreal's build tool does not start in it. Dropped. |
| Pictures from a connector with qwen4:35b-a3b | 29 Dec 2026 | The model ran out of time, because ComfyUI held the graphics card. Not tried again. |

## Not tried yet

These are built and pass their tests with a stand-in. Nobody has seen them work for real.

- That no CMD window shows when a slow speed starts the second Ollama.
- The bar that shows how far a fitting is.
- A card that is not of NVIDIA: that its memory is read right, that a fitting works, and that the card is given back to a game. The reading through Windows was compared on the NVIDIA card here and gave the same size.
- The rules for the least code with the bigger models and on a real project.
- The speeds next to a game that runs.
- "Prioritise Claude limit" taking over at the very moment the limit is reached.
- A message that reaches a session of Claude Code which waits, and its answer in the chat, with the real Claude Code. The stand-in plays Claude Code's files.
- A night of work without anybody there: a plan of many steps from the evening to the morning.
- A download from Hugging Face, a message from Windows, and work at a set time, each for real.
- The wait for an Unreal editor that is open.
- How often Claude says what it did with a result. Up to 30 Dec 2026 it did so for 1 of 58 jobs. Since then it can say it together with its next job.

## How to try

Close nothing that the user runs, and wait until no chat, job or fitting uses Ollama.

- `node tests/real-jobs.js <names>`: jobs given the way Claude gives them. Every answer is written down.
- `npm run test:real`: a short run through the app with real models.
- `node tests/real-fit.js`, `real-aware.js`, `real-web.js`, `real-claude.js`: one part each. `real-claude.js` uses the Claude plan.

Each uses a data folder of its own that is thrown away.
