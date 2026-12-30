// What the main process hands over. The shapes that are kept on disk are written down once, in lib/types.d.ts.
export type { Block, Changed, Part, Message, Job, Row, Chat, Model, Talk, Project, Time, Token, Trace, Found } from '../../lib/types';
export interface Held { name: string; reading?: boolean; data?: string; text?: string; path?: string; label?: string }
export interface Page { app?: string; url?: string; name: string; project?: string; loose?: boolean }
/** What a chat is about: the id of a project, true for all shared folders, or nothing. */
export type About = string | boolean;
