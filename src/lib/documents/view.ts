/**
 * What lists of documents show (plan 20261221_plan_next_stage/07, phase 2):
 * search, a short text for small papers and who holds a document. Pure.
 */
import { splitMentions } from '../mentions';
import { passagesOf } from '../textFragments';
import type { WikiRecipients } from '../wiki/store';
import type { OpenDocument } from './index';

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

/** Title, texts and what stands outside, in small letters */
export function searchText(document: OpenDocument, kindName: string, nameOf: (ref: string) => string): string {
  const parts = [document.payload.cover, kindName];
  if (document.inside.state === 'open') {
    const { payload } = document.inside.row;
    const passages = passagesOf(document.inside.fragments);
    parts.push(payload.title, ...payload.pages.map((page) => plainPage(page, passages, nameOf)), payload.sign ?? '', ...(payload.lines ?? []).map((line) => line.text), ...(payload.signatures ?? []).flatMap((entry) => [entry.name, entry.role]));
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
 * Who holds a document, from the players who have its key: a whole party when
 * it is with exactly its players, else their characters. DM roles see every
 * key copy. The inventory takes this over in phase 3.
 */
export function holdersOf(document: Pick<OpenDocument, 'record'>, recipients: Pick<WikiRecipients, 'characters' | 'memberships'>): Holders {
  const { record } = document;
  const readers = new Set(record.visibility === 'selected' ? record.grants.flatMap((grant) => (grant.recipientKind === 'user' && grant.recipientId ? [grant.recipientId] : [])) : []);
  if (readers.size === 0) return { parties: [], characters: [] };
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

/**
 * The documents on the sheet of a character. A player reads only what they
 * hold (`reader`), so all of it lies there; DM roles see the papers its player
 * holds (`recipients`, null while they load). What is in the storage of a
 * whole party lies on no sheet for them.
 */
export const carriedDocuments = <T extends Pick<OpenDocument, 'record'>>(documents: readonly T[], characterId: string, recipients: Pick<WikiRecipients, 'characters' | 'memberships'> | 'reader' | null): T[] =>
  documents.filter((document) => recipients === 'reader' || (recipients !== null && holdersOf(document, recipients).characters.includes(characterId)));
