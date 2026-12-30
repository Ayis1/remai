// What the main process hands over. Only what the interface leans on is spelled out.
type Rest = { [key: string]: any };

export interface Block extends Rest { old?: string; now?: string; line?: number; kept?: boolean; undone?: boolean }
export interface Changed extends Rest { path: string; made?: boolean; blocks: Block[]; kept?: boolean; undone?: boolean; title?: string }
export interface Part extends Rest { kind: 'thinking' | 'text' | 'tool' | 'writing'; text?: string; tool?: string; args?: any; status?: string; changes?: Changed[] }
export interface Message extends Rest { role: 'user' | 'assistant'; content: string; id?: string; model?: string; parts?: Part[]; stats?: Rest }
export interface Job extends Rest { state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped' | 'lost'; project?: string; thread: string; startedAt: number; changes?: Changed[] }
export interface Row extends Rest { id: string; title: string; updatedAt: number; project?: string; job?: Job; shared?: boolean; to?: string }
export interface Chat extends Row { messages: Message[] }
export interface Model extends Rest { name: string; size: number; loaded?: boolean; thinking?: boolean; always?: boolean; levels?: string[]; usual?: string; tools?: boolean; sees?: boolean }
export interface Talk extends Rest { id: string; title: string; open?: boolean; busy?: boolean; hears?: boolean; /** The main chat of a Claude project. */ lead?: boolean }
export interface Project extends Rest { id: string; name: string; folder: string; talks?: Talk[]; checks?: { command: string; state: string }[] }
export interface Time extends Rest { id: string; title: string; project: string; what: string; at: string; days: number[]; every?: number; off?: boolean }
export interface Held { name: string; reading?: boolean; data?: string; text?: string; path?: string; label?: string }
export interface Page { app?: string; url?: string; name: string; project?: string; loose?: boolean }
export type Token = [text: string, phase: 't' | 'a' | 'u' | 'c', ms: number, p?: number | null, alts?: [string, number][]];
export interface Trace extends Rest { id: string; tokens: Token[]; startedAt: number }
/** What a chat is about: the id of a project, true for all shared folders, or nothing. */
export type About = string | boolean;
