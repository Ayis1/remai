// What the tools of a model are called, and what they were asked.
import type { IconName } from '../../components';

/** For each tool: its picture, and what is said while it runs, when it is done, and when it asks. */
export const STEP: Record<string, [pic: IconName, doing: string, did: string, wish: string]> = {
  web_search: ['search', 'Searching the web', 'Searched the web', 'Search the web'],
  open_page: ['globe', 'Reading a page', 'Read a page', 'Open this page'],
  find_files: ['folder', 'Listing files', 'Listed files', 'List files'],
  search_files: ['search', 'Searching the project', 'Searched the project', 'Search the project'],
  read_file: ['folder', 'Reading a file', 'Read a file', 'Read a file'],
  edit_file: ['rename', 'Changing a file', 'Changed a file', 'Change this file'],
  run_command: ['check', 'Running a command', 'Ran a command', 'Run this command'],
  run_check: ['check', 'Running the check', 'Ran the check', 'Run the check'],
  ask_question: ['book', 'Asking a question', 'Asked a question', 'Ask a question'],
  look_back: ['search', 'Looking at a long result', 'Looked at a long result', 'Look at a long result'],
  summary: ['book', 'Memory is nearly full, summing up the earlier part', 'Summed up the earlier part', ''],
  note: ['rename', 'Hearing a note', 'Heard a note', ''],
  show_app: ['play', 'Making an app', 'Made an app', 'Make an app'],
  change_app: ['play', 'Changing the app', 'Changed the app', 'Change the app'],
  start_server: ['play', 'Starting the program of the project', 'Started the program of the project', 'Start this program'],
  stop_server: ['play', 'Looking after the program', 'Looked after the program', 'Look after the program'],
  claude_progress: ['book', 'Reading where Claude left off', 'Read where Claude left off', 'Read where Claude left off'],
  start_work: ['tray', 'Handing over work', 'Handed over work', 'Hand over this work'],
  find_extras: ['plug', 'Looking for skills and connectors', 'Looked for skills and connectors', 'Look for skills and connectors'],
  add_extra: ['plug', 'Adding it', 'Added', 'Add this'],
  make_skill: ['book', 'Keeping a skill', 'Kept a skill', 'Keep this skill'],
  use_skill: ['book', 'Reading a skill', 'Read a skill', 'Read this skill']
};
// Who searched or read, from the last line of what came back. See run in lib/search.js.
export function through(result?: string): null | { name: string; why: string; backup?: boolean } {
  const t = /\[(?:Found|Read) with ([^\n]+)\]\s*$/.exec(result || '')?.[1]; if (!t) return null; const own = /^RemAI's own search(?:: (.+))?$/.exec(t); if (own) return { name: own[1] ? `RemAI, ${own[1]}` : 'RemAI', why: '' };
  const [, name, why] = /^(\w+), the backup(?:, because: (.+))?$/.exec(t) || [] as string[]; return name ? { name, backup: true, why: why ? `The backup stepped in, because: ${why}` : 'The backup' } : null;
}
export const ASKED: Record<string, string> = { query: 'Search', url: 'Address', path: 'File', html: 'Code', old: 'Replaced', new: 'With', from_line: 'From line', around: 'Lines around', regex: 'Pattern search', goal: 'Goal', content: 'Text' };
const NAMED: Record<string, string> = { cs: 'csharp', h: 'cpp', hpp: 'cpp', mjs: 'javascript', cjs: 'javascript', htm: 'html', yml: 'yaml', bat: 'dos', ps1: 'powershell', uproject: 'json' };
export const langFor = (tool: string, key: string, file?: string): string => { const end = /\.(\w+)$/.exec(file || '')?.[1]?.toLowerCase(); return /_app$/.test(tool) ? 'html' : /^(old|new|content)$/.test(key) ? NAMED[end!] || end || '' : ''; };
