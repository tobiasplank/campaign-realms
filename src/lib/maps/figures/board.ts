/**
 * How all figures of a map are stored for DM roles (plan
 * 20261227_plan_map_figures.md, section 5): JSON and its strict parser. What
 * is counted per group stands in lists of numbers in the order of `sheets`,
 * so that twelve groups and 200 figures still fit into the largest row. Pure.
 */
import { utf8ToBytes } from '../../crypto/encoding';
import { SIZES } from '../../srd/vocabulary';
import { isInt, isOneOf, isText, isUuid, objectWith } from '../../validate';
import { MAP_EDGE_MAX } from '../tiles';
import { FIGURES_MAX, sameOne, type Board, type Figure, type FigureOf } from './figure';
import { changed, tooMany, type FigureChange } from './changes';
import { LOST_MAX } from './seen';

/** Names of markers and of figures prepared for an encounter */
export const NAME_MAX = 60;
/** The map itself and twelve views */
const SHEETS_MAX = 13;
const BEGUN_MAX = 999_999_999;
/** Placing works up to here; the rest of 64 KiB stays free for what is counted per group, so everything else always works */
export const BOARD_BYTES = 48 * 1024;
/** Ids and spots: 12 random bytes */
export const MARK = /^[A-Za-z0-9_-]{16}$/;

/** What is sealed. Counts of views that are gone (not in `sheets`) fall out: a view never comes back */
export function boardJson({ figures, begun }: Board, sheets: readonly string[]): unknown {
  const kept = sheets.filter((sheet) => begun[sheet] !== undefined).sort();
  return {
    v: 1,
    sheets: kept.map((sheet) => [sheet, begun[sheet]]),
    figures: figures.map(({ lost, ...figure }) => {
      const counts = kept.map((sheet) => lost?.[sheet] ?? 0);
      while (counts.at(-1) === 0) counts.pop();
      return counts.length > 0 ? { ...figure, lost: counts } : figure;
    }),
  };
}

const isMark = (value: unknown): value is string => typeof value === 'string' && MARK.test(value);
const isAt = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= MAP_EDGE_MAX;

function parseOf(value: unknown): FigureOf | null {
  const raw = objectWith(value, ['kind', 'id', 'encounter', 'entry', 'pid', 'name']);
  if (!raw) return null;
  const { kind, id, encounter, entry, pid, name } = raw;
  const only = (...keys: string[]) => Object.keys(raw).length === keys.length + 1 && keys.every((key) => key in raw);
  if ((kind === 'character' || kind === 'npc') && only('id') && isUuid(id)) return { kind, id: id.toLowerCase() };
  if (kind === 'planned' && only('encounter', 'entry', 'name') && isUuid(encounter) && isText(entry, NAME_MAX) && isText(name, NAME_MAX)) return { kind, encounter: encounter.toLowerCase(), entry, name };
  if (kind === 'fighter' && only('encounter', 'pid') && isUuid(encounter) && isText(pid, NAME_MAX)) return { kind, encounter: encounter.toLowerCase(), pid };
  return kind === 'marker' && only('name') && isText(name, NAME_MAX) ? { kind, name } : null;
}

function parseFigure(value: unknown, sheets: readonly string[]): Figure | null {
  const raw = objectWith(value, ['id', 'of', 'size', 'spot', 'kept', 'npc', 'x', 'y', 'lost']);
  const of = raw && parseOf(raw.of);
  if (!raw || !of || !isMark(raw.id) || !isMark(raw.spot) || !isOneOf(SIZES, raw.size) || !isAt(raw.x) || !isAt(raw.y) || !(raw.kept === undefined || raw.kept === true)) return null;
  if (raw.npc !== undefined && (of.kind !== 'fighter' || !isUuid(raw.npc))) return null;
  const counts: unknown = raw.lost ?? [];
  if (!Array.isArray(counts) || counts.length > sheets.length || !counts.every((count) => isInt(count, 0, LOST_MAX))) return null;
  const lost = Object.fromEntries(counts.flatMap((count: number, index) => (count > 0 ? [[sheets[index], count]] : [])));
  return { id: raw.id, of, size: raw.size, spot: raw.spot, x: raw.x, y: raw.y, ...(raw.kept ? { kept: true } : {}), ...(isUuid(raw.npc) ? { npc: raw.npc.toLowerCase() } : {}), ...(Object.keys(lost).length > 0 ? { lost } : {}) };
}

export function parseBoard(value: unknown): Board | null {
  const raw = objectWith(value, ['v', 'sheets', 'figures']);
  if (raw?.v !== 1 || !Array.isArray(raw.sheets) || raw.sheets.length > SHEETS_MAX || !Array.isArray(raw.figures) || raw.figures.length > FIGURES_MAX) return null;
  const begun: Record<string, number> = {};
  for (const entry of raw.sheets as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const [sheet, count] = entry as unknown[];
    if (!isUuid(sheet) || sheet !== sheet.toLowerCase() || begun[sheet] !== undefined || !isInt(count, 1, BEGUN_MAX)) return null;
    begun[sheet] = count;
  }
  const sheets = Object.keys(begun);
  const figures: Figure[] = [];
  const ids = new Set<string>();
  for (const entry of raw.figures as unknown[]) {
    const figure = parseFigure(entry, sheets);
    if (!figure || ids.has(figure.id) || figures.some(({ of }) => sameOne(of, figure.of))) return null;
    ids.add(figure.id);
    figures.push(figure);
  }
  return { figures, begun };
}

const bytesOf = (figures: readonly Figure[]): number => utf8ToBytes(JSON.stringify(boardJson({ figures, begun: {} }, []))).length;

/** Whether a change asks for more than a map can hold; taking off, moving and keeping back always work */
export const isFull = (figures: readonly Figure[], change: FigureChange): boolean => {
  if (change.do !== 'place') return false;
  const next = changed(figures, change);
  return next !== figures && (tooMany(figures, change) || bytesOf(next) > Math.max(BOARD_BYTES, bytesOf(figures)));
};
