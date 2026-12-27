/**
 * Figures as an open map shows them (plan 20261227_plan_map_figures.md,
 * section 2): the same for DM roles, who read the board, and for players, who
 * read copies. Names and pictures come from cards the reader can open. Pure.
 */
import type { Size } from '../../srd/vocabulary';
import type { Point } from '../grid';
import type { Figure, SeenFigure } from './figure';
import { seenKey } from './seen';

export type TokenKind = 'character' | 'npc' | 'marker' | 'unknown';

/** What a token takes from a card */
export interface TokenCard {
  id: string;
  name: string;
  own: boolean;
}

/** What a figure is called; one without a name keeps the word for its kind, since "unknown" means an NPC players don't know yet */
export const calledIn = (texts: { who: Record<TokenKind, string>; unknown: string }, { name, kind }: { name: string; kind: TokenKind }): string => name || (kind === 'unknown' ? texts.unknown : texts.who[kind]);

export interface Token<C extends TokenCard = TokenCard> extends Point {
  /** The same as long as it is the same figure, so that it glides */
  key: string;
  kind: TokenKind;
  /** Empty while its card isn't there or for somebody unknown */
  name: string;
  card: C | null;
  size: Size;
  own: boolean;
  /** The reader may move it */
  movable: boolean;
  /** Kept back by a DM role */
  kept: boolean;
  /** No player sees it where it stands */
  unseen: boolean;
}

interface Cards<C> {
  /** Null until they are loaded */
  characters: ReadonlyMap<string, C> | null;
  npcs: ReadonlyMap<string, C> | null;
}

const cardOf = <C extends TokenCard>(kind: TokenKind, id: string, cards: Cards<C>): C | null => (kind === 'character' ? cards.characters?.get(id) : kind === 'npc' ? cards.npcs?.get(id) : null) ?? null;

export function boardTokens<C extends TokenCard>(figures: readonly Figure[], seen: (figure: Figure) => boolean, cards: Cards<C>): Token<C>[] {
  return figures.map((figure) => {
    const { id, of, x, y, size, kept } = figure;
    // Figures of fights come with a later version (plan, step 4)
    const kind = of.kind === 'character' || of.kind === 'npc' || of.kind === 'marker' ? of.kind : 'unknown';
    const card = of.kind === 'character' || of.kind === 'npc' ? cardOf(of.kind, of.id, cards) : null;
    return { key: id, kind, name: of.kind === 'marker' || of.kind === 'planned' ? of.name : (card?.name ?? ''), card, size, x, y, own: card?.own ?? false, movable: true, kept: kept === true, unseen: !seen(figure) };
  });
}

/** `start`: where the picture begins in the way copies count (`MapScene.start`) */
export function copyTokens<C extends TokenCard>(figures: readonly SeenFigure[], start: Point, movable: (character: string) => boolean, cards: Cards<C>): Token<C>[] {
  // A copy names an NPC and nothing else. Its picture shows when exactly one NPC the reader knows is called that.
  const byName = new Map<string, C | null>();
  for (const card of cards.npcs?.values() ?? []) byName.set(card.name, byName.has(card.name) ? null : card);
  return figures.map((figure) => {
    const { of, size } = figure;
    const card = of.kind === 'character' ? cardOf('character', of.id, cards) : of.kind === 'named' ? (byName.get(of.name) ?? null) : null;
    const kind = of.kind === 'character' ? 'character' : of.kind === 'named' ? (card ? 'npc' : 'marker') : 'unknown';
    const own = of.kind === 'character' && (card?.own ?? false);
    return { key: seenKey(figure), kind, name: of.kind === 'named' ? of.name : (card?.name ?? ''), card, size, x: figure.x - start.x, y: figure.y - start.y, own, movable: own && of.kind === 'character' && movable(of.id), kept: false, unseen: false };
  });
}
