/**
 * What lists of documents show (plan 20261221_plan_next_stage/07, phase 2):
 * search, a short text for small papers and who holds a document. Pure.
 */
import type { PaperLook } from '../campaign/paperLook';
import { splitMentions } from '../mentions';
import { passagesOf } from '../textFragments';
import type { WikiRecipients } from '../wiki/store';
import type { OpenDocument } from './index';
import { claimedHolder, inChest } from './place';
import { isWhole } from './seals';

/** How a document looks from outside, for whoever may not read it yet */
export const lookOf = ({ payload: { kind, cover, seal: wax }, seal }: Pick<OpenDocument, 'payload' | 'seal'>): PaperLook => ({ kind, cover, ...(wax ? { seal: wax } : {}), ...(isWhole(seal) ? { sealed: true } : {}) });

/** A page as plain words: names for mentions, hidden passages only where the reader has them */
export function plainPage(text: string, passages: ReadonlyMap<string, string>, nameOf: (ref: string) => string): string {
  return splitMentions(text)
    .map((segment) => {
      if (!('ref' in segment)) return segment.text;
      if (!segment.ref.startsWith('veil:')) return nameOf(segment.ref);
      const passage = passages.get(segment.ref.slice('veil:'.length));
      // A passage holds no other passage
      return passage === undefined ? '' : splitMentions(passage).map((part) => ('ref' in part ? nameOf(part.ref) : part.text)).join('');
    })
    .join('');
}

/** Title, texts and what stands outside, in small letters. Finding words of a page that must be deciphered would read it for the player. */
export function searchText(document: OpenDocument, kindName: string, nameOf: (ref: string) => string): string {
  const parts = [document.payload.cover, kindName];
  if (document.inside.state === 'open') {
    const { payload } = document.inside.row;
    const passages = passagesOf(document.inside.fragments);
    const pages = payload.puzzle && !document.secret ? [] : payload.pages;
    parts.push(payload.title, ...pages.map((page) => plainPage(page, passages, nameOf)), payload.sign ?? '', ...(payload.lines ?? []).map((line) => line.text), ...(payload.signatures ?? []).flatMap((entry) => [entry.name, entry.role]));
  }
  if (document.secret) parts.push(document.secret.payload.notes, document.secret.payload.folder);
  return parts.join(' ').toLowerCase();
}

export const matchesSearch = (text: string, query: string): boolean =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));

export interface Holders {
  parties: string[];
  characters: string[];
}

/**
 * Who holds a document, from the players who have its key: the character or
 * the chest its last step names, as far as that fits them. Without such a row
 * a whole party when it is with exactly its players, else all their
 * characters. DM roles see every key copy, players only their own.
 */
export function holdersOf(document: Pick<OpenDocument, 'record' | 'place'>, recipients: Pick<WikiRecipients, 'characters' | 'memberships'>): Holders {
  const { record } = document;
  const readers = new Set(record.visibility === 'selected' ? record.grants.flatMap((grant) => (grant.recipientKind === 'user' && grant.recipientId ? [grant.recipientId] : [])) : []);
  if (readers.size === 0) return { parties: [], characters: [] };
  const claim = claimedHolder(document.place?.payload, readers, recipients);
  if (claim) return inChest(claim) ? { parties: [claim.slice(2)], characters: [] } : { parties: [], characters: [claim.slice(2)] };
  const ownerOf = new Map(recipients.characters.map((entry) => [entry.characterId, entry.ownerId]));
  if (readers.size > 1) {
    const partyIds = [...new Set(recipients.memberships.filter((row) => row.status === 'active').map((row) => row.partyId))];
    const party = partyIds.find((id) => {
      const users = new Set(recipients.memberships.filter((row) => row.partyId === id && row.status === 'active').flatMap((row) => ownerOf.get(row.characterId) ?? []));
      return users.size === readers.size && [...users].every((user) => readers.has(user));
    });
    if (party) return { parties: [party], characters: [] };
  }
  return { parties: [], characters: recipients.characters.filter((entry) => readers.has(entry.ownerId)).map((entry) => entry.characterId) };
}

type People = Pick<WikiRecipients, 'characters' | 'memberships'>;

/**
 * The documents on the sheet of a character: those it carries. What lies in
 * a party's chest is on no sheet. A paper nobody has moved yet lies on the
 * sheets of all characters of its player. Players whose people could not be
 * loaded (`reader`) see all they hold.
 */
export const carriedDocuments = <T extends Pick<OpenDocument, 'record' | 'place'>>(documents: readonly T[], characterId: string, recipients: People | 'reader' | null): T[] =>
  documents.filter((document) => recipients === 'reader' || (recipients !== null && holdersOf(document, recipients).characters.includes(characterId)));

/** The documents in the chest of a party */
export const chestDocuments = <T extends Pick<OpenDocument, 'record' | 'place'>>(documents: readonly T[], partyId: string, recipients: People | null): T[] =>
  documents.filter((document) => recipients !== null && holdersOf(document, recipients).parties.includes(partyId));

/**
 * What a character can lay on the table of a trade: papers it carries, both
 * parts of which its player holds alone. Without the people nothing is named:
 * a paper in a chest looks the same to a player who is alone in the party.
 */
export const tradable = <T extends Pick<OpenDocument, 'record' | 'place' | 'inside'>>(documents: readonly T[], characterId: string, recipients: People, userId: string): T[] =>
  carriedDocuments(documents, characterId, recipients).filter(({ record, inside }) => {
    const alone = (row: OpenDocument['record']) => {
      const readers = new Set(row.visibility === 'selected' ? row.grants.flatMap((grant) => (grant.recipientKind === 'user' && grant.recipientId ? [grant.recipientId] : [])) : []);
      return readers.size === 1 && readers.has(userId);
    };
    return inside.state !== 'unreadable' && alone(record) && (inside.state !== 'open' || alone(inside.row.record));
  });

/** Who did something to a paper, where only the account is known: their only character; with several nobody can tell which one it was, so the member is named */
export function nameOfMember(userId: string, characters: readonly { id: string; owner: { id: string; name: string } }[], names: ReadonlyMap<string, string>, members: readonly { id: string; name: string }[]): string | null {
  const own = characters.filter(({ owner }) => owner.id === userId);
  const only = own.length === 1 && own[0] ? names.get(own[0].id) : undefined;
  return only ?? members.find(({ id }) => id === userId)?.name ?? (own[0]?.owner.name || null);
}
