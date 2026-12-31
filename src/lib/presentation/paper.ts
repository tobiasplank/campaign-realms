/**
 * A quest or document on the table (plan 20261221_plan_next_stage/07b): a view
 * of one page for this moment, in plain words, as sheet.ts makes it. The row
 * it lies in is read by every member, so it holds only what everyone sees
 * right now: no reference, no note, no later page. It never stands in "Shown
 * today".
 */
import { PAPER_KINDS, PAPER_SEALS } from '../campaign/paperLook';
import type { DocumentHand, DocumentImage, DocumentInk, DocumentKind, DocumentLine, DocumentSignature, DocumentWear, SealColor } from '../documents/document';
import type { ObjectiveState } from '../quests/quest';
import { hasOnly, isObject, isOneOf, isText, isUuid } from '../validate';
import { isMoment } from './moment';

/** As in the formats of documents and quests, which would come along as a whole (a test holds them together) */
export const PAPER_WEARS: readonly DocumentWear[] = ['worn', 'burnt', 'wet', 'torn'];
export const PAPER_HANDS: readonly DocumentHand[] = ['print', 'fine', 'plain', 'ornate'];
export const PAPER_INKS: readonly DocumentInk[] = ['blue', 'red', 'green'];
export const GOAL_STATES: readonly ObjectiveState[] = ['open', 'done', 'failed'];

export const PAPER_LIMITS = {
  title: 200,
  /** Category and origin of a quest, the names in it as long as they may be */
  kicker: 500,
  cover: 120,
  /** One page as it is shown; sheet.ts cuts earlier */
  text: 4000,
  pages: 400,
  sign: 200,
  signatures: 4,
  lines: 40,
  line: 120,
  amount: 40,
  goals: 50,
  goal: 2000,
  reward: 3000,
} as const;

export const PAPER_SOURCES = ['quest', 'document'] as const;
export type PaperSource = (typeof PAPER_SOURCES)[number];

export interface PaperGoal {
  text: string;
  state: ObjectiveState;
}

/** What is written on the page that lies open */
export interface PaperWriting {
  title: string;
  text: string;
  kicker?: string;
  sign?: string;
  signatures?: DocumentSignature[];
  lines?: DocumentLine[];
  sum?: string;
  image?: DocumentImage;
  hand?: DocumentHand;
  ink?: DocumentInk;
  /** Has to be deciphered */
  puzzle?: true;
  copy?: true;
  goals?: PaperGoal[];
  reward?: string;
}

export interface PaperPiece {
  type: 'paper';
  id: string;
  at: string;
  source: PaperSource;
  paper: DocumentKind;
  /** The page that lies open, from 0, and how many there are */
  page: number;
  count: number;
  wear?: DocumentWear;
  seal?: SealColor;
  /** The seal was broken */
  broken?: true;
  /** Null: the seal is whole, everyone sees only the envelope */
  writing: PaperWriting | null;
  /** What stands on the envelope */
  cover?: string;
}

const KEYS = ['type', 'id', 'at', 'source', 'paper', 'page', 'count', 'wear', 'seal', 'broken', 'writing', 'cover'];
const WRITING_KEYS = ['title', 'text', 'kicker', 'sign', 'signatures', 'lines', 'sum', 'image', 'hand', 'ink', 'puzzle', 'copy', 'goals', 'reward'];

const isShort = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const isMark = (value: unknown): value is true | undefined => value === undefined || value === true;
const optionalText = (value: unknown, max: number): value is string | undefined => value === undefined || isText(value, max);

/** A filled list whose entries all parse; undefined without one, null when anything is wrong */
function listOf<T>(value: unknown, max: number, parse: (item: unknown) => T | null): T[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return null;
  const items = value.map(parse);
  return items.every((item) => item !== null) ? items : null;
}

const parseSignature = (value: unknown): DocumentSignature | null =>
  isObject(value) && hasOnly(value, ['name', 'role']) && isShort(value.name, PAPER_LIMITS.sign) && isShort(value.role, PAPER_LIMITS.sign) ? { name: value.name, role: value.role } : null;
const parseLine = (value: unknown): DocumentLine | null =>
  isObject(value) && hasOnly(value, ['text', 'amount']) && isShort(value.text, PAPER_LIMITS.line) && isShort(value.amount, PAPER_LIMITS.amount) ? { text: value.text, amount: value.amount } : null;
const parseGoal = (value: unknown): PaperGoal | null =>
  isObject(value) && hasOnly(value, ['text', 'state']) && isText(value.text, PAPER_LIMITS.goal) && isOneOf(GOAL_STATES, value.state) ? { text: value.text, state: value.state } : null;

/** As pictures of quests and documents store them */
const ASSET_PATH = /^[A-Za-z0-9_-][A-Za-z0-9_./-]{0,255}$/;
const AES_KEY = /^[A-Za-z0-9+/]{43}=$/;

function parseImage(value: unknown): DocumentImage | null {
  if (!isObject(value) || !hasOnly(value, ['path', 'key', 'ink'])) return null;
  const { path, key, ink } = value;
  if (typeof path !== 'string' || !ASSET_PATH.test(path) || path.includes('..') || typeof key !== 'string' || !AES_KEY.test(key) || typeof ink !== 'boolean') return null;
  return { path, key, ink };
}

function parseWriting(value: unknown): PaperWriting | null {
  if (!isObject(value) || !hasOnly(value, WRITING_KEYS)) return null;
  const { title, text, kicker, sign, sum, hand, ink, puzzle, copy, reward } = value;
  if (!isText(title, PAPER_LIMITS.title) || !isShort(text, PAPER_LIMITS.text)) return null;
  if (!optionalText(kicker, PAPER_LIMITS.kicker) || !optionalText(sign, PAPER_LIMITS.sign) || !optionalText(sum, PAPER_LIMITS.amount) || !optionalText(reward, PAPER_LIMITS.reward)) return null;
  if ((hand !== undefined && !isOneOf(PAPER_HANDS, hand)) || (ink !== undefined && !isOneOf(PAPER_INKS, ink)) || !isMark(puzzle) || !isMark(copy)) return null;
  const signatures = listOf(value.signatures, PAPER_LIMITS.signatures, parseSignature);
  const lines = listOf(value.lines, PAPER_LIMITS.lines, parseLine);
  const goals = listOf(value.goals, PAPER_LIMITS.goals, parseGoal);
  const image = value.image === undefined ? undefined : parseImage(value.image);
  if (signatures === null || lines === null || goals === null || image === null) return null;
  return {
    title,
    text,
    ...(kicker ? { kicker } : {}),
    ...(sign ? { sign } : {}),
    ...(signatures ? { signatures } : {}),
    ...(lines ? { lines } : {}),
    ...(sum ? { sum } : {}),
    ...(image ? { image } : {}),
    ...(hand ? { hand } : {}),
    ...(ink ? { ink } : {}),
    ...(puzzle ? { puzzle } : {}),
    ...(copy ? { copy } : {}),
    ...(goals ? { goals } : {}),
    ...(reward ? { reward } : {}),
  };
}

export function parsePaperPiece(value: unknown): PaperPiece | null {
  if (!isObject(value) || value.type !== 'paper' || !hasOnly(value, KEYS)) return null;
  const { id, at, source, paper, page, count, wear, seal, broken, cover } = value;
  if (!isUuid(id) || !isMoment(at) || !isOneOf(PAPER_SOURCES, source) || !isOneOf(PAPER_KINDS, paper)) return null;
  if (typeof page !== 'number' || typeof count !== 'number' || !Number.isInteger(page) || !Number.isInteger(count) || page < 0 || page >= count || count > PAPER_LIMITS.pages) return null;
  if ((wear !== undefined && !isOneOf(PAPER_WEARS, wear)) || (seal !== undefined && !isOneOf(PAPER_SEALS, seal)) || !isMark(broken) || !optionalText(cover, PAPER_LIMITS.cover)) return null;
  const writing = value.writing === null ? null : parseWriting(value.writing);
  // An envelope tells nothing about its inside, not even how long it is
  if (value.writing === null ? count !== 1 || broken : !writing || cover !== undefined) return null;
  return { type: 'paper', id, at, source, paper, page, count, ...(wear ? { wear } : {}), ...(seal ? { seal } : {}), ...(broken ? { broken } : {}), writing, ...(cover ? { cover } : {}) };
}
