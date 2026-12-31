/**
 * Quests and documents as everyone may see them on the table (plan
 * 20261221_plan_next_stage/07b). A DM's browser holds more than players may
 * read: notes, hidden objectives, secret passages and names of places they
 * don't know. This is the one way from there to the table, and it takes only
 * what is named here. Mentions become the words a player would read, secret
 * passages leave no trace, and only the page that lies open is handed on.
 * Pure.
 */
import { clip } from '../validate';
import { plainPage } from '../documents/view';
import type { OpenDocument } from '../documents';
import { isWhole } from '../documents/seals';
import type { OpenQuest } from '../quests';
import { isReleased, questPaperOf } from '../quests/quest';
import type { WorldNode } from '../world';
import { PAPER_LIMITS, type PaperGoal, type PaperPiece, type PaperWriting } from './paper';

/** What every member may know by name */
export interface KnownNames {
  world: ReadonlyMap<string, string>;
  characters: ReadonlyMap<string, string>;
  quests: ReadonlyMap<string, string>;
  /** By `srd:<kind>:<slug>` */
  srd: ReadonlyMap<string, string>;
  /** Stands for everything else */
  unknown: string;
}

/** Everyone may read it where it belongs, without the table */
export const questIsOpen = (quest: Pick<OpenQuest, 'payload' | 'visibility'>): boolean => quest.visibility === 'party' && isReleased(quest.payload, quest.visibility);
export const documentIsOpen = (document: Pick<OpenDocument, 'record'>): boolean => document.record.visibility === 'party';

/** Names of the world and of quests, only those every member can open */
export const namesForAll = (nodes: readonly Pick<WorldNode, 'id' | 'visibility' | 'payload'>[], quests: readonly OpenQuest[]): Pick<KnownNames, 'world' | 'quests'> => ({
  world: new Map(nodes.filter(({ visibility }) => visibility === 'party').map(({ id, payload }) => [id, payload.title])),
  quests: new Map(quests.filter(questIsOpen).map(({ id, payload }) => [id, payload.title])),
});

export function nameIn(names: KnownNames, ref: string): string {
  const id = ref.slice(ref.indexOf(':') + 1);
  const found = ref.startsWith('world:') ? names.world.get(id) : ref.startsWith('character:') ? names.characters.get(id) : ref.startsWith('quest:') ? names.quests.get(id) : names.srd.get(ref);
  return found ?? names.unknown;
}

const NO_PASSAGES: ReadonlyMap<string, string> = new Map();
/** Plain words; the gap a secret passage leaves is closed */
const plain = (text: string, names: KnownNames): string =>
  plainPage(text, NO_PASSAGES, (ref) => nameIn(names, ref))
    .replace(/[^\S\n]{2,}/g, ' ')
    .replace(/[^\S\n]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Letters on one page: large enough to read on a television across the room */
export const PAGE_ROOM = { page: 800, first: 600, withPicture: 350, goals: 8 } as const;

/** Where a text that is too long for its page is cut: after a sentence, else between words */
function cutAt(text: string, room: number): number {
  const head = text.slice(0, room + 1);
  const sentence = [...head.matchAll(/[.!?…]["“”»]?\s/g)].pop();
  if (sentence && sentence.index > room / 2) return sentence.index + sentence[0].length;
  const space = head.lastIndexOf(' ');
  if (space > room / 2) return space + 1;
  // Never through the middle of a character
  return /[\uD800-\uDBFF]/.test(text.charAt(room - 1)) ? room - 1 : room;
}

/** Cuts a text into pages, between paragraphs where it can */
export function splitText(text: string, first: number, later: number): string[] {
  const pages: string[] = [];
  let open = '';
  const room = () => (pages.length === 0 ? first : later);
  const close = () => {
    if (open.trim()) pages.push(open.trim());
    open = '';
  };
  for (const paragraph of text.split('\n')) {
    let rest = paragraph;
    const taken = () => (open ? open.length + 1 : 0);
    while (taken() + rest.length > room()) {
      // A page that is hardly filled takes the beginning of the next paragraph
      if (taken() > room() / 2) {
        close();
        continue;
      }
      const at = cutAt(rest, room() - taken());
      open = `${open ? `${open}\n` : ''}${rest.slice(0, at)}`;
      close();
      rest = rest.slice(at);
    }
    open = open ? `${open}\n${rest}` : rest;
  }
  close();
  return pages.length > 0 ? pages : [''];
}

/** Everything a paper shows, page by page; `pieceOn` makes one page of it into what lies on the table */
export interface Sheet {
  outside: Pick<PaperPiece, 'id' | 'source' | 'paper' | 'wear' | 'seal' | 'broken' | 'cover'>;
  /** Null: sealed */
  pages: PaperWriting[] | null;
}

/** What a page may carry besides its text */
type Ink = Pick<PaperWriting, 'title' | 'hand' | 'ink' | 'puzzle'>;

const goalsOf = (goals: readonly PaperGoal[]): PaperGoal[][] => Array.from({ length: Math.ceil(goals.length / PAGE_ROOM.goals) }, (_, at) => goals.slice(at * PAGE_ROOM.goals, (at + 1) * PAGE_ROOM.goals));

/** `reward`: in words, as its readers know it */
export function questSheet(quest: OpenQuest, names: KnownNames, words: { category: string; reward: string }): Sheet {
  const { payload, stored } = quest;
  // `stored`: the links as the quest names them; the payload of a DM also has those players don't know
  const { worldId, text: originText } = stored.origin;
  const origin = (worldId ? names.world.get(worldId) : undefined) ?? originText;
  const paper = questPaperOf(payload);
  const image = payload.image?.source === 'upload' ? { path: payload.image.path, key: payload.image.key, ink: payload.image.ink } : null;
  const ink: Ink = { title: clip(payload.title, PAPER_LIMITS.title) };
  const text = plain([payload.summary, payload.text].filter(Boolean).join('\n\n'), names);
  const pages: PaperWriting[] = splitText(text, image ? PAGE_ROOM.withPicture : PAGE_ROOM.first, PAGE_ROOM.page).map((page) => ({ ...ink, text: page }));
  const kicker = clip([words.category, origin].filter(Boolean).join(' · '), PAPER_LIMITS.kicker);
  pages[0] = { ...pages[0], ...(kicker && (paper === 'charter' || paper === 'notice') ? { kicker } : {}), ...(image ? { image } : {}) };
  const lastText = pages.length - 1;
  if (paper === 'letter' && origin) pages[lastText] = { ...pages[lastText], sign: clip(origin, PAPER_LIMITS.sign) };

  const goals = goalsOf(payload.objectives.map(({ text: goal, state }) => ({ text: clip(plain(goal, names), PAPER_LIMITS.goal) || names.unknown, state })));
  const reward = clip(plain(words.reward, names), PAPER_LIMITS.reward);
  // A short text keeps its objectives and reward below it
  const beside = (pages[lastText]?.text.length ?? 0) + (goals[0] ?? []).reduce((sum, goal) => sum + goal.text.length + 40, 0) + reward.length <= PAGE_ROOM.page && goals.length < 2;
  if (!beside) for (const part of goals) pages.push({ ...ink, text: '', goals: part });
  else if (goals[0]) pages[lastText] = { ...pages[lastText], goals: goals[0] };
  if (reward) {
    if (beside || goals.length > 0) pages[pages.length - 1] = { ...pages[pages.length - 1], reward };
    else pages.push({ ...ink, text: '', reward });
  }
  return { outside: { id: quest.id, source: 'quest', paper }, pages };
}

/** Null for a document this browser can't open */
export function documentSheet(document: OpenDocument, names: KnownNames): Sheet | null {
  const { kind, wear, seal, cover } = document.payload;
  const outside: Sheet['outside'] = { id: document.id, source: 'document', paper: kind, ...(wear ? { wear } : {}), ...(seal ? { seal } : {}) };
  if (isWhole(document.seal)) return { outside: { ...outside, ...(cover ? { cover } : {}) }, pages: null };
  if (document.inside.state !== 'open') return null;
  const { payload } = document.inside.row;
  const ink: Ink = { title: clip(payload.title, PAPER_LIMITS.title), ...(payload.hand ? { hand: payload.hand } : {}), ...(payload.ink ? { ink: payload.ink } : {}), ...(payload.puzzle ? { puzzle: true } : {}) };
  const texts = payload.pages.map((page) => plain(page, names)).filter(Boolean);
  const pages: PaperWriting[] = (texts.length > 0 ? texts : ['']).flatMap((page, at) => splitText(page, at > 0 ? PAGE_ROOM.page : payload.image ? PAGE_ROOM.withPicture : PAGE_ROOM.first, PAGE_ROOM.page)).map((text) => ({ ...ink, text }));
  if (payload.image) pages[0] = { ...pages[0], image: { path: payload.image.path, key: payload.image.key, ink: payload.image.ink } };
  const last = pages.length - 1;
  pages[last] = {
    ...pages[last],
    ...(payload.lines ? { lines: payload.lines.map(({ text, amount }) => ({ text, amount })) } : {}),
    ...(payload.sum ? { sum: payload.sum } : {}),
    ...(payload.sign ? { sign: payload.sign } : {}),
    ...(payload.signatures ? { signatures: payload.signatures.map(({ name, role }) => ({ name, role })) } : {}),
    ...(payload.copy ? { copy: true as const } : {}),
  };
  return { outside: { ...outside, ...(seal && document.seal ? { broken: true as const } : {}) }, pages };
}

export const pagesIn = ({ pages }: Sheet): number => pages?.length ?? 1;

/** One page of it as it lies on the table; a page that is no longer there becomes the last */
export function pieceOn({ outside, pages }: Sheet, page: number, now: Date): PaperPiece {
  const at = Math.max(0, Math.min(page, (pages?.length ?? 1) - 1));
  return { type: 'paper', ...outside, at: now.toISOString(), page: at, count: pages?.length ?? 1, writing: pages?.[at] ?? null };
}

/** What a DM agreed to show although not everyone may read it: what is written there, or only the envelope of a sealed document */
export type Agreed = 'writing' | 'envelope' | null;
export const agreedTo = ({ pages }: Sheet): Agreed => (pages === null ? 'envelope' : 'writing');
/** A seal that was broken since the question needs a new one */
export const mayShow = ({ open, sheet }: { open: boolean; sheet: Sheet }, agreed: Agreed): boolean => open || agreed === 'writing' || (agreed === 'envelope' && sheet.pages === null);
