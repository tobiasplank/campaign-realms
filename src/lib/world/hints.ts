/**
 * What a DM is told about articles and entries that are not linked (places and
 * organizations, stage 3), apart from finding it out (articles.ts), so a page
 * can show it without loading that.
 */
import type { CampaignContentVisibility } from '../../types/database.types';
import type { WikiLinks } from '../wiki/entry';
import type { WorldNode } from './index';

/** What the register needs of an article; `links` as they are stored */
export interface WikiArticle {
  id: string;
  visibility: CampaignContentVisibility;
  payload: { title: string; type: string; summary?: string; rank?: string; links: WikiLinks };
}

/** An article says something else than its entry, which counts; or something only its few readers know */
export interface Clash {
  what: 'place' | 'above' | 'rank' | 'member';
  /** Entry of the register the article names */
  said: string;
  /** What the entry names instead; null when it says nothing */
  counts: string | null;
  /** Of `rank`: both ranks */
  ranks?: [string, string];
}

/** What a DM is told; `id` is the entry, or for the others the article */
export type WorldHint =
  | { kind: 'place' | 'group'; id: string; node: WorldNode }
  | { kind: 'name'; id: string; article: WikiArticle; node: WorldNode }
  | { kind: 'clash'; id: string; article: WikiArticle; node: WorldNode; clashes: Clash[] }
  | {
      kind: 'choice';
      id: string;
      article: WikiArticle;
      node: WorldNode;
      /** Which line of the entry has room for one only: the place it lies in, the organization above, or where the article's rank holds */
      slot: 'place' | 'above' | 'rank';
      /** Entries to choose from; for `place` and `above` the one that counts already comes first, if there is one */
      options: string[];
    }
  | { kind: 'left'; id: string; article: WikiArticle };

/** Which hints the collecting place counts: an article without an entry on purpose is told only where it is read */
export const collected = (hints: readonly WorldHint[]): WorldHint[] => hints.filter(({ kind }) => kind !== 'left');

/** Hints about one entry or article where it is read; that a person belongs to no organization is told only in the collecting place */
export const hintsOf = (hints: readonly WorldHint[], id: string): WorldHint[] =>
  hints.filter((hint) => hint.kind !== 'group' && (('node' in hint && [hint.node.id, hint.node.payload.wikiId].includes(id)) || ('article' in hint && hint.article.id === id)));
