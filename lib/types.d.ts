// The shapes that cross from one program of RemAI to another, or stay on disk in %APPDATA%\RemAI.
// The app, Claude's connector, the workers and the hook all read and write them, so they are written down once, here.
// Only what the code leans on is spelled out. `Rest` lets through what one part adds for itself.
// The interface gets them through app/state/types.ts. Plain JavaScript uses them with: /** @type {import('./types').Chat} */
export type Rest = { [key: string]: any };

/* ---------- conversations/<id>.json ---------- */
export interface Block extends Rest {
  old?: string;
  now?: string;
  line?: number;
  kept?: boolean;
  undone?: boolean;
}
/** One file a model changed, with the places in it. */
export interface Changed extends Rest {
  path: string;
  made?: boolean;
  blocks: Block[];
  kept?: boolean;
  undone?: boolean;
  title?: string;
}
export interface Part extends Rest {
  kind: 'thinking' | 'text' | 'tool' | 'writing';
  text?: string;
  tool?: string;
  args?: any;
  /** Of a tool: asking, running, done, failed or refused. */
  status?: string;
  result?: string;
  changes?: Changed[];
}
/** What an answer cost. Times in milliseconds. */
export interface Stats extends Rest {
  tokens: number;
  thinking?: number;
  promptTokens?: number;
  writeMs?: number;
  totalMs?: number;
  perSecond?: number;
}
export interface Message extends Rest {
  role: 'user' | 'assistant';
  content: string;
  /** Replies have one. Their token view is traces/<id>.json. */
  id?: string;
  at?: number;
  model?: string;
  parts?: Part[];
  /** Only a finished reply has them. One that was stopped has `stopped`, one that failed `error`. */
  stats?: Stats;
  stopped?: boolean;
  error?: string;
  /** Earlier tries of this reply. */
  versions?: Message[];
}
/** What Claude did with the result, see Jobs.rate in bridge/jobs.js. */
export interface Verdict {
  how: 'used' | 'corrected' | 'thrown_away';
  why: string;
  at: number;
}
/** The part of a chat that makes it a job. The same chat without it is a chat of the user. */
export interface Job extends Rest {
  state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped' | 'lost';
  kind?: 'general' | 'code' | 'audit';
  /** The id of the project it belongs to. */
  project?: string;
  thread: string;
  task?: string;
  model?: string;
  startedAt: number;
  endedAt?: number;
  /** Tokens the local model read and wrote, which Claude did not have to. */
  read?: number;
  wrote?: number;
  /** Characters that went to Claude and came from it, for the honest count of what was saved. */
  claude?: { sent: number; got: number };
  changes?: Changed[];
  verdict?: Verdict;
}
export interface Row extends Rest {
  id: string;
  title: string;
  updatedAt: number;
  project?: string;
  job?: Job;
  shared?: boolean;
  to?: string;
}
export interface Chat extends Row {
  messages: Message[];
  createdAt?: number;
  /** While a worker is on it, the time of its last sign of life. */
  beat?: number;
}

/* ---------- jobs/<id>.json: what the connector keeps about a job, apart from its chat ---------- */
export interface JobRecord extends Rest {
  /** The same id as the chat of the job. Claude gets the first eight characters as its number. */
  id: string;
  title: string;
  /** What Claude asked for, as the tool got it. */
  wish: Rest;
  /** Where it was asked: the folder Claude worked in, and its session. */
  from: { folder: string; session?: string };
  askedAt: number;
  /** A worker writes this while it is alive. */
  activeAt?: number;
  /** How often it was taken up again after being cut off. */
  tries?: number;
  /** When it ended. Without it the job is still to do. */
  over?: number;
  result?: Rest;
}

/* ---------- projects.json ---------- */
export interface Check {
  command: string;
  state: 'asked' | 'yes' | 'no';
}
export interface Talk extends Rest {
  id: string;
  title: string;
  open?: boolean;
  busy?: boolean;
  hears?: boolean;
  /** The main chat of a Claude project. */ lead?: boolean;
}
export interface Project extends Rest {
  id: string;
  name: string;
  folder: string;
  addedAt?: number;
  /** false: jobs from Claude may only read here. */
  edit?: boolean;
  /** How freely models may run commands: listed, ask or wide. See lib/commands.js. */
  commands?: string;
  checks?: Check[];
  /** "Prioritise Claude limit" and its settings. */
  claude?: { on?: boolean; limit?: number; model?: string };
  /** Added for the interface, not kept: whether Claude is set up here, and whether it hears. */
  linked?: boolean;
  hears?: boolean;
  talks?: Talk[];
}

/* ---------- line/: who may use the graphics card, see lib/line.js ---------- */
export interface Ticket extends Rest {
  id: string;
  /** 0 goes first (a chat of the user), 1 is a job. */
  rank: number;
  at: number;
  pid: number;
}

/* ---------- the rest ---------- */
export interface Model extends Rest {
  name: string;
  size: number;
  loaded?: boolean;
  thinking?: boolean;
  always?: boolean;
  levels?: string[];
  usual?: string;
  tools?: boolean;
  sees?: boolean;
}
export interface Time extends Rest {
  id: string;
  title: string;
  project: string;
  what: string;
  at: string;
  days: number[];
  every?: number;
  off?: boolean;
}
export type Token = [text: string, phase: 't' | 'a' | 'u' | 'c', ms: number, p?: number | null, alts?: [string, number][]];
/** traces/<reply id>.json */
export interface Trace extends Rest {
  id: string;
  tokens: Token[];
  startedAt: number;
}
/** One line of what "Test the link" found. ok null: nothing to judge by. */
export interface Found {
  name: string;
  ok: boolean | null;
  why: string;
}
