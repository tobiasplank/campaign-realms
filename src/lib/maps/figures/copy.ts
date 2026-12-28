/**
 * What a group's players get of the figures of a map, and what one of them
 * sends when the own figure moves (plan 20261227_plan_map_figures.md,
 * sections 5.1 to 5.4): JSON and strict parsers. Pure.
 */
import { SIZES } from '../../srd/vocabulary';
import { isOneOf, isText, isUuid, objectWith } from '../../validate';
import { SHIFT_MAX } from '../map';
import { MAP_EDGE_MAX, TILE_EDGE } from '../tiles';
import { MARK, NAME_MAX } from './board';
import { FIGURES_MAX, type SeenFigure, type SeenOf } from './figure';
import type { PlayerMove } from './moves';
import { seenKey } from './seen';

/** Copies of views count from the common shift */
const EDGE = SHIFT_MAX * TILE_EDGE + MAP_EDGE_MAX;
const isAt = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= EDGE;
const isMark = (value: unknown): value is string => typeof value === 'string' && MARK.test(value);

export const copyJson = (figures: readonly SeenFigure[]): unknown => ({ v: 1, figures });

function parseSeenOf(value: unknown): SeenOf | null {
  const raw = objectWith(value, ['kind', 'id', 'encounter', 'pid', 'name']);
  if (!raw) return null;
  const { kind, id, encounter, pid, name } = raw;
  const only = (...keys: string[]) => Object.keys(raw).length === keys.length + 1 && keys.every((key) => key in raw);
  if (kind === 'character' && only('id') && isUuid(id)) return { kind, id: id.toLowerCase() };
  if (kind === 'fighter' && only('encounter', 'pid') && isUuid(encounter) && isText(pid, NAME_MAX)) return { kind, encounter: encounter.toLowerCase(), pid };
  if (kind === 'named' && only('name') && isText(name, NAME_MAX)) return { kind, name };
  return kind === 'unknown' && only() ? { kind } : null;
}

export function parseCopy(value: unknown): SeenFigure[] | null {
  const raw = objectWith(value, ['v', 'figures']);
  if (raw?.v !== 1 || !Array.isArray(raw.figures) || raw.figures.length > FIGURES_MAX) return null;
  const [figures, keys]: [SeenFigure[], Set<string>] = [[], new Set()];
  for (const entry of raw.figures as unknown[]) {
    const one = objectWith(entry, ['tag', 'of', 'size', 'spot', 'x', 'y']);
    const of = one && parseSeenOf(one.of);
    if (!one || !of || !isOneOf(SIZES, one.size) || !isAt(one.x) || !isAt(one.y)) return null;
    const { tag, spot } = one;
    // A tag exactly where `of` doesn't say who it is, a spot only on characters
    if (of.kind === 'character' || of.kind === 'fighter' ? tag !== undefined : !isMark(tag)) return null;
    if (spot !== undefined && (of.kind !== 'character' || !isMark(spot))) return null;
    const figure: SeenFigure = { ...(isMark(tag) ? { tag } : {}), of, size: one.size, x: one.x, y: one.y, ...(isMark(spot) ? { spot } : {}) };
    if (keys.has(seenKey(figure))) return null;
    keys.add(seenKey(figure));
    figures.push(figure);
  }
  return figures;
}

/** What a player seals; the character and the time stand in the row */
export type SealedMove = Pick<PlayerMove, 'from' | 'x' | 'y'>;

export const moveJson = ({ from, x, y }: SealedMove): unknown => ({ v: 1, from, x, y });

export function parseMove(value: unknown): SealedMove | null {
  const raw = objectWith(value, ['v', 'from', 'x', 'y']);
  return raw?.v === 1 && isMark(raw.from) && isAt(raw.x) && isAt(raw.y) ? { from: raw.from, x: raw.x, y: raw.y } : null;
}
